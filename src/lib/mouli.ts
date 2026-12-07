// Moulinette results and projects for the interface: French labels, sorting, deadlines, the
// progress curve, and what is new since the last check (for the watcher). No React here, so
// everything is tested in mouli.test.ts.

import { dayKey, hm } from "./format";
import type { CodingStyle, Coverage, ProjectView, RunSummary } from "./types";

/**
 * Where the Mouli or Projets page is. Each page keeps its own stack of views in App (its list
 * first), so a toast can open a run and switching pages keeps the place.
 */
export type MouliView =
  | { kind: "results" }
  | { kind: "projects" }
  | { kind: "run"; projectInstanceId: number; runId: number; title: string }
  | { kind: "history"; year: number; unit: string; slug: string; title: string }
  | { kind: "project"; id: number; title: string };

/** The failure flags of a run, as the intranet names them. Unknown ones keep their name. */
export const FLAG_LABELS: Record<string, string> = {
  "delivery-error": "Erreur de livraison",
  "make-error": "Ne compile pas",
  "no-test-passed": "Aucun test réussi",
  "coding-style-fail": "Coding style éliminatoire",
  crash: "Plantage",
};

export const flagLabel = (flag: string) => FLAG_LABELS[flag] ?? flag.replace(/[-_]/g, " ");

/** `delivery` (rendu final), `git` (passage sur un push). `bttf` is left as is: its meaning is not documented. */
export const KIND_LABELS: Record<string, string> = { delivery: "Rendu", git: "Push" };
export const kindLabel = (kind: string | null) => (kind ? (KIND_LABELS[kind] ?? kind) : null);

export const SEVERITY_LABELS: Record<string, string> = { major: "Majeure", minor: "Mineure", info: "Info" };
const SEVERITY_PLURAL: Record<string, [string, string]> = {
  major: ["majeure", "majeures"],
  minor: ["mineure", "mineures"],
  info: ["info", "infos"],
};

/** My activities of a project (`/my-activities`). */
export const STATUS_LABELS: Record<string, string> = {
  present: "Présent",
  absent: "Absent",
  registered: "Inscrit",
  unregistered: "Pas inscrit",
  failed: "Échoué",
};
export const statusLabel = (s: string | null) => (s ? (STATUS_LABELS[s] ?? s) : null);

/** French decimals: 66.7 → "66,7". */
export const decimal = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** 66.7 → "66,7 %" (non-breaking space, as in French). */
export const percentLabel = (p: number | null) => (p === null ? "—" : `${decimal(p)} %`);

/** "10/15 tests (66,7 %)", or what went wrong when nothing was tested. */
export function resultLabel(r: Pick<RunSummary, "tests" | "failureFlags">) {
  if (r.tests.total > 0) return `${r.tests.passed}/${r.tests.total} tests (${percentLabel(r.tests.percent)})`;
  return r.failureFlags.length ? r.failureFlags.map(flagLabel).join(", ") : "aucun test";
}

/** Not perfect: a failure flag, or a test that did not pass. */
export const isFailing = (r: RunSummary) => r.failureFlags.length > 0 || r.tests.passed < r.tests.total;

/** Colour of a result: all green, partly there, or broken (nothing ran, or under half). */
export function runTone(r: RunSummary): "ok" | "partial" | "fail" {
  if (!isFailing(r) && r.tests.total > 0) return "ok";
  const blocking = r.failureFlags.some((f) => f === "delivery-error" || f === "make-error" || f === "no-test-passed");
  if (blocking || r.tests.percent === null || r.tests.percent < 50) return "fail";
  return "partial";
}

const time = (iso: string | null) => (iso ? Date.parse(iso) : Number.NaN);

/** Newest first; runs without a date last. */
export function newestFirst<T extends { date: string | null }>(runs: T[]): T[] {
  return [...runs].sort((a, b) => (time(b.date) || 0) - (time(a.date) || 0));
}

/** "1 majeure, 3 mineures · pénalité −0,5", or "Trop d'erreurs". null without anything to say. */
export function codingStyleLabel(cs: CodingStyle | null): string | null {
  if (!cs) return null;
  if (cs.tooManyErrors) return "Trop d'erreurs";
  const parts = Object.entries(SEVERITY_PLURAL)
    .map(([key, [one, many]]) => [cs.counts[key] ?? 0, one, many] as const)
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => `${n} ${n > 1 ? many : one}`);
  const known = new Set(Object.keys(SEVERITY_PLURAL));
  for (const [key, n] of Object.entries(cs.counts)) if (!known.has(key) && n > 0) parts.push(`${n} ${key}`);
  const errors = parts.length ? parts.join(", ") : "Aucune erreur";
  return cs.penalty ? `${errors} · pénalité −${decimal(Math.abs(cs.penalty))}` : errors;
}

