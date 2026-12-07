import { describe, expect, it } from "vitest";
import { frenchError } from "./errors";
import {
  codingStyleLabel,
  coverageLabel,
  curvePath,
  curvePoints,
  daysLeft,
  deadlineLabel,
  deadlineTone,
  flagLabel,
  freshRuns,
  isFailing,
  newestFirst,
  percentLabel,
  projectState,
  resultLabel,
  resultsAnnouncement,
  runTone,
  viewOfRun,
} from "./mouli";
import type { RunSummary } from "./types";
import { mouliNews } from "./watcher";

const run = (runId: number, over: Partial<RunSummary> = {}): RunSummary => ({
  runId,
  projectInstanceId: 4321,
  project: "My Hunter",
  slug: "myhunter",
  unit: "G-MUL-100",
  year: 2026,
  date: "2026-11-27T14:05+01:00",
  kind: "git",
  commit: "a1b2c3d4",
  groupSize: 2,
  tests: { passed: 10, total: 15, percent: 66.7, crashed: 1, mandatoryFailed: 0 },
  prerequisitesMark: 2,
  failureFlags: [],
  codingStyle: null,
  coverage: null,
  ...over,
});

describe("flags", () => {
  it("are translated, unknown ones stay readable", () => {
    expect(flagLabel("delivery-error")).toBe("Erreur de livraison");
    expect(flagLabel("make-error")).toBe("Ne compile pas");
    expect(flagLabel("no-test-passed")).toBe("Aucun test réussi");
    expect(flagLabel("coding-style-fail")).toBe("Coding style éliminatoire");
    expect(flagLabel("crash")).toBe("Plantage");
    expect(flagLabel("banned-function")).toBe("banned function");
  });
});

describe("result labels", () => {
  it("count the tests with a French percentage", () => {
    expect(percentLabel(66.7)).toBe("66,7 %");
    expect(percentLabel(null)).toBe("—");
    expect(resultLabel(run(1))).toBe("10/15 tests (66,7 %)");
  });

  it("say what went wrong when nothing was tested", () => {
    const none = { passed: 0, total: 0, percent: null, crashed: 0, mandatoryFailed: 0 };
    expect(resultLabel(run(1, { tests: none, failureFlags: ["delivery-error"] }))).toBe("Erreur de livraison");
    expect(runTone(run(1, { tests: none, failureFlags: ["delivery-error"] }))).toBe("fail");
  });

  it("tell perfect, partial and broken runs apart", () => {
    const all = { passed: 15, total: 15, percent: 100, crashed: 0, mandatoryFailed: 0 };
    expect(isFailing(run(1, { tests: all }))).toBe(false);
    expect(runTone(run(1, { tests: all }))).toBe("ok");
    expect(isFailing(run(1, { tests: all, failureFlags: ["coding-style-fail"] }))).toBe(true);
    expect(runTone(run(1))).toBe("partial");
    expect(runTone(run(1, { tests: { ...all, passed: 3, percent: 20 } }))).toBe("fail");
  });

  it("sum up coding style and coverage", () => {
    expect(codingStyleLabel({ counts: { major: 1, minor: 3, info: 0 }, penalty: 0.5, tooManyErrors: false })).toBe(
      "1 majeure, 3 mineures · pénalité −0,5",
    );
    expect(codingStyleLabel({ counts: {}, penalty: null, tooManyErrors: true })).toBe("Trop d'erreurs");
    expect(codingStyleLabel({ counts: { major: 0 }, penalty: null, tooManyErrors: false })).toBe("Aucune erreur");
    expect(codingStyleLabel(null)).toBeNull();
    expect(
      coverageLabel({ linesPercent: 72.5, branchesPercent: 40, linesCovered: null, linesTotal: null, branchesCovered: null, branchesTotal: null }),
    ).toBe("lignes 72,5 % · branches 40 %");
  });

  it("sort the newest first", () => {
    const runs = [run(1, { date: "2026-10-01T10:00+02:00" }), run(2, { date: null }), run(3, { date: "2026-11-27T14:05+01:00" })];
    expect(newestFirst(runs).map((r) => r.runId)).toEqual([3, 1, 2]);
  });

  it("open the run, or the history without an instance id", () => {
    expect(viewOfRun(run(7))).toEqual({ kind: "run", projectInstanceId: 4321, runId: 7, title: "My Hunter" });
    expect(viewOfRun(run(7, { projectInstanceId: null }))).toMatchObject({ kind: "history", unit: "G-MUL-100", slug: "myhunter" });
  });
});

