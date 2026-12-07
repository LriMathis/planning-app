// My project folders as the Projects page and the watcher show them: where a project is on this
// computer, whether it can go to the archive, and what to say after an archiving check. No React
// here: tested in workspace.test.ts. The moves themselves are done (and checked again) in Rust.

import { hm, longDay } from "./format";
import type { ArchiveEvent, GitState, LocalProject, Overview } from "./types";

/** The folder of a project: the one in use first, else its archived copy. */
export function localOf(projectId: number, overview: Overview | undefined): LocalProject | undefined {
  const mine = (overview?.local ?? []).filter((l) => l.projectId === projectId);
  return mine.find((l) => !l.archived) ?? mine[0];
}

/** "Cloné dans maths/110borwein", "Archivé dans archive/maths/110borwein", "Pas sur cet ordinateur". */
export function localLabel(local: LocalProject | undefined, archive: string): string {
  if (!local) return "Pas sur cet ordinateur";
  return local.archived ? `Archivé dans ${archive}/${local.rel}` : `Cloné dans ${local.rel}`;
}

/** What git says, in a few words; `safe` when everything is on GitHub. */
export function gitLabel(g: GitState | null | undefined): { text: string; safe: boolean } | null {
  if (!g) return null;
  const issues = [
    g.dirty && "modifications non commitées",
    g.unpushed && `${g.unpushed} commit${g.unpushed > 1 ? "s" : ""} non poussé${g.unpushed > 1 ? "s" : ""}`,
    !g.upstream && "branche sans dépôt distant suivi",
  ].filter(Boolean) as string[];
  if (issues.length === 0) return { text: "Tout est poussé", safe: true };
  const text = issues.join(", ");
  return { text: text[0].toUpperCase() + text.slice(1), safe: false };
}

/** From 18:00 (Paris) on the defense day, computed in Rust. */
export const isArchivable = (archivableAt: string | null, now: Date) => archivableAt !== null && Date.parse(archivableAt) <= now.getTime();

/** "Défense lundi 14 décembre à 10:00, archivable dès 18:00" or "Défense passée le …". */
export function defenseLabel(defense: string | null, archivableAt: string | null, now: Date): string | null {
  if (!defense) return null;
  const day = `${longDay(defense).toLowerCase()} à ${hm(defense)}`;
  if (isArchivable(archivableAt, now)) return `Défense passée (${day})`;
  return `Défense ${day}${archivableAt ? `, archivable dès ${hm(archivableAt)} ce jour-là` : ""}`;
}

export type ArchiveMessage = { title: string; body: string; projectId: number; name: string };

/**
 * What to tell after an archiving check, and what to remember. Each archiving is announced; a
 * project left in place because something is not pushed is announced once per defense (the
 * check runs at every refresh).
 */
export function archiveNews(events: ArchiveEvent[], warned: string[]): { messages: ArchiveMessage[]; warned: string[] } {
  const next = [...warned];
  const messages: ArchiveMessage[] = [];
  for (const e of events) {
    if (e.state === "archived") {
      messages.push({ title: "Projet archivé", body: `${e.name} → ${e.to ?? e.rel}`, projectId: e.projectId, name: e.name });
      continue;
    }
    if (e.state !== "blocked") continue;
    const key = `${e.projectId}@${e.defense}`;
    if (next.includes(key)) continue;
    next.push(key);
    const why = e.error ? "le dossier n'a pas pu être déplacé" : "des changements ne sont pas poussés";
    messages.push({ title: e.name, body: `défense passée, mais ${why}`, projectId: e.projectId, name: e.name });
  }
  return { messages, warned: next.slice(-200) };
}

/** A clone destination for the folder picker: "" is the projects folder itself. */
export const folderLabel = (folder: string) => (folder === "" ? "Dossier des projets" : folder);
