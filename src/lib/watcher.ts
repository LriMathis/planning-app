// Watches the next 4 weeks: notifies when the planning changes, when new proposals appear,
// and reminds before each registered activity, at my slot's time when it has slots. Also
// announces new moulinette results and new posts of the followed Teams channel, and moves the
// project folders whose defense is over to the archive (the checks and the move are in Rust).
// State lives in localStorage so a restart does not re-announce what was already seen.

import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { cached, peekCached } from "./cache";
import { addDays, dayKey, hm, longDay, ymd } from "./format";
import { freshRuns, resultsAnnouncement, viewOfRun, type MouliView, type SeenRuns } from "./mouli";
import { notify } from "./notify";
import { archiveNews } from "./workspace";
import { teamsReady, toMessage } from "./teams";
import type { Prefs } from "./prefs";
import type { EventDetail, EventView, RunSummary, SlotView, WeekItem } from "./types";

const upcomingKey = (today: Date) => `upcoming:${ymd(today)}`;

type Snap = Record<string, { title: string; start: string; end: string }>;

/**
 * My registered activities in the watched window [from, to) (YYYY-MM-DD, `to` excluded, like
 * `api.week`). The window slides every day: without its bounds, an activity I have been
 * registered to for weeks looks "added" the day it enters the window.
 */
export type Snapshot = { from: string; to: string; events: Snap };

/**
 * The stored snapshot. Up to 0.2.4 it was the bare activity map, without the window: its end is
 * unknown (""), so no addition is announced against it, rather than everything of the new days.
 */
export function readSnapshot(raw: unknown): Snapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<Snapshot>;
  if (typeof s.to === "string" && typeof s.from === "string" && s.events && typeof s.events === "object")
    return { from: s.from, to: s.to, events: s.events };
  return { from: "", to: "", events: raw as Snap };
}

const KEYS = {
  snap: "planning.snapshot",
  seen: "planning.seenProposals",
  reminded: "planning.reminded",
  teams: "planning.seenTeamsPosts",
  mouli: "planning.seenMouliRuns",
  archiveWarned: "planning.archiveWarned",
};

/** Posts of the followed Teams channel not announced yet (the first check only remembers them). */
export function freshPosts<T extends { id: string }>(posts: T[], seen: string[] | null): T[] {
  return seen ? posts.filter((p) => !seen.includes(p.id)) : [];
}

/**
 * New moulinette results since the last check: the message to show (null: nothing new, or the
 * first check, which only remembers), where a click leads, and what to remember next.
 */
export function mouliNews(runs: RunSummary[], seen: SeenRuns | null) {
  const { fresh, next } = freshRuns(runs, seen);
  const view: MouliView = (fresh.length === 1 && viewOfRun(fresh[0])) || { kind: "results" };
  return { message: resultsAnnouncement(fresh), view, next };
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore: worst case a change is announced twice */
  }
}

const when = (ev: { start: string; end: string }) => `${longDay(ev.start)}, ${hm(ev.start)}–${hm(ev.end)}`;

/**
 * What changed between two snapshots of registered activities, as notification texts. Only
 * the days both windows cover are compared: an activity only counts as added if the old window
 * could have seen it, and as removed if the new one should still see it.
 */
export function diffPlanning(before: Snapshot, after: Snapshot): { title: string; body: string }[] {
  const out: { title: string; body: string }[] = [];
  const inside = (ev: { start: string }, w: Snapshot) => dayKey(ev.start) >= w.from && dayKey(ev.start) < w.to;
  for (const [id, ev] of Object.entries(after.events)) {
    const old = before.events[id];
    if (!old) {
      if (inside(ev, before)) out.push({ title: "Ajouté à ton planning", body: `${ev.title}\n${when(ev)}` });
    } else if (old.start !== ev.start || old.end !== ev.end)
      out.push({ title: "Horaire modifié", body: `${ev.title}\nMaintenant : ${when(ev)}` });
  }
  for (const [id, ev] of Object.entries(before.events)) {
    if (!after.events[id] && inside(ev, after) && Date.parse(ev.end) > Date.now())
      out.push({ title: "Retiré de ton planning", body: `${ev.title}\nÉtait prévu ${when(ev)}` });
  }
  return out;
}

/** The "leave now" reminder, on top of the one chosen in the settings. */
export const LEAVE_MINUTES = 5;

/** Slot details are fetched for activities ending within this many days (one call each). */
const SLOT_DAYS = 2;

/** What a reminder is about: the hours I actually go, not the whole activity. */
export type Target = { id: number; title: string; module: string; start: string; end: string; slot: boolean };

/**
 * When I go to `ev`: my slot when it has slots (15:12–15:30 inside a 12:00–16:00 activity),
 * else the activity itself. `null` for a slot activity whose slots are unknown: better no
 * reminder than one at the wrong time.
 */
