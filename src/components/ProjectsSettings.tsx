import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { ArchiveEvent, WorkspaceConfig } from "../lib/types";
import { Button, FieldRow, Section, Switch, TextInput } from "./ui";

/**
 * Paramètres › Projets: the projects folder, the archive folder and automatic archiving. Saved
 * by Rust in ~/.config/epiplan/workspace.json (checked there: the folder must exist).
 */
export function ProjectsSettings({ toast, onChanged }: { toast: (text: string) => void; onChanged: () => void }) {
  const [saved, setSaved] = useState<WorkspaceConfig | null>(null);
  const [root, setRoot] = useState("");
  const [archive, setArchive] = useState("archive");
  const [busy, setBusy] = useState(false);
  /** Defense over but something is not pushed: archived only if confirmed here. */
  const [held, setHeld] = useState<ArchiveEvent[]>([]);

  // "Archiver maintenant": what the refresh would archive, even with automatic archiving off.
  // The defense must be over; projects with unpushed work wait for a second click.
  const archiveNow = async () => {
    setBusy(true);
    setHeld([]);
    try {
      const events = await api.checkArchives(true);
      const moved = events.filter((e) => e.state === "archived").length;
      const blocked = events.filter((e) => e.state === "blocked");
      setHeld(blocked.filter((e) => !e.error));
      const failed = blocked.filter((e) => e.error);
      toast(
        events.length === 0
          ? "Aucun projet à archiver : aucune défense n'est passée pour les projets sur cet ordinateur."
          : [
              moved > 0 && `${moved} projet${moved > 1 ? "s" : ""} archivé${moved > 1 ? "s" : ""}`,
              blocked.length - failed.length > 0 && `${blocked.length - failed.length} avec des changements non poussés`,
              failed.length > 0 && `${failed.length} impossible${failed.length > 1 ? "s" : ""} : ${failed[0].error}`,
            ]
              .filter(Boolean)
              .join(", "),
      );
      if (moved > 0) onChanged();
    } catch (e) {
      toast(`Archivage impossible : ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const archiveAnyway = async (ev: ArchiveEvent) => {
    setBusy(true);
    try {
      const to = await api.archiveProject(ev.projectId, true);
      setHeld((h) => h.filter((e) => e.projectId !== ev.projectId));
      toast(`${ev.name} archivé dans ${to}`);
      onChanged();
    } catch (e) {
      toast(`${ev.name} non archivé : ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    api
      .workspaceConfig()
      .then((c) => {
        setSaved(c);
        setRoot(c.root ?? "");
        setArchive(c.archive);
      })
      .catch(() => setSaved(null));
  }, []);

  const save = async (patch: Partial<WorkspaceConfig>, done: string) => {
    if (!saved) return;
    try {
      const next = await api.setWorkspaceConfig({ ...saved, ...patch });
      setSaved(next);
      setRoot(next.root ?? "");
      setArchive(next.archive);
      toast(done);
    } catch (e) {
      toast(`Non enregistré : ${String(e)}`);
    }
  };

  if (!saved) return null;
  const changed = root.trim() !== (saved.root ?? "") || archive.trim() !== saved.archive;

  return (
    <Section title="Projets">
      <div className="space-y-4 px-4 py-3">
        <label htmlFor="projects-root" className="block space-y-1.5">
          <span className="block font-medium text-fg">Dossier des projets</span>
          <span className="block text-[13px] text-muted">
            Epiplan y retrouve tes projets (sous-dossiers compris, sur 4 niveaux) et y clone les nouveaux. ~ accepté.
          </span>
          <TextInput id="projects-root" value={root} onChange={(e) => setRoot(e.target.value)} placeholder="~/Documents/epitech" className="font-mono sm:w-80!" />
        </label>
        <label htmlFor="projects-archive" className="block space-y-1.5">
          <span className="block font-medium text-fg">Dossier d'archive</span>
          <span className="block text-[13px] text-muted">Dans le dossier des projets. Un projet y garde le même chemin.</span>
          <TextInput id="projects-archive" value={archive} onChange={(e) => setArchive(e.target.value)} placeholder="archive" className="font-mono sm:w-80!" />
        </label>
        <Button variant="primary" disabled={!changed} onClick={() => save({ root: root.trim() || null, archive: archive.trim() }, "Dossiers enregistrés")}>
          Enregistrer
        </Button>
      </div>
      <FieldRow
        label="Archiver automatiquement après la défense"
        hint="Dès 18 h le jour de la défense (ou à l'ouverture suivante), si tout est commité et poussé. Sinon une notification, et le bouton « Archiver » reste sur la fiche du projet."
      >
        <Switch
          label="Archiver automatiquement après la défense"
          checked={saved.autoArchive}
          onChange={(v) => save({ autoArchive: v }, v ? "Archivage automatique activé" : "Archivage automatique désactivé")}
        />
      </FieldRow>
      <FieldRow
        label="Archiver maintenant"
        hint="Range tout de suite les projets dont la défense est passée, même si l'archivage automatique est désactivé."
      >
        <Button variant="outline" disabled={busy || !saved.root} onClick={archiveNow}>
          {busy ? "Archivage…" : "Archiver maintenant"}
        </Button>
      </FieldRow>
      {held.length > 0 && (
        <div className="space-y-2 px-4 py-3">
          <p className="text-[13px] font-medium text-warning-soft-foreground">Défense passée, mais des changements ne sont pas commités ou poussés :</p>
          {held.map((ev) => (
            <div key={ev.projectId} className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-fg">
                {ev.name} <span className="text-muted">· {ev.rel}</span>
              </span>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => archiveAnyway(ev)}>
                Archiver quand même
              </Button>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
