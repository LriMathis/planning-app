import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { fold } from "./text";

export type FollowedMap = Record<number, string[]>;

/** "Efe Can Basaran" -> "EB" */
export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** "Efe Can Basaran" -> "Efe" */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** "avec Efe et Matteo", "avec Efe, Matteo et 2 autres" */
export function withPeople(names: string[]) {
  const firsts = names.map(firstName);
  if (firsts.length === 1) return `avec ${firsts[0]}`;
  if (firsts.length <= 3) return `avec ${firsts.slice(0, -1).join(", ")} et ${firsts[firsts.length - 1]}`;
  return `avec ${firsts.slice(0, 2).join(", ")} et ${firsts.length - 2} autres`;
}

/**
 * One store for the whole app. App (4 weeks), Week and Inbox ask for overlapping events at the
 * same moment after each refresh: each id is requested once per `version`, and every hook sees
 * the answer. Old answers stay shown while the new ones load, so the markers never blink.
 */
const store = {
  names: new Map<number, string[]>(), // [] = loaded, nobody followed
  version: new Map<number, number>(), // version each id was last requested for
  snapshot: {} as FollowedMap,
  listeners: new Set<() => void>(),
};

function publish() {
  const snap: FollowedMap = {};
  for (const [id, names] of store.names) if (names.length) snap[id] = names;
  store.snapshot = snap;
  store.listeners.forEach((l) => l());
}

/** The backend reads at most this many events per call (main.rs, `followed_in`). */
const BATCH = 150;

/** Loads the ids not yet asked for this `version` (exported for the tests). */
export function requestFollowed(ids: number[], version: number) {
  const todo = ids.filter((id) => store.version.get(id) !== version);
  todo.forEach((id) => store.version.set(id, version));
  for (let i = 0; i < todo.length; i += BATCH) load(todo.slice(i, i + BATCH), version);
}

function load(missing: number[], version: number) {
  api
    .followedIn(missing)
    .then((m) => {
      for (const id of missing) store.names.set(id, m[id] ?? []);
      publish();
    })
    .catch(() => {
      // Optional information: the planning stays usable without it. Allow a retry next refresh.
      missing.forEach((id) => {
        if (store.version.get(id) === version) store.version.delete(id);
      });
    });
}

export const followedSnapshot = () => store.snapshot;

/** Test helper: forget everything. */
export function resetFollowedStore() {
  store.names.clear();
  store.version.clear();
  publish();
}

/**
 * Which followed people are registered to each event. Loads in the background after the
 * events are shown (the backend caches lists for 10 minutes), so the page never waits for it.
 */
export function useFollowed(ids: number[], version: number): FollowedMap {
  const snapshot = useSyncExternalStore(
    (l) => {
      store.listeners.add(l);
      return () => store.listeners.delete(l);
    },
    () => store.snapshot,
  );
  const key = [...new Set(ids)].sort((a, b) => a - b).join(",");
  useEffect(() => {
    if (key) requestFollowed(key.split(",").map(Number), version);
  }, [key, version]);
  return snapshot;
}

/* ───────────── Colours and the followed list ───────────── */


/** Same person whatever the order, case or accents: "Sovann DUFRESNE" = "dufresne sovann". */
export function sameName(a: string, b: string) {
  const words = (s: string) => fold(s).split(" ").filter(Boolean).sort().join(" ");
  return words(a) !== "" && words(a) === words(b);
}

/** Distinct hues per theme (index.css), so each followed person keeps one colour everywhere. */
const PALETTE = [
  "var(--mod-inn)",
  "var(--mod-mul)",
  "var(--mod-mat)",
  "var(--mod-cpe)",
  "var(--mod-pro)",
  "var(--mod-psu)",
  "var(--mod-cus)",
  "var(--danger)",
];

/** Colour of a person: their position in the followed list (no two of the first 8 share a colour). */
export function colorFor(name: string, followed: string[]) {
  const i = followed.findIndex((f) => sameName(f, name));
  if (i >= 0) return PALETTE[i % PALETTE.length];
  let h = 0;
  for (const c of fold(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export type People = {
  followed: string[];
  colorOf: (name: string) => string;
  isFollowed: (name: string) => boolean;
  follow: (name: string) => Promise<void>;
  unfollow: (name: string) => Promise<void>;
  /** Show the week filtered on one person (again on the same person: remove the filter). */
  focus: (name: string) => void;
  focused: string | null;
};

export const PeopleContext = createContext<People>({
  followed: [],
  colorOf: () => PALETTE[0],
  isFollowed: () => false,
  follow: async () => {},
  unfollow: async () => {},
  focus: () => {},
  focused: null,
});

export const usePeople = () => useContext(PeopleContext);
