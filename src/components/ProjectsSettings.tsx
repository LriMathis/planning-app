import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { WorkspaceConfig } from "../lib/types";
import { Button, FieldRow, Section, Switch } from "./ui";

const input = "h-8 w-full rounded-md border border-line bg-bg px-3 text-[13px] text-fg outline-none focus:border-accent sm:w-64";

/**
 * Paramètres › Projets: the projects folder, the archive folder and automatic archiving. Saved
 * by Rust in ~/.config/epiplan/workspace.json (checked there: the folder must exist).
 */
export function ProjectsSettings({ toast }: { toast: (text: string) => void }) {
  const [saved, setSaved] = useState<WorkspaceConfig | null>(null);
  const [root, setRoot] = useState("");
  const [archive, setArchive] = useState("archive");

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
      <div className="space-y-3 px-4 py-3">
        <label className="block space-y-1">
          <span className="block text-[13px] text-fg">Dossier des projets</span>
          <span className="block text-xs text-faint">
            Epiplan y retrouve tes projets (sous-dossiers compris, sur 4 niveaux) et y clone les nouveaux. ~ accepté.
          </span>
          <input value={root} onChange={(e) => setRoot(e.target.value)} placeholder="~/Documents/epitech" className={input} />
        </label>
        <label className="block space-y-1">
          <span className="block text-[13px] text-fg">Dossier d'archive</span>
          <span className="block text-xs text-faint">Dans le dossier des projets. Un projet y garde le même chemin.</span>
          <input value={archive} onChange={(e) => setArchive(e.target.value)} placeholder="archive" className={input} />
        </label>
        <Button variant="outline" disabled={!changed} onClick={() => save({ root: root.trim() || null, archive: archive.trim() }, "Dossiers enregistrés")}>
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
    </Section>
  );
}
