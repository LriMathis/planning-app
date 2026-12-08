import { useState } from "react";
import { api } from "../lib/api";
import { useCached } from "../lib/cache";
import { hm, longDay } from "../lib/format";
import { deadlineLabel, deadlineTone, decimal, historyOfRun, projectState, resultLabel, runTone, statusLabel, viewOfRun, type MouliView } from "../lib/mouli";
import { useNow } from "../lib/now";
import { defenseLabel, folderLabel, gitLabel, isArchivable, localLabel, localOf } from "../lib/workspace";
import type { FileEntry, GitState, LocalProject, Overview, ProjectDetail, ProjectFile, ProjectView, RunSummary } from "../lib/types";
import { ChevronDown, ChevronRight, Copy, ExternalLink, FileText, Folder, FolderOpen, TriangleAlert } from "lucide-react";
import { Button, Empty, PageHeader, Pill, Section, Select, StaleNotice } from "../components/ui";
import { Back, Curve, DEADLINE_TEXT, groupLabel, Info, plural, RunRow, TONE_TEXT, when } from "../components/mouli";
import { moduleColor } from "../lib/colors";
import { isAndroid, RETRY } from "../lib/platform";

type Open = (v: MouliView | null) => void;

/** Shared with the watcher's archiving check and the palette. Never on disk (see cache.ts). */
export const PROJECTS_KEY = "projects:list";
const LOCAL_KEY = "projects:local";

/* ───────────── List ───────────── */

export function ProjectList({ version, open, onSettings }: { version: number; open: Open; onSettings: () => void }) {
  const { data: projects, error, savedAt } = useCached<ProjectView[]>(PROJECTS_KEY, version, api.projects);
  const { data: overview } = useCached<Overview>(LOCAL_KEY, version, api.workspaceOverview);
  const now = useNow();

  const header = (
    <PageHeader
      title="Projets"
      sub={
        isAndroid
          ? "Tes projets de l'année, leurs échéances et les résultats de la moulinette."
          : overview?.root
            ? `Dossier des projets : ${overview.config.root}`
            : "Tes projets de l'année, leurs échéances et leur dossier sur cet ordinateur."
      }
    >
      {!isAndroid && overview && !overview.root && (
        <Button variant="accent" onClick={onSettings}>
          <FolderOpen className="size-4" />
          Choisir le dossier des projets
        </Button>
      )}
    </PageHeader>
  );

  if (error && !projects) return <>{header}<Empty icon={<TriangleAlert className="size-5" />} title="Les projets n'ont pas pu être chargés" text={`${error} ${RETRY}`} /></>;
  if (!projects) return <>{header}<Empty icon={<Folder className="size-5" />} title="Chargement des projets…" /></>;

  const archive = overview?.config.archive ?? "archive";
  const by = (s: string) => projects.filter((p) => projectState(p, now) === s);
  const current = by("current");
  const upcoming = by("upcoming").sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  // A finished project whose folder went to the archive is listed under "Archivés" only.
  const past = by("past")
    .filter((p) => !localOf(p.id, overview)?.archived)
    .sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
  const archived = (overview?.local ?? []).filter((l) => l.archived);
  const row = (p: ProjectView) => (
    <ProjectRow key={p.id} p={p} now={now} local={overview?.root ? localOf(p.id, overview) : undefined} showLocal={!!overview?.root} archive={archive} onOpen={() => open({ kind: "project", id: p.id, title: p.name })} />
  );

  return (
    <div className="space-y-4 pb-6">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />
      <Section title="En cours" hint={current.length ? "L'échéance la plus proche d'abord." : undefined}>
        {current.length === 0 ? <p className="px-4 py-3 text-[13px] text-muted">Aucun projet en cours.</p> : current.map(row)}
      </Section>
      {upcoming.length > 0 && <Section title="À venir">{upcoming.map(row)}</Section>}
      {past.length > 0 && (
        <Fold title={plural(past.length, "projet terminé", "projets terminés")}>{past.map(row)}</Fold>
      )}
      {archived.length > 0 && (
        <Fold title={`Archivés (${archived.length})`}>
          {archived.map((l) => (
            <ArchivedRow key={l.path} l={l} p={projects.find((p) => p.id === l.projectId)} archive={archive} open={open} />
          ))}
        </Fold>
      )}
    </div>
  );
}

/** A card that folds open (finished and archived projects). */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-[20px] bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="divide-y divide-line px-1 pb-2">{children}</div>
    </details>
  );
}