/** "lignes 72,5 % · branches 40 %". */
export function coverageLabel(c: Coverage | null): string | null {
  if (!c) return null;
  const parts = [
    c.linesPercent !== null && `lignes ${percentLabel(c.linesPercent)}`,
    c.branchesPercent !== null && `branches ${percentLabel(c.branchesPercent)}`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/* ───────────── Deadlines ───────────── */

const DAY_MS = 86_400_000;
const noon = (ymd: string) => new Date(`${ymd}T12:00:00`).getTime();
const localYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Calendar days from today to the deadline's day: 0 the same day, 1 tomorrow, negative once
 * that day is past. Counted on days, not on 24 h blocks: Friday 23:42 is "in 1 day" all of Thursday.
 */
export function daysLeft(end: string, now: Date): number {
  return Math.round((noon(dayKey(end)) - noon(localYmd(now))) / DAY_MS);
}

export type ProjectState = "upcoming" | "current" | "past";

export function projectState(p: Pick<ProjectView, "start" | "end">, now: Date): ProjectState {
  const t = now.getTime();
  if (p.start && t < Date.parse(p.start)) return "upcoming";
  if (p.end && t > Date.parse(p.end)) return "past";
  return "current";
}

/** "Rendu aujourd'hui à 23:42", "demain à 23:42", "dans 7 jours", "terminé". */
export function deadlineLabel(end: string | null, now: Date): string {
  if (!end) return "Pas de date de fin";
  if (Date.parse(end) < now.getTime()) return "Terminé";
  const d = daysLeft(end, now);
  if (d <= 0) return `Aujourd'hui à ${hm(end)}`;
  if (d === 1) return `Demain à ${hm(end)}`;
  return `Dans ${d} jours`;
}

/** Red within 2 days, yellow within a week. */
export function deadlineTone(end: string | null, now: Date): "urgent" | "soon" | "later" {
  if (!end || Date.parse(end) < now.getTime()) return "later";
  const d = daysLeft(end, now);
  return d <= 2 ? "urgent" : d <= 7 ? "soon" : "later";
}

/* ───────────── New results (watcher) ───────────── */

/** Run ids already seen, by project. Kept in localStorage by the watcher. */
export type SeenRuns = Record<string, number[]>;

/** One key per project: its instance id, or unit/slug when the API gives none. */
export const runKey = (r: Pick<RunSummary, "projectInstanceId" | "unit" | "slug">) =>
  r.projectInstanceId !== null ? String(r.projectInstanceId) : `${r.unit}/${r.slug}`;

/** Ids kept per project: enough for a list that would carry a few runs of the same project. */
const KEEP_PER_PROJECT = 10;

/**
 * Runs not seen yet (one per project, the newest) and what to remember next. The first check
 * (`seen` null) announces nothing and only remembers, like the proposals.
 */
export function freshRuns(runs: RunSummary[], seen: SeenRuns | null): { fresh: RunSummary[]; next: SeenRuns } {
  const next: SeenRuns = { ...(seen ?? {}) };
  const fresh: RunSummary[] = [];
  const announced = new Set<string>();
  for (const r of newestFirst(runs)) {
    const key = runKey(r);
    const known = next[key] ?? [];
    if (known.includes(r.runId)) continue;
    if (seen && !announced.has(key)) {
      fresh.push(r);
      announced.add(key);
    }
    next[key] = [...known, r.runId].slice(-KEEP_PER_PROJECT);
  }
  return { fresh, next };
}

const runLine = (r: RunSummary) => `${r.project} — ${resultLabel(r)}`;

/** The notification for new results: one line per project, a short first line when grouped. */
export function resultsAnnouncement(fresh: RunSummary[]): { title: string; body: string } | null {
  if (fresh.length === 0) return null;
  if (fresh.length === 1) return { title: "Nouveau résultat", body: runLine(fresh[0]) };
  const names = fresh.map((r) => r.project);
  const head = names.length > 3 ? `${names.slice(0, 2).join(", ")} et ${names.length - 2} autres` : `${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
  return { title: `${fresh.length} nouveaux résultats`, body: [head, ...fresh.map(runLine)].join("\n") };
}

/** Where a click on a run leads: its detail, or the project's history when the API gave no instance id. */
export function viewOfRun(r: RunSummary): MouliView | null {
  if (r.projectInstanceId !== null) return { kind: "run", projectInstanceId: r.projectInstanceId, runId: r.runId, title: r.project };
  return historyOfRun(r);
}

export function historyOfRun(r: RunSummary): MouliView | null {
  return r.year !== null && r.unit && r.slug ? { kind: "history", year: r.year, unit: r.unit, slug: r.slug, title: r.project } : null;
}

/* ───────────── Progress curve ───────────── */

/**
 * SVG points of the test percentage along the runs (oldest first), in a `width` × `height` box
 * with `pad` around. 0 % at the bottom, 100 % at the top; runs without tests are skipped.
 */
export function curvePoints(values: (number | null)[], width: number, height: number, pad = 4) {
  const step = values.length > 1 ? (width - 2 * pad) / (values.length - 1) : 0;
  return values.flatMap((v, i) =>
    v === null ? [] : [{ i, x: values.length > 1 ? pad + i * step : width / 2, y: pad + (1 - Math.min(100, Math.max(0, v)) / 100) * (height - 2 * pad) }],
  );
}

export const curvePath = (points: { x: number; y: number }[]) =>
  points.map((p, i) => `${i ? "L" : "M"}${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join(" ");
