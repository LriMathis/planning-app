import { useState } from "react";
import { RETRY } from "../lib/platform";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import {
  codingStyleLabel,
  decimal,
  historyOfRun,
  isFailing,
  kindLabel,
  newestFirst,
  percentLabel,
  SEVERITY_LABELS,
  viewOfRun,
  type MouliView,
} from "../lib/mouli";
import type { RunDetail, RunSummary, SkillView } from "../lib/types";
import { ChevronDown, FolderOpen, History, RefreshCw, SquareCheckBig, TriangleAlert } from "lucide-react";
import { Bar, Button, Empty, PageHeader, Pill, Section, Segmented, StaleNotice, Switch } from "../components/ui";
import { Back, Curve, Flags, plural, RunCard, RunRow, Score, StyleChip, when } from "../components/mouli";

type Open = (v: MouliView | null) => void;

/* ───────────── Latest results ───────────── */

export function Results({ version, open, onRefresh }: { version: number; open: Open; onRefresh: () => void }) {
  const { data: runs, error, savedAt } = useCached<RunSummary[]>("mouli:results", version, api.mouliResults);
  const [failingOnly, setFailingOnly] = useState(false);

  const failing = runs?.filter(isFailing).length ?? 0;
  const header = (
    <PageHeader title="Mouli" sub="Dernier passage de chaque projet, le plus récent d'abord">
      {runs && (
        <Segmented
          label="Filtre"
          value={failingOnly ? "failing" : "all"}
          options={[
            { value: "all", label: "Tous", count: runs.length },
            { value: "failing", label: "En échec", count: failing, countTone: "danger" },
          ]}
          onChange={(v) => setFailingOnly(v === "failing")}
        />
      )}
      <Button variant="primary" onClick={onRefresh} title="Actualiser (Ctrl R)">
        <RefreshCw className="size-4" />
        Actualiser
      </Button>
    </PageHeader>
  );

  if (error && !runs)
    return (
      <>
        {header}
        <Empty icon={<TriangleAlert className="size-5" />} title="Les résultats n'ont pas pu être chargés" text={`${error} ${RETRY}`} />
      </>
    );
  if (!runs) return <>{header}<Empty icon={<SquareCheckBig className="size-5" />} title="Chargement des résultats…" /></>;

  const shown = newestFirst(failingOnly ? runs.filter(isFailing) : runs);
  const [latest, ...rest] = shown;

  return (
    <div className="space-y-4 pb-6">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />
      {!latest ? (
        <Empty
          icon={<SquareCheckBig className="size-5" />}
          title={failingOnly ? "Aucun projet en échec" : "Aucun passage cette année"}
          text={failingOnly ? "Tous tes derniers passages réussissent chaque test." : "Les résultats apparaîtront après le premier passage de la moulinette."}
        />
      ) : (
        <>
          <Latest run={latest} open={open} />
          {rest.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
              {rest.map((r) => (
                <RunCard key={r.runId} run={r} onOpen={() => open(viewOfRun(r))} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The newest run, large: ring, tests per skill, progress over its runs. */
function Latest({ run, open }: { run: RunSummary; open: Open }) {
  const view = viewOfRun(run);
  const history = historyOfRun(run);
  // Same keys as the run and history pages: opening them after this costs nothing.
  const { data: d } = useCached<RunDetail | null>(
    view?.kind === "run" ? `mouli:run:${view.projectInstanceId}:${view.runId}` : "mouli:run:none",
    0,
    () => (view?.kind === "run" ? api.mouliRun(view.projectInstanceId, view.runId) : Promise.resolve(null)),
  );
  const h = history?.kind === "history" ? history : null;
  const { data: runs } = useCached<RunSummary[]>(h ? `mouli:history:${h.year}:${h.unit}:${h.slug}` : "mouli:history:none", 0, () =>
    h ? api.mouliHistory(h.year, h.unit, h.slug) : Promise.resolve([]),
  );
  const skills = d?.skills ?? [];

  return (
    <section aria-label={`Dernier passage : ${run.project}`} className="flex flex-col gap-4 rounded-[20px] bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-fg">{run.project}</h2>
        <Pill tone="closed">{run.unit}</Pill>
        <StyleChip run={run} />
        <Flags flags={run.failureFlags} />
        <span className="min-w-40 flex-1 text-[13px] text-muted">
          Passage du {when(run.date).toLowerCase()}
          {kindLabel(run.kind) && ` · ${kindLabel(run.kind)}`}
        </span>
        {history && (
          <Button size="sm" variant="neutral" onClick={() => open(history)}>
            <History className="size-4" />
            Historique
          </Button>
        )}
        {view && (
          <Button size="sm" variant="accent" onClick={() => open(view)}>
            Ouvrir le passage
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-stretch gap-6">
        <div className="flex flex-none items-center justify-center px-2">
          <Score run={run} size={132} />
        </div>
        {skills.length > 0 && (
          <div className="flex min-w-0 flex-[1_1_280px] flex-col justify-center gap-3.5">
            {skills.slice(0, 5).map((s, i) => {
              const p = s.total > 0 ? (s.passed / s.total) * 100 : 0;
              return (
                <div key={`${s.name}-${i}`} className="flex flex-col gap-1.5">
                  <div className="flex justify-between gap-3 text-[13px]">
                    <span className="truncate font-medium text-fg">{s.name || "Sans nom"}</span>
                    <span className="tnum shrink-0 text-muted">
                      {s.passed} / {s.total}
                    </span>
                  </div>
                  <Bar value={p} tone={p >= 100 ? "success" : p >= 50 ? (p >= 80 ? "success" : "warning") : "danger"} label={`${s.name} : ${s.passed} sur ${s.total}`} />
                </div>
              );
            })}
            {skills.length > 5 && <p className="text-xs text-muted">et {plural(skills.length - 5, "autre compétence", "autres compétences")} dans le passage</p>}
          </div>
        )}
        {runs && runs.length > 1 && (
          <div className="min-w-0 flex-[1_1_280px]">
            <Curve runs={runs} onOpen={(r) => open(viewOfRun(r))} />
          </div>
        )}
      </div>
    </section>
  );
}

/* ───────────── One run ───────────── */

export function RunPage({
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
          <Button variant="neutral" onClick={() => open(historyOfRun(run))}>
            <History className="size-4" />
            Historique
          </Button>
        )}
        <Button variant="accent" onClick={() => open({ kind: "project", id: view.projectInstanceId, title: run?.project || view.title })}>
          <FolderOpen className="size-4" />
          Projet
        </Button>
      </PageHeader>
    </>
  );

  if (error && !d) return <>{header()}<Empty icon={<TriangleAlert className="size-5" />} title="Ce passage n'a pas pu être chargé" text={`${error} ${RETRY}`} /></>;
  if (!d) return <>{header()}<Empty icon={<SquareCheckBig className="size-5" />} title="Chargement du passage…" /></>;

  const { run } = d;
  const cov = run.coverage;
  const style = codingStyleLabel(run.codingStyle);
  const prereq = run.prerequisitesMark;

  return (
    <div className="space-y-4 pb-10">
      {header(run)}

      <section className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-[20px] bg-card p-5">
        <Score run={run} size={132} />
        <div className="min-w-0 flex-1 basis-60 space-y-3 text-fg-2">
          <div className="flex flex-wrap gap-2">
            <StyleChip run={run} />
            <Flags flags={run.failureFlags} />
          </div>
          <div className="flex flex-wrap gap-2">
            {run.tests.crashed > 0 && <Pill tone="full">{plural(run.tests.crashed, "plantage")}</Pill>}
            {run.tests.mandatoryFailed > 0 && <Pill tone="warn">{plural(run.tests.mandatoryFailed, "test obligatoire échoué", "tests obligatoires échoués")}</Pill>}
            {prereq !== null && <Pill tone={prereq >= 2 ? "ok" : "warn"}>{prereq >= 2 ? "Prérequis remplis" : `Prérequis non remplis (${decimal(prereq)})`}</Pill>}
            {run.groupSize !== null && <Pill tone="closed">{run.groupSize === 1 ? "Seul" : `Groupe de ${run.groupSize}`}</Pill>}
          </div>
        </div>
      </section>

      {d.deliveryError && (
        <Section title="Erreur de livraison">
          <pre className="overflow-x-auto px-4 py-3 font-mono text-xs whitespace-pre-wrap text-danger-soft-foreground">{d.deliveryError}</pre>
        </Section>
      )}

      {d.bannedFunctions.length > 0 && (
        <Section title="Fonctions interdites utilisées">
          <p className="px-4 py-3 font-mono text-xs text-danger-soft-foreground">{d.bannedFunctions.join(", ")}</p>
        </Section>
      )}

      {d.skills.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="px-1 text-lg font-bold text-fg">Tests par compétence</h2>
            <div className="flex items-center gap-3 text-[13px] text-fg-2">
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
              <div key={`${r.severity}-${r.rule}`} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <span className="w-20 shrink-0">
                  <Pill tone={r.severity === "major" ? "full" : r.severity === "minor" ? "warn" : "closed"}>{SEVERITY_LABELS[r.severity] ?? r.severity}</Pill>
                </span>
                <span className="flex-1 font-mono text-fg">{r.rule}</span>
                <span className="tnum font-semibold text-fg-2">{r.count}</span>
              </div>
            ))
          )}
        </Section>
      )}

      {cov && (
        <Section title="Couverture">
          <p className="tnum px-4 py-3 text-fg-2">
            Lignes : {cov.linesTotal !== null ? `${cov.linesCovered ?? 0}/${cov.linesTotal} (${percentLabel(cov.linesPercent)})` : percentLabel(cov.linesPercent)}
            {" · "}
            Branches :{" "}
            {cov.branchesTotal !== null ? `${cov.branchesCovered ?? 0}/${cov.branchesTotal} (${percentLabel(cov.branchesPercent)})` : percentLabel(cov.branchesPercent)}
          </p>
        </Section>
      )}

      {(d.poolTrace || d.staticTrace) && (
        <div className="space-y-3">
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
    <details className="group rounded-[20px] bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <pre className="mx-3 mb-3 max-h-96 overflow-auto rounded-[14px] bg-background px-4 py-3 font-mono text-xs whitespace-pre-wrap text-fg-2">{text}</pre>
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
    <Section
      title={skill.name || "Sans nom"}
      hint={hint}
      action={
        <span className="w-28 pt-1.5">
          <Bar value={skill.total > 0 ? (skill.passed / skill.total) * 100 : 0} tone={skill.passed === skill.total ? "success" : skill.passed * 2 >= skill.total ? "warning" : "danger"} label={`${skill.passed} sur ${skill.total}`} />
        </span>
      }
    >
      {skill.tests.length === 0 ? (
        <p className="px-4 py-3 text-[13px] text-muted">La moulinette ne donne que le total pour cette compétence.</p>
      ) : (
        tests.map((t, i) => (
          <div key={`${t.name}-${i}`} className="px-4 py-2.5">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 flex-1 truncate text-fg">{t.name}</span>
              {t.mandatory && <Pill tone="warn">Obligatoire</Pill>}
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
            {t.comment && <pre className="mt-2 rounded-[12px] bg-background px-3 py-2 font-mono text-xs whitespace-pre-wrap text-fg-2">{t.comment}</pre>}
          </div>
        ))
      )}
    </Section>
  );
}

/* ───────────── History ───────────── */

export function HistoryPage({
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
  if (error && !runs) return <>{header}<Empty icon={<TriangleAlert className="size-5" />} title="L'historique n'a pas pu être chargé" text={`${error} ${RETRY}`} /></>;
  if (!runs) return <>{header}<Empty icon={<History className="size-5" />} title="Chargement de l'historique…" /></>;
  if (runs.length === 0) return <>{header}<Empty icon={<History className="size-5" />} title="Aucun passage pour ce projet" /></>;

  return (
    <div className="space-y-4 pb-6">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />
      <div className="rounded-[20px] bg-card p-4">
        <Curve runs={runs} onOpen={(r) => open(viewOfRun(r))} />
      </div>
      <Section title="Passages" hint="Le plus récent d'abord.">
        {newestFirst(runs).map((r) => (
          <RunRow key={r.runId} run={r} inHistory onOpen={() => open(viewOfRun(r))} />
        ))}
      </Section>
    </div>
  );
}