export function target(ev: EventView, slots?: SlotView[]): Target | null {
  const base = { id: ev.id, title: ev.title, module: ev.module.code };
  if (!ev.usesSlots) return { ...base, start: ev.start, end: ev.end, slot: false };
  if (!slots) return null;
  const mine = slots.find((s) => s.mine);
  return mine
    ? { ...base, start: mine.start, end: mine.end, slot: true }
    : { ...base, start: ev.start, end: ev.end, slot: false };
}

export type Due = { target: Target; minutes: number; leave: boolean; keys: string[] };

/**
 * Reminders to send now. `leads` are minutes before the start (e.g. [30, 5]); each one fires
 * once per target and start time. When several are due at once (app opened 3 min before),
 * only one notification goes out, the closest, and all of them are marked done.
 */
export function dueReminders(targets: Target[], leads: number[], now: number, done: string[]): Due[] {
  const out: Due[] = [];
  const sorted = [...new Set(leads.filter((l) => l > 0))].sort((a, b) => a - b);
  for (const t of targets) {
    const left = (Date.parse(t.start) - now) / 60_000;
    if (!(left > 0)) continue;
    const keys = sorted
      .filter((lead) => left <= lead)
      .map((lead) => (lead === LEAVE_MINUTES ? `${t.id}@${t.start}#leave` : `${t.id}@${t.start}#${lead}`))
      .filter((k) => !done.includes(k));
    if (keys.length === 0) continue;
    const leave = left <= LEAVE_MINUTES && sorted.includes(LEAVE_MINUTES);
    out.push({ target: t, minutes: Math.max(1, Math.round(left)), leave, keys });
  }
  return out;
}

type Options = {
  prefs: Prefs;
  version: number;
  /** `open`: what a click on the toast shows. */
  toast: (text: string, open?: () => void) => void;
  /** Shows the Mouli or Projets page at this view (a click on a toast). */
  onOpenView: (page: "mouli" | "projects", view: MouliView) => void;
  /** A project folder was archived: the pages showing folders must reload. */
  onFilesMoved: () => void;
};

