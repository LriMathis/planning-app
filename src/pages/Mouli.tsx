import { useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { moduleColor } from "../lib/colors";
import { hm, longDay } from "../lib/format";
import {
  codingStyleLabel,
  coverageLabel,
  curvePath,
  curvePoints,
  deadlineLabel,
  deadlineTone,
  decimal,
  flagLabel,
  historyOfRun,
  isFailing,
  kindLabel,
  newestFirst,
  percentLabel,
  projectState,
  resultLabel,
  runTone,
  SEVERITY_LABELS,
  statusLabel,
  viewOfRun,
  type MouliTab,
  type MouliView,
} from "../lib/mouli";
import { useNow } from "../lib/now";
import type { FileEntry, ProjectDetail, ProjectFile, ProjectView, RunDetail, RunSummary, SkillView } from "../lib/types";
import { Button, Empty, PageHeader, Pill, Section, Segmented, StaleNotice, Switch } from "../components/ui";

type Props = {
  version: number;
  /** Views opened so far, the current one last; App keeps it so a toast can open a run. */
  stack: MouliView[];
  onStack: (stack: MouliView[]) => void;
  /** Opens an activity sheet (my kick-offs, follow-ups, defenses). */
  onOpenEvent: (id: number) => void;
};

const TONE_TEXT = { ok: "text-green", partial: "text-yellow", fail: "text-red" } as const;
const TONE_BG = { ok: "bg-green", partial: "bg-yellow", fail: "bg-red" } as const;

/** "Vendredi 27 novembre à 14:05". */
const when = (iso: string | null) => (iso ? `${longDay(iso)} à ${hm(iso)}` : "Date inconnue");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function Mouli({ version, stack, onStack, onOpenEvent }: Props) {
  const view = stack.at(-1) ?? { kind: "list", tab: "results" };
  const open = (v: MouliView | null) => v && onStack([...stack, v]);
  const back = () => onStack(stack.length > 1 ? stack.slice(0, -1) : [{ kind: "list", tab: "results" }]);

  switch (view.kind) {
    case "run":
      return <RunPage key={`${view.projectInstanceId}:${view.runId}`} view={view} open={open} back={back} />;
    case "history":
      return <HistoryPage view={view} version={version} open={open} back={back} />;
    case "project":
      return <ProjectPage key={view.id} view={view} version={version} open={open} back={back} onOpenEvent={onOpenEvent} />;
    default:
      return <ListPage tab={view.tab} version={version} onTab={(tab) => onStack([{ kind: "list", tab }])} open={open} />;
  }
}

/* ───────────── Shared pieces ───────────── */

function Back({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
      <span aria-hidden>‹</span> Retour
    </button>
  );
}

/** "10/15" coloured by how well it went, with a thin bar and the percentage. */
function Score({ run, large = false }: { run: RunSummary; large?: boolean }) {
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

function Flags({ flags }: { flags: string[] }) {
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
function Extras({ run }: { run: RunSummary }) {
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
function RunRow({ run, onOpen, inHistory = false }: { run: RunSummary; onOpen: () => void; inHistory?: boolean }) {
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

/* ───────────── Lists ───────────── */

function ListPage({ tab, version, onTab, open }: { tab: MouliTab; version: number; onTab: (t: MouliTab) => void; open: (v: MouliView | null) => void }) {
  return (
    <div>
      <PageHeader title="Mouli" sub={tab === "results" ? "Dernier passage de la moulinette sur chaque projet." : "Tes projets de l'année et leurs échéances."}>
        <Segmented
          label="Vue"
          value={tab}
          onChange={onTab}
          options={[
            { value: "results", label: "Résultats" },
            { value: "projects", label: "Projets" },
          ]}
        />
      </PageHeader>
      {tab === "results" ? <Results version={version} open={open} /> : <Projects version={version} open={open} />}
    </div>
  );
}

function Results({ version, open }: { version: number; open: (v: MouliView | null) => void }) {
  const { data: runs, error, savedAt } = useCached<RunSummary[]>("mouli:results", version, api.mouliResults);
  const [failingOnly, setFailingOnly] = useState(false);

  if (error && !runs) return <Empty title="Les résultats n'ont pas pu être chargés" text={`${error} Réessaie avec Ctrl+R.`} />;
  if (!runs) return <Empty title="Chargement des résultats…" />;

  const failing = runs.filter(isFailing).length;
  const shown = newestFirst(failingOnly ? runs.filter(isFailing) : runs);

  return (
    <div className="space-y-4">
      <StaleNotice error={error} savedAt={savedAt} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {plural(runs.length, "projet")}, dont {plural(failing, "en échec", "en échec")}.
        </p>
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <span aria-hidden>En échec seulement</span>
          <Switch label="En échec seulement" checked={failingOnly} onChange={setFailingOnly} />
        </div>
      </div>
      {shown.length === 0 ? (
        <Empty
          title={failingOnly ? "Aucun projet en échec" : "Aucun passage cette année"}
          text={failingOnly ? "Tous tes derniers passages réussissent chaque test." : "Les résultats apparaîtront après le premier passage de la moulinette."}
        />
      ) : (
        <div className="divide-y divide-line rounded-lg border border-line bg-card/50">
          {shown.map((r) => (
            <RunRow key={r.runId} run={r} onOpen={() => open(viewOfRun(r))} />
          ))}
        </div>
      )}
    </div>
  );
}

function Projects({ version, open }: { version: number; open: (v: MouliView | null) => void }) {
  const { data: projects, error, savedAt } = useCached<ProjectView[]>("mouli:projects", version, api.projects);
  const now = useNow();

  if (error && !projects) return <Empty title="Les projets n'ont pas pu être chargés" text={`${error} Réessaie avec Ctrl+R.`} />;
  if (!projects) return <Empty title="Chargement des projets…" />;

  const by = (s: string) => projects.filter((p) => projectState(p, now) === s);
  const current = by("current");
  const upcoming = by("upcoming").sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const past = by("past").sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
  const row = (p: ProjectView) => <ProjectRow key={p.id} p={p} now={now} onOpen={() => open({ kind: "project", id: p.id, title: p.name })} />;

  return (
    <div className="space-y-8">
      <StaleNotice error={error} savedAt={savedAt} />
      <Section title="En cours" hint={current.length ? "L'échéance la plus proche d'abord." : undefined}>
        {current.length === 0 ? <p className="px-4 py-3 text-[13px] text-muted">Aucun projet en cours.</p> : current.map(row)}
      </Section>
      {upcoming.length > 0 && <Section title="À venir">{upcoming.map(row)}</Section>}
      {past.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[13px] text-muted hover:text-fg">{plural(past.length, "projet terminé", "projets terminés")}</summary>
          <div className="mt-2 divide-y divide-line rounded-lg border border-line bg-card/50">{past.map(row)}</div>
        </details>
      )}
    </div>
  );
}

const DEADLINE_TEXT = { urgent: "text-red", soon: "text-yellow", later: "text-muted" } as const;

function groupLabel(g: ProjectView["group"]) {
  if (g.size === null) return g.max && g.max > 1 ? `groupe de ${g.min ?? 1} à ${g.max}` : null;
  return g.size === 1 ? "seul" : `groupe de ${g.size}`;
}

function ProjectRow({ p, now, onOpen }: { p: ProjectView; now: Date; onOpen: () => void }) {
  const upcoming = projectState(p, now) === "upcoming";
  const group = groupLabel(p.group);
  return (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-line/50">
      <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: moduleColor(p.unitCode) }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-fg">{p.name}</span>
        <span className="block truncate text-xs text-faint">
          {p.unitCode}
          {group && ` · ${group}`}
          {p.lastRun && (
            <>
              {" · "}
              <span className={TONE_TEXT[runTone(p.lastRun)]}>{resultLabel(p.lastRun)}</span>
            </>
          )}
        </span>
      </span>
      <span className="shrink-0 text-right text-xs">
        {upcoming ? (
          <span className="block text-muted">Commence le {p.start ? longDay(p.start).toLowerCase() : "?"}</span>
        ) : (
          <span className={`block font-medium ${DEADLINE_TEXT[deadlineTone(p.end, now)]}`}>{deadlineLabel(p.end, now)}</span>
        )}
        {p.end && <span className="text-faint">Fin : {longDay(p.end).toLowerCase()}</span>}
      </span>
    </button>
  );
}

/* ───────────── One run ───────────── */

function RunPage({
  view,
  open,
  back,
}: {
  view: Extract<MouliView, { kind: "run" }>;
  open: (v: MouliView | null) => void;
  back: () => void;
}) {
  // A run never changes: loaded once (version 0), kept until the app closes, never on disk.
  const { data: d, error } = useCached<RunDetail>(`mouli:run:${view.projectInstanceId}:${view.runId}`, 0, () =>
    api.mouliRun(view.projectInstanceId, view.runId),
  );
  const [failedOnly, setFailedOnly] = useState(false);

  const header = (run?: RunSummary) => (
    <>
      <Back onClick={back} />
      <PageHeader
        title={run?.project || view.title}
        sub={run ? [run.unit, when(run.date), kindLabel(run.kind), run.commit && `commit ${run.commit}`].filter(Boolean).join(" · ") : undefined}
      >
        {run && historyOfRun(run) && (
          <Button variant="outline" onClick={() => open(historyOfRun(run))}>
            Historique
          </Button>
        )}
        <Button variant="outline" onClick={() => open({ kind: "project", id: view.projectInstanceId, title: run?.project || view.title })}>
          Projet
        </Button>
      </PageHeader>
    </>
  );

  if (error && !d) return <>{header()}<Empty title="Ce passage n'a pas pu être chargé" text={`${error} Réessaie avec Ctrl+R.`} /></>;
  if (!d) return <>{header()}<Empty title="Chargement du passage…" /></>;

  const { run } = d;
  const cov = run.coverage;
  const style = codingStyleLabel(run.codingStyle);
  const prereq = run.prerequisitesMark;

  return (
    <div className="space-y-8 pb-10">
      {header(run)}

      <section className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-lg border border-line bg-card/50 px-4 py-4">
        <Score run={run} large />
        <div className="min-w-0 flex-1 space-y-1.5 text-[13px] text-muted">
          <Flags flags={run.failureFlags} />
          <p>
            {run.tests.crashed > 0 && <span className="text-red">{plural(run.tests.crashed, "plantage")} · </span>}
            {run.tests.mandatoryFailed > 0 && (
              <span className="text-yellow">{plural(run.tests.mandatoryFailed, "test obligatoire échoué", "tests obligatoires échoués")} · </span>
            )}
            {prereq !== null && (prereq >= 2 ? "Prérequis remplis" : `Prérequis non remplis (${decimal(prereq)})`)}
            {run.groupSize !== null && ` · ${run.groupSize === 1 ? "seul" : `groupe de ${run.groupSize}`}`}
          </p>
        </div>
      </section>

      {d.deliveryError && (
        <Section title="Erreur de livraison">
          <pre className="overflow-x-auto px-4 py-3 font-mono text-xs whitespace-pre-wrap text-red">{d.deliveryError}</pre>
        </Section>
      )}

      {d.bannedFunctions.length > 0 && (
        <Section title="Fonctions interdites utilisées">
          <p className="px-4 py-3 font-mono text-xs text-red">{d.bannedFunctions.join(", ")}</p>
        </Section>
      )}

      {d.skills.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[13px] font-semibold text-fg">Tests par compétence</h2>
            <div className="flex items-center gap-2 text-[13px] text-muted">
              <span aria-hidden>Échecs seulement</span>
              <Switch label="Échecs seulement" checked={failedOnly} onChange={setFailedOnly} />
            </div>
          </div>
          {d.skills.map((s, i) => (
            <Skill key={`${s.name}-${i}`} skill={s} failedOnly={failedOnly} />
          ))}
        </div>
      )}

      {(style || d.styleRules.length > 0) && (
        <Section title="Coding style" hint={style ?? undefined}>
          {d.styleRules.length === 0 ? (
            <p className="px-4 py-3 text-[13px] text-muted">Pas de détail par règle.</p>
          ) : (
            d.styleRules.map((r) => (
              <div key={`${r.severity}-${r.rule}`} className="flex items-center gap-3 px-4 py-2 text-[13px]">
                <span className={`w-16 shrink-0 text-xs ${r.severity === "major" ? "text-red" : r.severity === "minor" ? "text-yellow" : "text-faint"}`}>
                  {SEVERITY_LABELS[r.severity] ?? r.severity}
                </span>
                <span className="flex-1 font-mono text-fg">{r.rule}</span>
                <span className="text-muted tabular-nums">{r.count}</span>
              </div>
            ))
          )}
        </Section>
      )}

      {cov && (
        <Section title="Couverture">
          <p className="px-4 py-3 text-[13px] text-muted">
            Lignes : {cov.linesTotal !== null ? `${cov.linesCovered ?? 0}/${cov.linesTotal} (${percentLabel(cov.linesPercent)})` : percentLabel(cov.linesPercent)}
            {" · "}
            Branches :{" "}
            {cov.branchesTotal !== null ? `${cov.branchesCovered ?? 0}/${cov.branchesTotal} (${percentLabel(cov.branchesPercent)})` : percentLabel(cov.branchesPercent)}
          </p>
        </Section>
      )}

      {(d.poolTrace || d.staticTrace) && (
        <div className="space-y-2">
          <Trace title="Trace de compilation" text={d.poolTrace} />
          <Trace title="Trace d'analyse statique" text={d.staticTrace} />
        </div>
      )}
    </div>
  );
}

function Trace({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <details className="rounded-lg border border-line bg-card/50">
      <summary className="cursor-pointer px-4 py-2.5 text-[13px] text-muted hover:text-fg">{title}</summary>
      <pre className="max-h-96 overflow-auto border-t border-line px-4 py-3 font-mono text-xs whitespace-pre-wrap text-muted">{text}</pre>
    </details>
  );
}

function Skill({ skill, failedOnly }: { skill: SkillView; failedOnly: boolean }) {
  const tests = failedOnly ? skill.tests.filter((t) => !t.passed) : skill.tests;
  if (failedOnly && skill.tests.length > 0 && tests.length === 0) return null;
  const hint = [
    `${skill.passed}/${skill.total} réussis`,
    skill.crashed > 0 && plural(skill.crashed, "plantage"),
    skill.mandatoryFailed > 0 && plural(skill.mandatoryFailed, "obligatoire échoué", "obligatoires échoués"),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Section title={skill.name || "Sans nom"} hint={hint}>
      {skill.tests.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted">La moulinette ne donne que le total pour cette compétence.</p>
      ) : (
        tests.map((t, i) => (
          <div key={`${t.name}-${i}`} className="px-4 py-2.5">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <span className="min-w-0 flex-1 truncate text-fg">{t.name}</span>
              {t.mandatory && <span className="text-xs text-yellow">Obligatoire</span>}
              {t.passed ? (
                <Pill tone="ok">Réussi</Pill>
              ) : t.crashed ? (
                <Pill tone="full">Plantage</Pill>
              ) : t.skipped ? (
                <Pill tone="closed">Ignoré</Pill>
              ) : (
                <Pill tone="full">Échoué</Pill>
              )}
            </p>
            {t.comment && <pre className="mt-1 font-mono text-xs whitespace-pre-wrap text-muted">{t.comment}</pre>}
          </div>
        ))
      )}
    </Section>
  );
}

/* ───────────── History ───────────── */

function HistoryPage({
  view,
  version,
  open,
  back,
}: {
  view: Extract<MouliView, { kind: "history" }>;
  version: number;
  open: (v: MouliView | null) => void;
  back: () => void;
}) {
  const { data: runs, error, savedAt } = useCached<RunSummary[]>(`mouli:history:${view.year}:${view.unit}:${view.slug}`, version, () =>
    api.mouliHistory(view.year, view.unit, view.slug),
  );
  const header = (
    <>
      <Back onClick={back} />
      <PageHeader title={view.title} sub={`Historique des passages · ${view.unit}${runs ? ` · ${plural(runs.length, "passage")}` : ""}`} />
    </>
  );
  if (error && !runs) return <>{header}<Empty title="L'historique n'a pas pu être chargé" text={`${error} Réessaie avec Ctrl+R.`} /></>;
  if (!runs) return <>{header}<Empty title="Chargement de l'historique…" /></>;
  if (runs.length === 0) return <>{header}<Empty title="Aucun passage pour ce projet" /></>;

  return (
    <div className="space-y-8">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />
      <Curve runs={runs} onOpen={(r) => open(viewOfRun(r))} />
      <Section title="Passages" hint="Le plus récent d'abord.">
        {newestFirst(runs).map((r) => (
          <RunRow key={r.runId} run={r} inHistory onOpen={() => open(viewOfRun(r))} />
        ))}
      </Section>
    </div>
  );
}

const W = 600;
const H = 150;
const PAD = 12;

/** Percentage of tests passed, run after run (oldest on the left). Each dot opens its run. */
function Curve({ runs, onOpen }: { runs: RunSummary[]; onOpen: (r: RunSummary) => void }) {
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

/* ───────────── One project ───────────── */

const isPdf = (f: FileEntry) => f.mime === "application/pdf" || /\.pdf$/i.test(f.path);

function ProjectPage({
  view,
  version,
  open,
  back,
  onOpenEvent,
}: {
  view: Extract<MouliView, { kind: "project" }>;
  version: number;
  open: (v: MouliView | null) => void;
  back: () => void;
  onOpenEvent: (id: number) => void;
}) {
  const { data: d, error, savedAt } = useCached<ProjectDetail>(`mouli:project:${view.id}`, version, () => api.projectDetail(view.id));
  const now = useNow();
  const [file, setFile] = useState<{ path: string; loading: boolean; data?: ProjectFile; error?: string } | null>(null);

  const p = d?.project;
  const history: MouliView | null =
    d && d.slug && d.year !== null && p ? { kind: "history", year: d.year, unit: p.unitCode, slug: d.slug, title: p.name } : p?.lastRun ? historyOfRun(p.lastRun) : null;

  const header = (
    <>
      <Back onClick={back} />
      <PageHeader title={p?.name ?? view.title} sub={p ? [p.unitCode, p.unitName].filter(Boolean).join(" · ") : undefined}>
        {history && (
          <Button variant="outline" onClick={() => open(history)}>
            Historique
          </Button>
        )}
      </PageHeader>
    </>
  );

  if (error && !d) return <>{header}<Empty title="Ce projet n'a pas pu être chargé" text={`${error} Réessaie avec Ctrl+R.`} /></>;
  if (!d || !p) return <>{header}<Empty title="Chargement du projet…" /></>;

  const showFile = async (f: FileEntry) => {
    if (isPdf(f)) {
      setFile({ path: f.path, loading: true });
      try {
        await api.openProjectFile(p.id, f.path);
        setFile(null);
      } catch (e) {
        setFile({ path: f.path, loading: false, error: String(e) });
      }
      return;
    }
    if (file?.path === f.path && !file.loading) return setFile(null); // second click folds it
    setFile({ path: f.path, loading: true });
    try {
      setFile({ path: f.path, loading: false, data: await api.projectFile(p.id, f.path) });
    } catch (e) {
      setFile({ path: f.path, loading: false, error: String(e) });
    }
  };

  const group = groupLabel(p.group);
  const q = d.quota;

  return (
    <div className="space-y-8 pb-10">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />

      <Section>
        <Info label="Échéance">
          <span className={`font-medium ${DEADLINE_TEXT[deadlineTone(p.end, now)]}`}>{deadlineLabel(p.end, now)}</span>
          {p.end && <span className="text-faint"> · {when(p.end).toLowerCase()}</span>}
        </Info>
        {p.start && <Info label="Début">{when(p.start)}</Info>}
        {group && (
          <Info label="Groupe">
            {group}
            {d.iAmLeader && " · tu es chef de groupe"}
          </Info>
        )}
        {q && q.remaining !== null && (
          <Info label="Passages restants">
            {q.remaining}
            {q.total !== null && ` sur ${q.total}`}
          </Info>
        )}
        {q?.lastDelivery && (
          <Info label="Dernier push">
            {[q.lastDelivery.pushed && when(q.lastDelivery.pushed), q.lastDelivery.branch, q.lastDelivery.commit && `commit ${q.lastDelivery.commit}`]
              .filter(Boolean)
              .join(" · ")}
          </Info>
        )}
        {p.lastRun ? (
          <button type="button" onClick={() => open(viewOfRun(p.lastRun!))} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-line/50">
            <span className="w-36 shrink-0 text-xs text-faint">Dernier passage</span>
            <span className="min-w-0 flex-1 text-[13px]">
              <span className={TONE_TEXT[runTone(p.lastRun)]}>{resultLabel(p.lastRun)}</span>
              <span className="text-faint"> · {when(p.lastRun.date).toLowerCase()}</span>
            </span>
            <span className="text-faint" aria-hidden>
              ›
            </span>
          </button>
        ) : (
          <Info label="Dernier passage">Aucun pour l'instant</Info>
        )}
      </Section>

      {d.description && (
        <Section title="Description">
          <p className="max-w-prose px-4 py-3 text-[13px] leading-relaxed whitespace-pre-line text-muted">{d.description}</p>
        </Section>
      )}

      <Section title="Mes activités" hint="Kick-off, suivis et soutenances du projet.">
        {d.activities.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted">Aucune activité pour l'instant.</p>
        ) : (
          d.activities.map((a, i) => (
            <button
              key={`${a.eventId ?? a.name}-${i}`}
              type="button"
              disabled={a.eventId === null}
              onClick={() => a.eventId !== null && onOpenEvent(a.eventId)}
              className="flex w-full items-center gap-3 px-4 py-3 text-left enabled:hover:bg-line/50"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-fg">{a.name}</span>
                <span className="block text-xs text-faint">
                  {a.start ? `${longDay(a.start)}, ${hm(a.start)}${a.end ? `–${hm(a.end)}` : ""}` : "Date à venir"}
                  {a.mandatory && " · obligatoire"}
                </span>
              </span>
              {statusLabel(a.status) && <Pill tone={a.status === "present" ? "ok" : a.status === "absent" ? "full" : "open"}>{statusLabel(a.status)}</Pill>}
            </button>
          ))
        )}
      </Section>

      <Section title="Sujet" hint={d.files.length ? "Les PDF s'ouvrent dans ton navigateur, les autres fichiers ici." : undefined}>
        {d.files.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted">Aucun fichier publié.</p>
        ) : (
          d.files.map((f) => (
            <div key={f.path}>
              <button type="button" onClick={() => showFile(f)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-line/50">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{f.path}</span>
                <span className="shrink-0 text-xs text-faint">
                  {file?.path === f.path && file.loading ? "Ouverture…" : isPdf(f) ? "PDF ↗" : f.size !== null ? sizeLabel(f.size) : ""}
                </span>
              </button>
              {file?.path === f.path && !file.loading && (file.error || file.data) && <FileBody id={p.id} file={file} />}
            </div>
          ))
        )}
      </Section>
    </div>
  );
}

function FileBody({ id, file }: { id: number; file: { path: string; data?: ProjectFile; error?: string } }) {
  if (file.error) return <p className="px-4 pb-3 text-[13px] text-red">{file.error}</p>;
  const f = file.data!;
  if (f.text !== null)
    return (
      <div className="px-4 pb-3">
        <pre className="max-h-[28rem] overflow-auto rounded-md border border-line bg-bg px-3 py-2 font-mono text-xs whitespace-pre-wrap text-muted">{f.text}</pre>
        {f.truncated && <p className="mt-1 text-xs text-faint">Texte coupé : fichier trop long.</p>}
      </div>
    );
  if (f.openable)
    return (
      <div className="px-4 pb-3">
        <Button variant="outline" onClick={() => api.openProjectFile(id, f.path)}>
          Ouvrir dans le navigateur
        </Button>
      </div>
    );
  return <p className="px-4 pb-3 text-[13px] text-muted">Ce fichier ne peut pas être affiché ici{f.reason ? ` (${f.reason})` : ""}.</p>;
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-4 px-4 py-3">
      <span className="w-36 shrink-0 text-xs text-faint">{label}</span>
      <span className="min-w-0 flex-1 text-[13px] text-muted">{children}</span>
    </div>
  );
}

const sizeLabel = (bytes: number) => (bytes < 1024 ? `${bytes} o` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} Ko` : `${decimal(bytes / 1024 / 1024)} Mo`);
