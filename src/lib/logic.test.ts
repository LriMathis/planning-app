import { describe, expect, it, vi } from "vitest";
import { frenchError } from "./errors";
import { colorFor, firstName, initials, sameName, withPeople } from "./followed";
import { addDays, isoWeek, minutesOf, rangeLabel, upcomingMonday, ymd } from "./format";
import { activityKind } from "./colors";
import { layoutDay } from "./layout";
import { periodOf } from "./period";
import { knownTheme, loadPrefs, THEMES } from "./prefs";
import { parsePromotion, promotionLabel } from "./promotions";
import { fold, matchesAll } from "./text";
import type { EventView, WeekItem } from "./types";
import { diffPlanning, dueReminders, readSnapshot, target, type Snapshot } from "./watcher";

const item = (id: number, start: string, end: string): WeekItem => ({
  event: {
    id,
    title: `A${id}`,
    module: { unitInstanceId: 1, code: "G-CPE-110", name: "C" },
    start: `2026-11-02T${start}+01:00`,
    end: `2026-11-02T${end}+01:00`,
    registered: true,
    registrationClosesAt: "2026-11-01T00:00+01:00",
    registrationOpen: true,
    seats: { registered: 1, max: 10, full: false },
    usesSlots: false,
    slotsCount: 0,
    isExam: false,
  } satisfies EventView,
  rule: { hidden: false, reason: "", recommended: false, people: [] },
});

describe("layoutDay", () => {
  it("gives separate activities the full width", () => {
    const out = layoutDay([item(1, "09:00", "10:00"), item(2, "10:00", "11:00")]);
    expect(out.map((p) => [p.col, p.cols])).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });

  it("puts overlapping activities side by side", () => {
    const out = layoutDay([item(1, "09:00", "12:00"), item(2, "09:30", "10:00"), item(3, "11:00", "11:30")]);
    const byId = Object.fromEntries(out.map((p) => [p.event.id, [p.col, p.cols]]));
    expect(byId[1]).toEqual([0, 2]);
    expect(byId[2]).toEqual([1, 2]);
    expect(byId[3]).toEqual([1, 2]); // column 1 is free again at 11:00
  });
});