describe("deadlines", () => {
  const now = new Date("2026-12-07T10:00:00");

  it("count calendar days, not 24 h blocks", () => {
    expect(daysLeft("2026-12-07T23:42+01:00", now)).toBe(0);
    expect(daysLeft("2026-12-08T00:30+01:00", now)).toBe(1);
    expect(daysLeft("2026-12-14T23:42+01:00", now)).toBe(7);
    expect(daysLeft("2026-12-05T23:42+01:00", now)).toBe(-2);
    // Across the change to winter time (25 h day): still whole days.
    expect(daysLeft("2026-10-26T12:00+01:00", new Date("2026-10-24T12:00:00"))).toBe(2);
  });

  it("read as a sentence and a colour", () => {
    expect(deadlineLabel("2026-12-07T23:42+01:00", now)).toBe("Aujourd'hui à 23:42");
    expect(deadlineLabel("2026-12-08T23:42+01:00", now)).toBe("Demain à 23:42");
    expect(deadlineLabel("2026-12-14T23:42+01:00", now)).toBe("Dans 7 jours");
    expect(deadlineLabel("2026-12-01T23:42+01:00", now)).toBe("Terminé");
    expect(deadlineTone("2026-12-08T23:42+01:00", now)).toBe("urgent");
    expect(deadlineTone("2026-12-14T23:42+01:00", now)).toBe("soon");
    expect(deadlineTone("2027-01-14T23:42+01:00", now)).toBe("later");
  });

  it("place a project before, during or after its dates", () => {
    expect(projectState({ start: "2026-12-10T09:00+01:00", end: "2026-12-20T23:42+01:00" }, now)).toBe("upcoming");
    expect(projectState({ start: "2026-11-10T09:00+01:00", end: "2026-12-20T23:42+01:00" }, now)).toBe("current");
    expect(projectState({ start: "2026-11-10T09:00+01:00", end: "2026-12-01T23:42+01:00" }, now)).toBe("past");
  });
});

describe("freshRuns", () => {
  const first = [run(1), run(5, { projectInstanceId: 99, project: "Bootstrap" })];

  it("announces nothing the first time, only remembers", () => {
    const { fresh, next } = freshRuns(first, null);
    expect(fresh).toEqual([]);
    expect(next).toEqual({ "4321": [1], "99": [5] });
  });

  it("announces a new run of a known project, and a first run of a new one", () => {
    const { next: seen } = freshRuns(first, null);
    const later = [run(2), run(5, { projectInstanceId: 99 }), run(8, { projectInstanceId: 7, project: "Organized" })];
    const { fresh, next } = freshRuns(later, seen);
    expect(fresh.map((r) => r.runId)).toEqual([2, 8]);
    expect(next["4321"]).toEqual([1, 2]);
    expect(freshRuns(later, next).fresh).toEqual([]);
  });

  it("announces a project once even if the list carries two of its runs", () => {
    const { next: seen } = freshRuns(first, null);
    const twice = [run(3, { date: "2026-11-28T10:00+01:00" }), run(2, { date: "2026-11-28T09:00+01:00" })];
    const { fresh, next } = freshRuns(twice, seen);
    expect(fresh.map((r) => r.runId)).toEqual([3]);
    expect(freshRuns(twice, next).fresh).toEqual([]);
  });

  it("words one result, or groups several", () => {
    expect(resultsAnnouncement([])).toBeNull();
    expect(resultsAnnouncement([run(2)])).toEqual({ title: "Nouveau résultat", body: "My Hunter — 10/15 tests (66,7 %)" });
    const many = resultsAnnouncement([run(2), run(8, { project: "Organized", tests: { passed: 3, total: 3, percent: 100, crashed: 0, mandatoryFailed: 0 } })]);
    expect(many?.title).toBe("2 nouveaux résultats");
    expect(many?.body.split("\n")).toEqual(["My Hunter et Organized", "My Hunter — 10/15 tests (66,7 %)", "Organized — 3/3 tests (100 %)"]);
  });
});

describe("mouliNews (watcher)", () => {
  it("remembers silently at first, then announces and leads to the new run", () => {
    const first = mouliNews([run(1)], null);
    expect(first.message).toBeNull();
    const again = mouliNews([run(1)], first.next);
    expect(again.message).toBeNull();
    const news = mouliNews([run(2)], again.next);
    expect(news.message).toEqual({ title: "Nouveau résultat", body: "My Hunter — 10/15 tests (66,7\u00a0%)" });
    expect(news.view).toEqual({ kind: "run", projectInstanceId: 4321, runId: 2, title: "My Hunter" });
  });

  it("leads to the list when several projects have news", () => {
    const { next } = mouliNews([run(1), run(5, { projectInstanceId: 99 })], null);
    const news = mouliNews([run(2), run(6, { projectInstanceId: 99 })], next);
    expect(news.message?.title).toBe("2 nouveaux résultats");
    expect(news.view).toEqual({ kind: "list", tab: "results" });
  });
});

describe("curve", () => {
  it("puts 100 % at the top and skips runs without tests", () => {
    const pts = curvePoints([0, null, 100], 100, 50, 0);
    expect(pts).toEqual([
      { i: 0, x: 0, y: 50 },
      { i: 2, x: 100, y: 0 },
    ]);
    expect(curvePath(pts)).toBe("M0 50 L100 0");
    expect(curvePoints([40], 100, 50, 0)).toEqual([{ i: 0, x: 50, y: 30 }]);
  });
});

describe("errors", () => {
  it("are French for the new reads", () => {
    expect(frenchError("Project 5 is not one of my projects this year")).toMatch(/pas dans tes projets/);
    expect(frenchError("No subject link to open")).toMatch(/lien/);
  });
});
