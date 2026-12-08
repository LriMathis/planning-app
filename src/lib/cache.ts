// What the pages already loaded, kept until the next refresh, and the last planning kept on disk.
//
// `version` is the refresh counter of App (Ctrl R, timer, after a registration or a rules change).
// A value loaded for the current version is served again without any call: switching pages,
// going back to a week already seen or reopening an activity is instant. After a refresh the
// old value stays on screen while the new one loads (no "Chargement…" flash).
//
// Weeks, proposals and modules are also saved in the window's storage (a file in the app data
// folder). At launch they come back as "older than any version": shown at once, reloaded in the
// background, and still shown with their date when the network is down.

import { useEffect, useSyncExternalStore } from "react";

type Entry = {
  /** Version the value (or the call in flight) belongs to. -1: restored from disk. */
  version: number;
  value?: unknown;
  /** When `value` was loaded (ms). */
  at?: number;
  error?: string;
  promise?: Promise<unknown>;
};

/** Keys kept in memory; beyond this the least recently used are forgotten. */
const MAX_KEYS = 60;

/**
 * What goes to disk: my planning, proposals, modules, and the moulinette list (built from explicit
 * fields in Rust: a group is only a size). Never the attendee lists (other students' names), nor
 * a run's detail (its traces are raw build output), nor the projects (their repository name may
 * hold the login of whoever created it), nor my folders.
 */
const PERSISTED = ["week:", "upcoming:", "advice:", "modules", "mouli:results"];
const STORAGE_KEY = "planning.cache.v1";
const MAX_SAVED = 24;
const MAX_SAVED_CHARS = 2_000_000;

const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();

/* ───────────── Disk ───────────── */

type Saved = [key: string, value: unknown, at: number][];

function restore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    for (const [key, value, at] of JSON.parse(raw) as Saved) entries.set(key, { version: -1, value, at });
  } catch {
    /* nothing saved, unreadable, or no storage (tests): start empty */
  }
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;

/** Writes the most recent persisted entries, a second after the last change. */
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 1000);
}

export function saveNow() {
  clearTimeout(saveTimer);
  let saved: Saved = [...entries]
    .filter(([key, e]) => e.value !== undefined && PERSISTED.some((p) => key.startsWith(p)))
    .map(([key, e]): Saved[number] => [key, e.value, e.at ?? 0])
    .slice(-MAX_SAVED); // Map order: most recently used last
  try {
    let text = JSON.stringify(saved);
    while (text.length > MAX_SAVED_CHARS && saved.length > 1) {
      saved = saved.slice(Math.ceil(saved.length / 2));
      text = JSON.stringify(saved);
    }
    localStorage.setItem(STORAGE_KEY, text);
  } catch {
    /* storage full or unavailable: the app works the same, only the next launch starts empty */
  }
}

restore();

/* ───────────── Memory ───────────── */

function put(key: string, entry: Entry) {
  entries.delete(key); // re-insert: Map order = least recently used first
  entries.set(key, entry);
  while (entries.size > MAX_KEYS) entries.delete(entries.keys().next().value as string);
  listeners.forEach((l) => l());
  if (entry.value !== undefined && entry.promise === undefined && PERSISTED.some((p) => key.startsWith(p))) scheduleSave();
}

/**
 * The value of `key` for this `version`: at most one call per (key, version), shared by every
 * caller (a page and the watcher asking for the same thing get the same answer).
 * A failed call keeps the previous value and is retried by the next caller.
 */
export function cached<T>(key: string, version: number, load: () => Promise<T>): Promise<T> {
  const e = entries.get(key);
  if (e && e.version >= version) {
    if (e.promise) return e.promise as Promise<T>;
    if (e.value !== undefined && e.error === undefined) return Promise.resolve(e.value as T);
  }
  const promise: Promise<T> = load().then(
    (value) => {
      if (entries.get(key)?.promise === promise) put(key, { version, value, at: Date.now() });
      return value;
    },
    (err: unknown) => {
      const cur = entries.get(key);
      if (cur?.promise === promise) put(key, { version, value: cur.value, at: cur.at, error: String(err) });
      throw err;
    },
  );
  put(key, { version, value: e?.value, at: e?.at, promise });
  return promise;
}

/** Loads in the background, for later (adjacent weeks). Errors are ignored: the page will retry. */
export function prefetch<T>(key: string, version: number, load: () => Promise<T>) {
  cached(key, version, load).catch(() => {});
}

/** The last known value of `key`, whatever its version (e.g. restored from disk). */
export function peekCached<T>(key: string): T | undefined {
  return entries.get(key)?.value as T | undefined;
}

/**
 * `cached` for a component. `data` is the last known value (possibly from before the refresh or
 * from the previous launch, while the new one loads); `error` is set when the last call failed;
 * `savedAt` is when `data` was loaded.
 */
export function useCached<T>(key: string, version: number, load: () => Promise<T>) {
  const entry = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => entries.get(key),
  );
  useEffect(() => {
    cached(key, version, load).catch(() => {
      /* kept in the entry, shown by the page */
    });
    // `load` is a fresh closure each render; `key` already says what it loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);
  return {
    data: entry?.value as T | undefined,
    error: entry?.promise ? undefined : entry?.error,
    loading: !!entry?.promise || entry === undefined,
    savedAt: entry?.at,
  };
}

/** The last known value of `key`, kept up to date, without loading anything (sidebar counters). */
export function usePeek<T>(key: string): T | undefined {
  const entry = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => entries.get(key),
  );
  return entry?.value as T | undefined;
}

/** Test helper: the whole entry (value, date, error). */
export const peekEntry = (key: string) => {
  const e = entries.get(key);
  return e && { value: e.value, at: e.at, error: e.error };
};

/** Test helper: forgets memory (not the disk). */
export function clearCached() {
  entries.clear();
  listeners.forEach((l) => l());
}

/** Test helper: reads the disk again, as a new launch would. */
export function restoreCached() {
  entries.clear();
  restore();
}