/** Runs in App for the whole session. Returns the activities of the next 4 weeks (for search). */
export function useWatcher({ prefs, version, toast, onOpenView, onFilesMoved }: Options) {
  // At launch: the 4 weeks saved last time (search, followed counts) until the first answer.
  const [items, setItems] = useState<WeekItem[]>(() => peekCached<WeekItem[]>(upcomingKey(new Date())) ?? []);
  const mineRef = useRef<Target[]>([]);

  const announce = (title: string, body: string, open?: () => void) => {
    toast(`${title} : ${body.split("\n")[0]}`, open);
    // A notification is only useful when the window is not in front of the user.
    if (!document.hasFocus()) notify(title, body);
  };

  // Check planning + proposals each time the app refreshes.
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      const today = new Date();
      try {
        const [from, to] = [ymd(today), ymd(addDays(today, 28))];
        const week = await cached(upcomingKey(today), version, () => api.week(from, to));
        if (cancelled) return;
        setItems(week);
        const mine = week.filter((i) => i.event.registered).map((i) => i.event);
        // My slot for the next days' slot activities (same cache as the activity dialog).
        const soon = Date.now() + SLOT_DAYS * 86_400_000;
        const slots = await Promise.all(
          mine.map((e) =>
            e.usesSlots && Date.parse(e.end) > Date.now() && Date.parse(e.start) < soon
              ? cached<EventDetail>(`event:${e.id}`, version, () => api.eventDetail(e.id))
                  .then((d) => d.slots)
                  .catch(() => undefined)
              : Promise.resolve(undefined),
          ),
        );
        if (cancelled) return;
        mineRef.current = mine.map((e, i) => target(e, slots[i])).filter((t): t is Target => t !== null);
        const events: Snap = Object.fromEntries(mine.map((e) => [e.id, { title: e.title, start: e.start, end: e.end }]));
        const snap: Snapshot = { from, to, events };
        const before = readSnapshot(read<unknown>(KEYS.snap, null));
        if (before && prefs.notifyChanges) diffPlanning(before, snap).forEach((c) => announce(c.title, c.body));
        write(KEYS.snap, snap);

        if (prefs.notifyProposals) {
          const day = ymd(today);
          const advice = await cached(`advice:${day}`, version, () => api.advice(day));
          if (cancelled) return;
          const seen = read<number[] | null>(KEYS.seen, null);
          const ids = advice.picks.map((p) => p.ev.id);
          if (seen) {
            const fresh = advice.picks.filter((p) => !seen.includes(p.ev.id));
            if (fresh.length === 1) announce("Nouvelle proposition", `${fresh[0].ev.title}\n${when(fresh[0].ev)}`);
            else if (fresh.length > 1)
              announce(`${fresh.length} nouvelles propositions`, fresh.map((p) => p.ev.title).join("\n"));
          }
          write(KEYS.seen, [...new Set([...(seen ?? []), ...ids])].slice(-500));
        }
      } catch {
        /* offline or session expired: the pages show the error, try again next time */
      }
    };
    check();
    return () => {
      cancelled = true;
    };
    // App bumps `version` on Ctrl+R, after each registration and every `refreshMinutes`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, prefs.notifyChanges, prefs.notifyProposals]);

  // New posts in the followed Teams channel, at each refresh (same cache as the Teams page).
  useEffect(() => {
    if (!prefs.notifyTeams) return;
    let cancelled = false;
    (async () => {
      try {
        const status = await api.teamsStatus();
        if (!teamsReady(status)) return;
        const posts = await cached("teams:posts", version, () => api.teamsPosts());
        if (cancelled) return;
        const seen = read<string[] | null>(KEYS.teams, null);
        const fresh = freshPosts(posts, seen);
        write(KEYS.teams, [...new Set([...(seen ?? []), ...posts.map((p) => p.id)])].slice(-300));
        if (fresh.length === 0) return;
        const channel = status.channel?.name ?? "Teams";
        const where = `Teams · ${channel}`;
        const body =
          fresh.length === 1 ? `${fresh[0].author} : ${fresh[0].subject ?? fresh[0].text.split("\n")[0]}` : `${fresh.length} nouveaux messages`;
        if (prefs.teamsPopupStyle === "none") return announce(where, body);
        toast(`${where} : ${body.split("\n")[0]}`);
        // Several at once: one grouped popup. An activity reminder on screen wins: then a notification.
        const messages = fresh.map((p) => toMessage(p, channel));
        api.showReminder({ kind: "teams", style: prefs.teamsPopupStyle, messages, theme: prefs.theme }).catch(() => notify(where, body));
      } catch {
        /* not signed in or offline: the Teams page shows why */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, prefs.notifyTeams, prefs.teamsPopupStyle, prefs.theme]);

  // New moulinette results, at each refresh (same cache as the Mouli page). Turned off, the
  // memory is dropped: turning it back on starts over without announcing old runs.
  useEffect(() => {
    if (!prefs.notifyMouli) {
      try {
        localStorage.removeItem(KEYS.mouli);
      } catch {
        /* nothing stored */
      }
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const runs = await cached("mouli:results", version, () => api.mouliResults());
        if (cancelled) return;
        const { message, view, next } = mouliNews(runs, read<SeenRuns | null>(KEYS.mouli, null));
        write(KEYS.mouli, next);
        if (message) announce(message.title, message.body, () => onOpenView("mouli", view));
      } catch {
        /* offline or session expired: the Mouli page shows why */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, prefs.notifyMouli]);

  // Project folders whose defense is over (18:00 Paris that day), at each refresh: archived by
  // Rust when set so and nothing is unpushed, else announced once. If the app was closed at
  // 18:00, this happens at the first check after.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const events = await api.checkArchives();
        if (cancelled) return;
        const { messages, warned } = archiveNews(events, read<string[]>(KEYS.archiveWarned, []));
        write(KEYS.archiveWarned, warned);
        for (const m of messages) announce(m.title, m.body, () => onOpenView("projects", { kind: "project", id: m.projectId, title: m.name }));
        if (events.some((e) => e.state === "archived")) onFilesMoved();
      } catch {
        /* no projects folder, offline: the Projets page shows why */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  // Reminders, checked every 30 s against the last known registered activities.
  useEffect(() => {
    const leads = [prefs.reminderMinutes, prefs.leaveReminder ? LEAVE_MINUTES : 0];
    if (leads.every((l) => l <= 0)) return;
    const tick = () => {
      const done = read<string[]>(KEYS.reminded, []);
      const due = dueReminders(mineRef.current, leads, Date.now(), done);
      for (const { target: t, minutes, leave, keys } of due) {
        const hours = `${hm(t.start)}–${hm(t.end)}`;
        const body = `${t.title}\n${t.slot ? `Ton créneau : ${hours}` : hours}, ${t.module}`;
        const title = leave ? `C'est l'heure d'y aller (${minutes} min)` : `Dans ${minutes} min`;
        toast(`${title} : ${t.title}`);
        // Always reaches you: the chosen popup, or a system notification (also if the popup fails).
        if (prefs.reminderPopup === "none") notify(title, body);
        else
          api
            .showReminder({ kind: "activity", style: prefs.reminderPopup, id: t.id, title: t.title, module: t.module, start: t.start, end: t.end, slot: t.slot, leave, theme: prefs.theme })
            .catch(() => notify(title, body));
        done.push(...keys);
      }
      if (due.length) write(KEYS.reminded, done.slice(-300));
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.reminderMinutes, prefs.leaveReminder, prefs.reminderPopup, prefs.theme]);

  return items;
}
