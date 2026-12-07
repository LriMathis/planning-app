// Pieces shared by the Mouli and Projets pages: a run's score and flags, a run row, the
// progress curve, the "Retour" link and a labelled line.

import type { ReactNode } from "react";
import { moduleColor } from "../lib/colors";
import { hm, longDay } from "../lib/format";
import { codingStyleLabel, coverageLabel, curvePath, curvePoints, flagLabel, kindLabel, percentLabel, resultLabel, runTone } from "../lib/mouli";
import type { ProjectView, RunSummary } from "../lib/types";
import { Pill } from "./ui";

export const TONE_TEXT = { ok: "text-green", partial: "text-yellow", fail: "text-red" } as const;
export const TONE_BG = { ok: "bg-green", partial: "bg-yellow", fail: "bg-red" } as const;

/** "Vendredi 27 novembre à 14:05". */
export const when = (iso: string | null) => (iso ? `${longDay(iso)} à ${hm(iso)}` : "Date inconnue");
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function Back({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
      <span aria-hidden>‹</span> Retour
    </button>
  );
}

/** "10/15" coloured by how well it went, with a thin bar and the percentage. */
export function Score({ run, large = false }: { run: RunSummary; large?: boolean }) {
  const tone = runTone(run);
  const { passed, total, percent } = run.tests;
  return (
    <span className={`flex shrink-0 flex-col items-end gap-1 ${large ? "w-32" : "w-20"}`}>
      <span className={`font-medium tabular-nums ${TONE_TEXT[tone]} ${large ? "text-[22px] leading-none" : "text-[13px]"}`}>
        {total > 0 ? `${passed}/${total}` : "—"}
      </span>
      <span className="h-1 w-full overflow-hidden rounded-full bg-line" aria-hidden>
        <span className={`block h-full rounded-full ${TONE_BG[tone]}`} style={{ width: `${percent ?? 0}%` }} />
      </span>
      <span className="text-xs text-faint tabular-nums">{total > 0 ? percentLabel(percent) : "aucun test"}</span>
    </span>
  );
}

export function Flags({ flags }: { flags: string[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {flags.map((f) => (
        <Pill key={f} tone="full">
          {flagLabel(f)}
        </Pill>
      ))}
    </span>
  );
}

/** Coding style and coverage on one quiet line. */
export function Extras({ run }: { run: RunSummary }) {
  const style = codingStyleLabel(run.codingStyle);
  const cov = coverageLabel(run.coverage);
  if (!style && !cov) return null;
  return (
    <p className="truncate text-xs text-faint">
      {style && (
        <span className={run.codingStyle?.tooManyErrors || run.codingStyle?.penalty ? "text-yellow" : undefined}>Coding style : {style}</span>
      )}
      {style && cov && " · "}
      {cov && <>Couverture : {cov}</>}
    </p>
  );
}

/** A run in a list: the project (or, in a history, the date) and what went wrong. */
export function RunRow({ run, onOpen, inHistory = false }: { run: RunSummary; onOpen: () => void; inHistory?: boolean }) {
  const meta = inHistory
    ? [kindLabel(run.kind), run.commit && `commit ${run.commit}`]
    : [run.unit, when(run.date), kindLabel(run.kind)];
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-line/50">
      <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: moduleColor(run.unit) }} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block truncate text-[13px] font-medium text-fg">{inHistory ? when(run.date) : run.project}</span>
        <span className="block truncate text-xs text-faint">{meta.filter(Boolean).join(" · ")}</span>
        <Flags flags={run.failureFlags} />
        <Extras run={run} />
      </span>
      <Score run={run} />
    </button>
  );
}

export const DEADLINE_TEXT = { urgent: "text-red", soon: "text-yellow", later: "text-muted" } as const;

export function groupLabel(g: ProjectView["group"]) {
  if (g.size === null) return g.max && g.max > 1 ? `groupe de ${g.min ?? 1} à ${g.max}` : null;
  return g.size === 1 ? "seul" : `groupe de ${g.size}`;
}

const W = 600;
const H = 150;
const PAD = 12;

/** Percentage of tests passed, run after run (oldest on the left). Each dot opens its run. */
export function Curve({ runs, onOpen }: { runs: RunSummary[]; onOpen: (r: RunSummary) => void }) {
  const points = curvePoints(
    runs.map((r) => r.tests.percent),
    W,
    H,
    PAD,
  );
  if (points.length === 0) return null;
  const y = (pct: number) => PAD + (1 - pct / 100) * (H - 2 * PAD);
  return (
    <section aria-label="Progression des tests réussis" className="rounded-lg border border-line bg-card/50 px-2 py-3">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Courbe du pourcentage de tests réussis">
        {[0, 50, 100].map((p) => (
          <g key={p}>
            <line x1={PAD} x2={W - PAD} y1={y(p)} y2={y(p)} className="stroke-line" strokeWidth="1" />
            <text x={W - PAD} y={y(p) - 3} textAnchor="end" className="fill-faint text-[12px]">
              {p} %
            </text>
          </g>
        ))}
        {points.length > 1 && <path d={curvePath(points)} fill="none" className="stroke-accent" strokeWidth="2" strokeLinejoin="round" />}
        {points.map((p) => {
          const r = runs[p.i];
          return (
            <circle
              key={r.runId}
              cx={p.x}
              cy={p.y}
              r="5"
              tabIndex={0}
              role="button"
              aria-label={`${when(r.date)} : ${resultLabel(r)}`}
              onClick={() => onOpen(r)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(r)}
              className={`cursor-pointer stroke-card ${runTone(r) === "ok" ? "fill-green" : runTone(r) === "partial" ? "fill-yellow" : "fill-red"}`}
              strokeWidth="2"
            >
              <title>{`${when(r.date)} : ${resultLabel(r)}`}</title>
            </circle>
          );
        })}
      </svg>
    </section>
  );
}

export function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-4 px-4 py-3">
      <span className="w-36 shrink-0 text-xs text-faint">{label}</span>
      <span className="min-w-0 flex-1 text-[13px] text-muted">{children}</span>
    </div>
  );
}