describe("diffPlanning", () => {
  const ev = (start: string, day = "2099-11-05") => ({ title: "Midterm", start: `${day}T${start}+01:00`, end: `${day}T17:00+01:00` });
  // The 4-week window on two consecutive days.
  const snap = (events: Snapshot["events"], from = "2099-11-01", to = "2099-11-29"): Snapshot => ({ from, to, events });
  const nextDay = (events: Snapshot["events"]) => snap(events, "2099-11-02", "2099-11-30");

  it("announces nothing when nothing changed", () => {
    expect(diffPlanning(snap({ 1: ev("14:40") }), snap({ 1: ev("14:40") }))).toEqual([]);
  });

  it("detects added, moved and removed activities", () => {
    const changes = diffPlanning(snap({ 1: ev("14:40"), 2: ev("09:00") }), snap({ 1: ev("15:20"), 3: ev("10:00") }));
    expect(changes.map((c) => c.title).sort()).toEqual(["Ajouté à ton planning", "Horaire modifié", "Retiré de ton planning"]);
  });

  it("does not announce past activities that left the 4-week window", () => {
    const past = { title: "Old", start: "2000-01-01T09:00+01:00", end: "2000-01-01T10:00+01:00" };
    expect(diffPlanning(snap({ 9: past }), snap({}))).toEqual([]);
  });

  it("does not announce an old registration entering the window the next day", () => {
    const later = ev("09:00", "2099-11-29"); // day 29: just outside yesterday's window
    expect(diffPlanning(snap({}), nextDay({ 4: later }))).toEqual([]);
    // A real registration inside yesterday's window still is.
    expect(diffPlanning(snap({}), nextDay({ 5: ev("09:00", "2099-11-28") })).map((c) => c.title)).toEqual(["Ajouté à ton planning"]);
  });

  it("does not announce as removed what only slid out of the window", () => {
    // Started before today's window (a multi-day activity), still running.
    const running = { title: "Hackathon", start: "2099-11-01T09:00+01:00", end: "2099-11-03T18:00+01:00" };
    expect(diffPlanning(snap({ 6: running }), nextDay({}))).toEqual([]);
  });

  it("announces no addition against a snapshot saved without its window", () => {
    const legacy = readSnapshot({ 1: ev("14:40"), 2: ev("09:00") })!;
    const changes = diffPlanning(legacy, nextDay({ 1: ev("14:40"), 7: ev("10:00", "2099-11-29") }));
    expect(changes.map((c) => c.title)).toEqual(["Retiré de ton planning"]);
  });

  it("reads back a stored snapshot", () => {
    const s = snap({ 1: ev("14:40") });
    expect(readSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(readSnapshot(null)).toBeNull();
  });
});

describe("dates", () => {
  it("computes ISO week numbers", () => {
    expect(isoWeek(new Date(2026, 10, 2))).toBe(45);
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53); // Friday 1 Jan 2027 belongs to 2026-W53
  });

  it("opens next week on Saturday and Sunday", () => {
    expect(ymd(upcomingMonday(new Date(2026, 9, 31)))).toBe("2026-11-02"); // Saturday
    expect(ymd(upcomingMonday(new Date(2026, 10, 4)))).toBe("2026-11-02"); // Wednesday
  });

  it("formats ranges across months", () => {
    expect(rangeLabel(new Date(2026, 10, 2), 7)).toBe("du 2 au 8 novembre");
    expect(rangeLabel(new Date(2026, 10, 30), 7)).toBe("du 30 novembre au 6 décembre");
  });

  it("reads minutes from Paris ISO strings", () => {
    expect(minutesOf("2026-11-02T13:30+01:00")).toBe(810);
    expect(ymd(addDays(new Date(2026, 9, 25), 7))).toBe("2026-11-01"); // across the DST change
  });
});

describe("search", () => {
  it("ignores accents and case", () => {
    expect(fold("Défense ÉCRITE")).toBe("defense ecrite");
    expect(matchesAll("Midterm Défense - Setting Up", "defense setting")).toBe(true);
    expect(matchesAll("Midterm Défense", "defense rust")).toBe(false);
  });
});

describe("frenchError", () => {
  it("translates planning-core messages", () => {
    expect(frenchError("Event is full.")).toBe("Plus de place sur cette activité.");
    expect(frenchError("Not registered to module G-CPE-110 (register the module first).")).toBe(
      "Inscris-toi d'abord au module G-CPE-110.",
    );
  });

  it("explains an invalid settings file", () => {
    expect(
      frenchError(
        'Settings file /home/me/.config/epiplan/planning_app.json is invalid (key "earliestHour": invalid type: string "9h", expected u32): fix or delete it, it is left untouched.',
      ),
    ).toBe(
      'planning_app.json est illisible (key "earliestHour": invalid type: string "9h", expected u32). Corrige-le ou supprime-le pour repartir des règles par défaut : l\'app ne l\'écrasera pas.',
    );
  });

  it("explains slots that fill in order, from the dry run or from the API", () => {
    expect(frenchError("Slots fill in order: pick a slot of the current block (2026-11-13T10:00+01:00).")).toBe(
      "Les créneaux se remplissent dans l'ordre : choisis-en un de 10:00, les suivants ouvriront ensuite.",
    );
    expect(
      frenchError(
        'HTTP 409: {"message":"You must fill the current slot block before registering for a later one","error":"Conflict","statusCode":409}',
      ),
    ).toBe("Les créneaux se remplissent dans l'ordre : choisis-en un du premier horaire encore libre.");
  });

  it("explains network and session problems", () => {
    expect(frenchError(new Error("error sending request for url"))).toMatch(/connexion/);
    expect(frenchError("HTTP 401: Unauthorized")).toMatch(/reconnecte-toi/);
    expect(frenchError("Not signed in to myEpitech (no tokens; Connexion annulée.)")).toMatch(/Pas connecté/);
  });

  it("keeps unknown messages as they are", () => {
    expect(frenchError("Cette activité n'est pas dans ton planning.")).toBe("Cette activité n'est pas dans ton planning.");
  });
});

