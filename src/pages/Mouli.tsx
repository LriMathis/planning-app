import { useState } from "react";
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
import { Button, Empty, PageHeader, Pill, Section, StaleNotice, Switch } from "../components/ui";
import { Back, Curve, Flags, plural, RunRow, Score, when } from "../components/mouli";

type Open = (v: MouliView | null) => void;

/* ───────────── Latest results ───────────── */

export function Results({ version, open }: { version: number; open: Open }) {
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

