// Pieces shared by the Mouli and Projets pages: a run's score and flags, a run row, the
// progress curve, the "Retour" link and a labelled line.

import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { hm, longDay } from "../lib/format";
import { codingStyleLabel, coverageLabel, curvePath, curvePoints, flagLabel, kindLabel, percentLabel, resultLabel, runTone } from "../lib/mouli";
import type { ProjectView, RunSummary } from "../lib/types";
import { Bar, Pill, Ring } from "./ui";

/** Light text of each result tone (on the dark cards). */
export const TONE_TEXT = { ok: "text-success-soft-foreground", partial: "text-warning-soft-foreground", fail: "text-danger-soft-foreground" } as const;
export const TONE_BG = { ok: "bg-success", partial: "bg-warning", fail: "bg-danger" } as const;
/** HeroUI colour of each tone (rings, bars). */
export const TONE_COLOR = { ok: "success", partial: "warning", fail: "danger" } as const;

/** "Vendredi 27 novembre à 14:05". */
export const when = (iso: string | null) => (iso ? `${longDay(iso)} à ${hm(iso)}` : "Date inconnue");
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Whole percent for the big numbers ("87%"). */
export const pct = (p: number | null) => (p === null ? "—" : `${Math.round(p)}%`);

export function Back({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-3 inline-flex h-9 items-center gap-1 rounded-[12px] pr-3 pl-1.5 text-[13px] font-semibold text-fg-2 transition-colors hover:bg-card hover:text-fg"
    >
      <ChevronLeft className="size-4" aria-hidden /> Retour
    </button>
  );
}

/** Ring with the percentage of tests passed, in the colour of the result. */
export function Score({ run, size = 56 }: { run: RunSummary; size?: number }) {
  const { passed, total, percent } = run.tests;
  const big = size >= 100;
  return (
    <Ring
      percent={total > 0 ? percent : 0}
      size={size}
      stroke={big ? 12 : 6}
      tone={TONE_COLOR[runTone(run)]}
      label={total > 0 ? `${percentLabel(percent)} des tests réussis` : "Aucun test"}
      center={total > 0 ? pct(percent) : "—"}
      sub={big ? (total > 0 ? `${passed} / ${total} tests` : "aucun test") : undefined}
    />
  );
}

export function Flags({ flags }: { flags: string[] }) {
  if (flags.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {flags.map((f) => (
        <Pill key={f} tone="full">
          {flagLabel(f)}
        </Pill>
      ))}
    </span>
  );
}

/** Coding style as a chip: green without errors, orange with some, red when eliminating. */
export function StyleChip({ run, prefix = "Coding style : " }: { run: RunSummary; prefix?: string }) {
  const style = codingStyleLabel(run.codingStyle);
  if (!style) return null;
  const cs = run.codingStyle;
  const tone = cs?.tooManyErrors ? "full" : cs?.penalty || Object.values(cs?.counts ?? {}).some((n) => n > 0) ? "warn" : "ok";
  return (
    <Pill tone={tone}>
      {prefix}
      {style.toLowerCase().replace(/^./, (c) => (prefix ? c : c.toUpperCase()))}
    </Pill>
  );
}