describe("followed people", () => {
  it("builds initials and short names", () => {
    expect(initials("Efe Can Basaran")).toBe("EB");
    expect(initials("Sovann DUFRESNE")).toBe("SD");
    expect(initials("Cher")).toBe("C");
    expect(firstName("Anastasija POTAPOVA")).toBe("Anastasija");
  });

  it("writes who is there in French", () => {
    expect(withPeople(["Efe Can Basaran"])).toBe("avec Efe");
    expect(withPeople(["Efe Can Basaran", "Matteo Correges"])).toBe("avec Efe et Matteo");
    expect(withPeople(["A B", "C D", "E F", "G H", "I J"])).toBe("avec A, C et 3 autres");
  });
});

describe("people colours and names", () => {
  it("recognises a name whatever the order, case or accents", () => {
    expect(sameName("Sovann DUFRESNE", "dufresne sovann")).toBe(true);
    expect(sameName("Anastasija POTAPOVA", "Anastásija Potapova")).toBe(true);
    expect(sameName("Sovann Dufresne", "Sovann Martin")).toBe(false);
    expect(sameName("", "")).toBe(false);
  });

  it("gives the first eight followed people eight different colours, stable across spellings", () => {
    const followed = ["A a", "B b", "C c", "D d", "E e", "F f", "G g", "H h"];
    expect(new Set(followed.map((n) => colorFor(n, followed))).size).toBe(8);
    expect(colorFor("Bb B".replace("Bb", "b"), followed)).toBe(colorFor("B b", followed));
  });
});

describe("reminders", () => {
  // 12:00–16:00 activity, my slot 15:12–15:30.
  const ev = { ...item(7, "12:00", "16:00").event, usesSlots: true, slotsCount: 2 };
  const slots = [
    { id: 1, start: "2026-11-02T14:50+01:00", end: "2026-11-02T15:10+01:00", taken: true, mine: false, locked: false },
    { id: 2, start: "2026-11-02T15:12+01:00", end: "2026-11-02T15:30+01:00", taken: true, mine: true, locked: false },
  ];
  const at = (h: string) => Date.parse(`2026-11-02T${h}+01:00`);

  it("uses my slot, not the activity", () => {
    expect(target(ev, slots)).toMatchObject({ start: slots[1].start, end: slots[1].end, slot: true });
  });

  it("skips a slot activity whose slots are not loaded", () => {
    expect(target(ev, undefined)).toBeNull();
  });

  it("warns at 15:07 for a 15:12 slot, not at 11:55", () => {
    const t = [target(ev, slots)!];
    expect(dueReminders(t, [0, 5], at("11:55:00"), [])).toEqual([]);
    expect(dueReminders(t, [0, 5], at("15:06:00"), [])).toEqual([]);
    const due = dueReminders(t, [0, 5], at("15:07:00"), []);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ minutes: 5, leave: true });
    expect(dueReminders(t, [0, 5], at("15:08:00"), due[0].keys)).toEqual([]);
  });

  it("sends one notification when both reminders are due at once", () => {
    const t = [target(ev, slots)!];
    const early = dueReminders(t, [30, 5], at("14:45:00"), []);
    expect(early[0]).toMatchObject({ leave: false, minutes: 27 });
    const late = dueReminders(t, [30, 5], at("15:09:00"), early[0].keys);
    expect(late).toHaveLength(1);
    expect(late[0].leave).toBe(true);
    // Opened at 15:10 with nothing sent: one "leave" notification marks both done.
    const both = dueReminders(t, [30, 5], at("15:10:00"), []);
    expect(both).toHaveLength(1);
    expect(both[0].keys).toHaveLength(2);
  });
});