function ProjectRow({ p, now, local, showLocal, archive, onOpen }: { p: ProjectView; now: Date; local?: LocalProject; showLocal: boolean; archive: string; onOpen: () => void }) {
  const upcoming = projectState(p, now) === "upcoming";
  const group = groupLabel(p.group);
  return (
    <button type="button" onClick={onOpen} className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] px-3 py-3 text-left transition-colors hover:bg-card-2">
      <span
        className="grid size-10 shrink-0 place-items-center rounded-[12px]"
        style={{ background: `color-mix(in srgb, ${moduleColor(p.unitCode)} 18%, transparent)`, color: moduleColor(p.unitCode) }}
      >
        <Folder className="size-[18px]" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 basis-48">
        <span className="block truncate font-semibold text-fg">{p.name}</span>
        <span className="block truncate text-xs text-muted">
          {p.unitCode}
          {group && ` · ${group}`}
          {p.lastRun && (
            <>
              {" · "}
              <span className={TONE_TEXT[runTone(p.lastRun)]}>{resultLabel(p.lastRun)}</span>
            </>
          )}
        </span>
        {showLocal && <span className={`block truncate text-xs ${local ? "text-fg-2" : "text-muted"}`}>{localLabel(local, archive)}</span>}
      </span>
      <span className="ml-auto flex shrink-0 flex-col items-end gap-1 text-right text-xs">
        {upcoming ? (
          <Pill tone="closed">Commence le {p.start ? longDay(p.start).toLowerCase() : "?"}</Pill>
        ) : (
          <Pill tone={deadlineTone(p.end, now) === "urgent" ? "full" : deadlineTone(p.end, now) === "soon" ? "warn" : "open"}>{deadlineLabel(p.end, now)}</Pill>
        )}
        {p.end && <span className="text-muted">Fin : {longDay(p.end).toLowerCase()}</span>}
      </span>
    </button>
  );
}

function ArchivedRow({ l, p, archive, open }: { l: LocalProject; p?: ProjectView; archive: string; open: Open }) {
  const body = (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-semibold text-fg">{p?.name ?? l.rel.split("/").at(-1)}</span>
      <span className="block truncate font-mono text-xs text-muted">
        {archive}/{l.rel}
      </span>
    </span>
  );
  return p ? (
    <button type="button" onClick={() => open({ kind: "project", id: p.id, title: p.name })} className="flex w-full items-center rounded-[14px] px-3 py-2.5 text-left hover:bg-card-2">
      {body}
    </button>
  ) : (
    <div className="flex px-3 py-2.5">{body}</div>
  );
}

/* ───────────── One project ───────────── */

const isPdf = (f: FileEntry) => f.mime === "application/pdf" || /\.pdf$/i.test(f.path);

type PageProps = {
  view: Extract<MouliView, { kind: "project" }>;
  version: number;
  open: Open;
  back: () => void;
  onOpenEvent: (id: number) => void;
  onSettings: () => void;
  /** After a clone or a move: everything reloads (App's refresh). */
  onChanged: () => void;
  notify: (text: string) => void;
};