/** Coding style and coverage on one quiet line. */
export function Extras({ run }: { run: RunSummary }) {
  const style = codingStyleLabel(run.codingStyle);
  const cov = coverageLabel(run.coverage);
  if (!style && !cov) return null;
  return (
    <p className="truncate text-xs text-muted">
      {style && (
        <span className={run.codingStyle?.tooManyErrors || run.codingStyle?.penalty ? "text-warning-soft-foreground" : undefined}>Coding style : {style}</span>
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
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-4 rounded-[14px] px-3 py-3 text-left transition-colors hover:bg-card-2">
      <Score run={run} size={52} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block truncate font-semibold text-fg">{inHistory ? when(run.date) : run.project}</span>
        <span className="block truncate text-xs text-muted">{meta.filter(Boolean).join(" · ")}</span>
        <Flags flags={run.failureFlags} />
        <Extras run={run} />
      </span>
      <span className={`tnum shrink-0 text-right text-[13px] font-semibold ${TONE_TEXT[runTone(run)]}`}>
        {run.tests.total > 0 ? `${run.tests.passed} / ${run.tests.total}` : "—"}
      </span>
    </button>
  );
}

/** A run as a card of the Mouli grid: big percentage, 8 px bar, its main problem and date. */
export function RunCard({ run, onOpen }: { run: RunSummary; onOpen: () => void }) {
  const tone = runTone(run);
  const { passed, total, percent } = run.tests;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex flex-col gap-3 rounded-[20px] bg-card p-5 text-left transition-colors hover:bg-card-2 ${
        tone === "fail" ? "shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--danger)_45%,transparent)]" : ""
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="truncate text-base font-bold text-fg">{run.project}</span>
        <span className="shrink-0 text-xs text-muted">{run.unit}</span>
      </span>
      <span className="flex items-baseline gap-2">
        <span className={`tnum text-[28px] leading-none font-bold tracking-tight ${TONE_TEXT[tone]}`}>{total > 0 ? pct(percent) : "—"}</span>
        <span className="tnum text-[13px] text-muted">{total > 0 ? `${passed} / ${total} tests` : "aucun test"}</span>
      </span>
      <Bar value={total > 0 ? (percent ?? 0) : 0} tone={TONE_COLOR[tone]} label={`Tests réussis : ${resultLabel(run)}`} />
      <span className="flex min-w-0 items-center gap-2">
        {run.failureFlags.length > 0 ? <Pill tone="full">{flagLabel(run.failureFlags[0])}</Pill> : <StyleChip run={run} prefix="" />}
        <span className="flex-1" />
        <span className="shrink-0 text-xs text-muted">{run.date ? longDay(run.date).split(" ").slice(1, 3).join(" ") : ""}</span>
      </span>
    </button>
  );
}

export const DEADLINE_TEXT = { urgent: "text-danger-soft-foreground", soon: "text-warning-soft-foreground", later: "text-fg-2" } as const;

export function groupLabel(g: ProjectView["group"]) {
  if (g.size === null) return g.max && g.max > 1 ? `groupe de ${g.min ?? 1} à ${g.max}` : null;
  return g.size === 1 ? "seul" : `groupe de ${g.size}`;
}

const W = 600;
const H = 150;
const PAD = 12;

/** Percentage of tests passed, run after run (oldest on the left). Each dot opens its run. */
export function Curve({ runs, onOpen, bare = false }: { runs: RunSummary[]; onOpen: (r: RunSummary) => void; bare?: boolean }) {
  const points = curvePoints(
    runs.map((r) => r.tests.percent),
    W,
    H,
    PAD,
  );
  if (points.length === 0) return null;
  const y = (p: number) => PAD + (1 - p / 100) * (H - 2 * PAD);
  const firstPct = runs[points[0].i].tests.percent ?? 0;
  const lastPct = runs[points[points.length - 1].i].tests.percent ?? 0;
  const gain = Math.round(lastPct - firstPct);
  const area = points.length > 1 ? `${curvePath(points)} L${points[points.length - 1].x} ${H - PAD} L${points[0].x} ${H - PAD} Z` : null;
  const svg = (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Courbe du pourcentage de tests réussis">
      {[0, 50, 100].map((p) => (
        <g key={p}>
          <line x1={PAD} x2={W - PAD} y1={y(p)} y2={y(p)} stroke="var(--separator)" strokeWidth="1" />
          <text x={W - PAD} y={y(p) - 4} textAnchor="end" className="fill-muted" style={{ fontSize: 12 }}>
            {p} %
          </text>
        </g>
      ))}
      {area && <path d={area} fill="color-mix(in srgb, var(--success) 14%, transparent)" />}
      {points.length > 1 && <path d={curvePath(points)} fill="none" stroke="var(--success)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {points.map((p) => {
        const r = runs[p.i];
        const tone = runTone(r);
        return (
          <circle
            key={r.runId}
            cx={p.x}
            cy={p.y}
            r="6"
            tabIndex={0}
            role="button"
            aria-label={`${when(r.date)} : ${resultLabel(r)}`}
            onClick={() => onOpen(r)}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onOpen(r)}
            className="cursor-pointer"
            fill={tone === "ok" ? "var(--success)" : tone === "partial" ? "var(--warning)" : "var(--danger)"}
            stroke="var(--surface-secondary)"
            strokeWidth="3"
          >
            <title>{`${when(r.date)} : ${resultLabel(r)}`}</title>
          </circle>
        );
      })}
    </svg>
  );
  if (bare) return svg;
  return (
    <section aria-label="Progression des tests réussis" className="flex flex-col gap-2 rounded-[16px] bg-card-2 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold text-fg">Progression</span>
        {points.length > 1 && (
          <span className={`text-xs font-semibold ${gain >= 0 ? "text-success-soft-foreground" : "text-danger-soft-foreground"}`}>
            {gain >= 0 ? "+" : "−"}
            {Math.abs(gain)} pts en {plural(points.length, "passage")}
          </span>
        )}
      </div>
      {svg}
    </section>
  );
}

export function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 px-4 py-3">
      <span className="w-36 shrink-0 text-[13px] text-muted">{label}</span>
      <span className="min-w-0 flex-1 text-fg-2">{children}</span>
    </div>
  );
}