describe("periods", () => {
  const monday = (y: number, m: number, d: number) => new Date(y, m - 1, d);

  it("shows the week from its Monday", () => {
    const p = periodOf(monday(2026, 11, 16), 7, false);
    expect([ymd(p.from), p.days, p.view]).toEqual(["2026-11-16", 7, "week"]);
    expect(ymd(p.step(1))).toBe("2026-11-23");
  });

  it("loads the whole grid of the month, including the days of the months around it", () => {
    // Week of Mon 26 Oct 2026 holds Sun 1 Nov: that is November.
    const p = periodOf(monday(2026, 10, 26), 30, false);
    expect([p.label, ymd(p.from), p.days, p.view]).toEqual(["Novembre 2026", "2026-10-26", 42, "month"]);
    expect(ymd(addDays(p.from, p.days))).toBe("2026-12-07"); // past Mon 30 Nov – Sun 6 Dec
  });

  it("moves month by month, even when the 1st is a Sunday", () => {
    const nov = periodOf(monday(2026, 11, 16), 30, false);
    expect(periodOf(nov.step(1), 30, false).label).toBe("Décembre 2026");
    expect(periodOf(nov.step(-1), 30, false).label).toBe("Octobre 2026");
    expect(periodOf(periodOf(nov.step(-1), 30, false).step(-1), 30, false).label).toBe("Septembre 2026");
  });

  it("uses the list on a phone and for the other lengths", () => {
    expect(periodOf(monday(2026, 11, 16), 7, true).view).toBe("list");
    expect(periodOf(monday(2026, 11, 16), 14, false).view).toBe("list");
    expect(periodOf(monday(2026, 11, 16), 30, true).view).toBe("list");
  });
});

describe("themes", () => {
  it("falls back to HeroUI for a saved theme that no longer exists", () => {
    expect(knownTheme("kanagawa")).toBe("kanagawa");
    expect(knownTheme("night")).toBe("night");
    for (const gone of ["clair", "latte", "day", "system", undefined, 42]) expect(knownTheme(gone)).toBe("heroui");
  });

  it("offers dark themes only", () => {
    expect(THEMES.length).toBe(14);
    expect(THEMES[0].id).toBe("heroui");
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
  });

  it("moves prefs saved before the redesign off the old default theme, once", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    const saved = (p: object) => store.set("planning.prefs", JSON.stringify(p));
    saved({ theme: "night", refreshMinutes: 10 });
    expect(loadPrefs()).toMatchObject({ theme: "heroui", refreshMinutes: 10, look: 2 });
    saved({ theme: "kanagawa" });
    expect(loadPrefs().theme).toBe("kanagawa");
    saved({ theme: "night", look: 2 });
    expect(loadPrefs().theme).toBe("night");
    vi.unstubAllGlobals();
  });
});

describe("promotions", () => {
  it("reads a year of my cursus or a full cursus:year pair", () => {
    expect(parsePromotion("2029", "PGE")).toBe("PGE:2029");
    expect(parsePromotion(" MSC:2027 ", "PGE")).toBe("MSC:2027");
    expect(parsePromotion("2029", null)).toBeNull(); // my cursus not known yet
    expect(parsePromotion("29", "PGE")).toBeNull();
    expect(parsePromotion("PGE:2029&student=x", "PGE")).toBeNull();
  });

  it("names them shortly", () => {
    expect(promotionLabel("PGE:2029", "PGE")).toBe("Promotion 2029");
    expect(promotionLabel("MSC:2027", "PGE")).toBe("MSC 2027");
  });
});

describe("activity kinds", () => {
  const ev = (title: string, isExam = false, registered = false) => ({ title, isExam, registered });
  it("colours exams, defenses, registrations and proposals", () => {
    expect(activityKind(ev("Examen CPE", true, true), false)).toBe("exam");
    expect(activityKind(ev("Défense my_ls", false, true), false)).toBe("defense");
    expect(activityKind(ev("Soutenance finale"), true)).toBe("defense");
    expect(activityKind(ev("Kick-off my_top", false, true), false)).toBe("registered");
    expect(activityKind(ev("Talk Git"), true)).toBe("proposed");
    expect(activityKind(ev("Hub Arduino"), false)).toBe("other");
  });
});