export function ProjectPage({ view, version, open, back, onOpenEvent, onSettings, onChanged, notify }: PageProps) {
  const { data: d, error, savedAt } = useCached<ProjectDetail>(`projects:detail:${view.id}`, version, () => api.projectDetail(view.id));
  const { data: overview } = useCached<Overview>(LOCAL_KEY, version, api.workspaceOverview);
  const now = useNow();
  const [file, setFile] = useState<{ path: string; loading: boolean; data?: ProjectFile; error?: string } | null>(null);

  const p = d?.project;
  const history: MouliView | null =
    d && d.slug && d.year !== null && p ? { kind: "history", year: d.year, unit: p.unitCode, slug: d.slug, title: p.name } : p?.lastRun ? historyOfRun(p.lastRun) : null;

  const header = (
    <>
      <Back onClick={back} />
      <PageHeader title={p?.name ?? view.title} sub={p ? [p.unitCode, p.unitName].filter(Boolean).join(" · ") : undefined}>
        {p?.repo && (
          <Button variant="outline" onClick={() => api.openRepo(p.id).catch((e) => notify(String(e)))}>
            <ExternalLink className="size-4" />
            GitHub
          </Button>
        )}
      </PageHeader>
    </>
  );

  if (error && !d) return <>{header}<Empty icon={<TriangleAlert className="size-5" />} title="Ce projet n'a pas pu être chargé" text={`${error} ${RETRY}`} /></>;
  if (!d || !p) return <>{header}<Empty icon={<Folder className="size-5" />} title="Chargement du projet…" /></>;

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
    <div className="space-y-4 pb-10">
      {header}
      <StaleNotice error={error} savedAt={savedAt} />

      <Section>
        <Info label="Échéance">
          <span className={`font-semibold ${DEADLINE_TEXT[deadlineTone(p.end, now)]}`}>{deadlineLabel(p.end, now)}</span>
          {p.end && <span className="text-muted"> · {when(p.end).toLowerCase()}</span>}
        </Info>
        {p.start && <Info label="Début">{when(p.start)}</Info>}
        {d.defense && <Info label="Défense">{defenseLabel(d.defense, d.archivableAt, now)}</Info>}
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
      </Section>

      {!isAndroid && <Local p={p} d={d} overview={overview} version={version} now={now} onSettings={onSettings} onChanged={onChanged} notify={notify} />}

      <MouliSection p={p} history={history} version={version} open={open} />

      {d.description && (
        <Section title="Description">
          <p className="max-w-prose px-4 py-3 leading-relaxed whitespace-pre-line text-fg-2">{d.description}</p>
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
              className="flex w-full items-center gap-3 rounded-[14px] px-3 py-3 text-left enabled:hover:bg-card-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-fg">{a.name}</span>
                <span className="tnum block text-xs text-muted">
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
              <button type="button" onClick={() => showFile(f)} className="flex w-full items-center gap-3 rounded-[14px] px-3 py-2.5 text-left hover:bg-card-2">
                <FileText className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{f.path}</span>
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
                  {file?.path === f.path && file.loading ? "Ouverture…" : isPdf(f) ? <>PDF <ExternalLink className="size-3" aria-hidden /></> : f.size !== null ? sizeLabel(f.size) : ""}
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

/** The moulinette results of this project: its last run and the progress curve. */
function MouliSection({ p, history, version, open }: { p: ProjectView; history: MouliView | null; version: number; open: Open }) {
  const h = history?.kind === "history" ? history : null;
  // Same cache key as the history page: opening it after this costs nothing.
  const { data: runs } = useCached<RunSummary[]>(h ? `mouli:history:${h.year}:${h.unit}:${h.slug}` : "mouli:history:none", version, () =>
    h ? api.mouliHistory(h.year, h.unit, h.slug) : Promise.resolve([]),
  );
  return (
    <Section title="Moulinette" hint={runs && runs.length > 0 ? plural(runs.length, "passage") : undefined}>
      {p.lastRun ? (
        <RunRow run={p.lastRun} inHistory onOpen={() => open(viewOfRun(p.lastRun!))} />
      ) : (
        <p className="px-4 py-3 text-[13px] text-muted">Pas encore de passage.</p>
      )}
      {runs && runs.length > 1 && (
        <div className="px-3 py-3">
          <Curve runs={runs} onOpen={(r) => open(viewOfRun(r))} />
        </div>
      )}
      {h && runs && runs.length > 0 && (
        <button type="button" onClick={() => open(h)} className="flex w-full items-center justify-between rounded-[14px] px-3 py-3 text-left font-semibold text-accent-soft-foreground hover:bg-card-2">
          Tout l'historique
          <ChevronRight className="size-4" aria-hidden />
        </button>
      )}
    </Section>
  );
}

/* ───────────── On this computer: clone, git state, archive ───────────── */

type LocalProps = {
  p: ProjectView;
  d: ProjectDetail;
  overview: Overview | undefined;
  version: number;
  now: Date;
  onSettings: () => void;
  onChanged: () => void;
  notify: (text: string) => void;
};

function Local({ p, d, overview, version, now, onSettings, onChanged, notify }: LocalProps) {
  const local = localOf(p.id, overview);
  const live = local && !local.archived ? local : undefined;
  const { data: git } = useCached<GitState | null>(`projects:git:${live?.path ?? "none"}`, version, () => (live ? api.projectGit(p.id) : Promise.resolve(null)));
  const [folder, setFolder] = useState("");
  const [https, setHttps] = useState(false);
  const [cloning, setCloning] = useState<{ state: "running" | "error"; text?: string } | null>(null);
  const [archiving, setArchiving] = useState<"idle" | "confirm" | "running">("idle");
  const [archiveError, setArchiveError] = useState<string | null>(null);

  if (!overview) return <Section title="Sur cet ordinateur"><p className="px-4 py-3 text-[13px] text-muted">Recherche du dossier…</p></Section>;
  if (!overview.root)
    return (
      <Section title="Sur cet ordinateur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-[13px] text-muted">Choisis ton dossier des projets pour retrouver, cloner et archiver tes projets.</p>
          <Button variant="outline" onClick={onSettings}>
            Paramètres
          </Button>
        </div>
      </Section>
    );

  const archive = overview.config.archive;
  const g = gitLabel(git);
  const archivable = !!live && isArchivable(d.archivableAt, now);

  const clone = async () => {
    setCloning({ state: "running" });
    try {
      const rel = await api.cloneProject(p.id, folder, https);
      setCloning(null);
      notify(`${p.name} : cloné dans ${rel}`);
      onChanged();
    } catch (e) {
      setCloning({ state: "error", text: String(e) });
    }
  };

  const doArchive = async (allowUnpushed: boolean) => {
    setArchiving("running");
    setArchiveError(null);
    try {
      const to = await api.archiveProject(p.id, allowUnpushed);
      setArchiving("idle");
      notify(`${p.name} : archivé dans ${to}`);
      onChanged();
    } catch (e) {
      setArchiving("idle");
      setArchiveError(String(e));
    }
  };

  return (
    <Section title="Sur cet ordinateur">
      <Info label="Dépôt">
        {p.repo ? (
          <span className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 truncate rounded-[8px] bg-card-2 px-2 py-1 font-mono text-xs text-fg select-all">{https ? p.repo.https : p.repo.ssh}</code>
            <button
              type="button"
              onClick={() =>
                navigator.clipboard
                  .writeText(https ? p.repo!.https : p.repo!.ssh)
                  .then(() => notify("Adresse de clonage copiée"))
                  .catch(() => notify("Copie impossible : sélectionne l'adresse à la main."))
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent-soft-foreground hover:underline"
            >
              <Copy className="size-3.5" aria-hidden />
              Copier
            </button>
          </span>
        ) : (
          "Pas de dépôt GitHub pour ce projet"
        )}
      </Info>
      <Info label="Dossier">
        <span className={local ? "text-fg" : undefined}>{localLabel(local, archive)}</span>
        {local && <span className="block truncate font-mono text-xs text-muted">{local.path}</span>}
        {g && <span className={`block text-xs font-medium ${g.safe ? "text-success-soft-foreground" : "text-warning-soft-foreground"}`}>{g.text}</span>}
      </Info>

      {!local && p.repo && (
        <div className="space-y-2 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select label="Dossier de destination" value={folder} options={overview.folders.map((f) => ({ value: f, label: folderLabel(f) }))} onChange={setFolder} />
            <Select
              label="Protocole"
              value={https ? "https" : "ssh"}
              options={[
                { value: "ssh", label: "SSH" },
                { value: "https", label: "HTTPS" },
              ]}
              onChange={(v) => setHttps(v === "https")}
            />
            <Button variant="accent" disabled={cloning?.state === "running"} onClick={clone}>
              {cloning?.state === "running" ? "Clonage…" : "Cloner"}
            </Button>
          </div>
          <p className="text-xs text-muted">
            Dans {folder ? `${folder}/` : ""}
            {p.repo.name}
          </p>
          {cloning?.state === "error" && <p className="text-[13px] text-danger-soft-foreground">{cloning.text}</p>}
        </div>
      )}

      {archivable && (
        <div className="space-y-2 px-4 py-3">
          {archiving === "confirm" ? (
            <div className="space-y-3 rounded-[14px] bg-warning-soft px-4 py-3 text-[13px] text-fg">
              <p>
                {g && !g.safe ? `${g.text}.` : "L'état du dépôt n'a pas pu être vérifié."} Une fois archivé, le dossier est dans {archive}/{live!.rel}. Archiver quand même ?
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="solid-danger" onClick={() => doArchive(true)}>
                  Archiver quand même
                </Button>
                <Button size="sm" variant="neutral" onClick={() => setArchiving("idle")}>
                  Annuler
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] text-fg-2">
                Défense passée : le dossier peut aller dans {archive}/{live!.rel}.
              </p>
              <Button variant="outline" disabled={archiving === "running"} onClick={() => (g?.safe ? doArchive(false) : setArchiving("confirm"))}>
                {archiving === "running" ? "Archivage…" : "Archiver"}
              </Button>
            </div>
          )}
          {archiveError && <p className="text-[13px] text-danger-soft-foreground">{archiveError}</p>}
        </div>
      )}
    </Section>
  );
}

function FileBody({ id, file }: { id: number; file: { path: string; data?: ProjectFile; error?: string } }) {
  if (file.error) return <p className="px-4 pb-3 text-[13px] text-danger-soft-foreground">{file.error}</p>;
  const f = file.data!;
  if (f.text !== null)
    return (
      <div className="px-4 pb-3">
        <pre className="max-h-[28rem] overflow-auto rounded-[14px] bg-background px-4 py-3 font-mono text-xs whitespace-pre-wrap text-fg-2">{f.text}</pre>
        {f.truncated && <p className="mt-1 text-xs text-muted">Texte coupé : fichier trop long.</p>}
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

const sizeLabel = (bytes: number) => (bytes < 1024 ? `${bytes} o` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} Ko` : `${decimal(bytes / 1024 / 1024)} Mo`);
