import { describe, expect, it } from "vitest";
import type { ArchiveEvent, LocalProject, Overview } from "./types";
import { archiveNews, defenseLabel, folderLabel, gitLabel, isArchivable, localLabel, localOf } from "./workspace";

const local = (projectId: number | null, rel: string, archived = false): LocalProject => ({
  projectId,
  rel,
  archived,
  path: `/home/me/epitech/${archived ? "archive/" : ""}${rel}`,
  remote: null,
});
const overview = (items: LocalProject[]): Overview => ({
  config: { root: "~/epitech", archive: "archive", autoArchive: true },
  root: "/home/me/epitech",
  local: items,
  folders: [""],
});

describe("local folders", () => {
  it("prefer the folder in use over an archived copy", () => {
    const o = overview([local(1, "old/p", true), local(1, "maths/p"), local(null, "misc")]);
    expect(localOf(1, o)?.rel).toBe("maths/p");
    expect(localOf(2, o)).toBeUndefined();
    expect(localOf(1, undefined)).toBeUndefined();
  });

  it("read as a sentence", () => {
    expect(localLabel(local(1, "maths/110borwein"), "archive")).toBe("Cloné dans maths/110borwein");
    expect(localLabel(local(1, "maths/110borwein", true), "archive")).toBe("Archivé dans archive/maths/110borwein");
    expect(localLabel(undefined, "archive")).toBe("Pas sur cet ordinateur");
    expect(folderLabel("")).toBe("Dossier des projets");
  });

  it("say what is not on GitHub", () => {
    expect(gitLabel({ dirty: false, upstream: true, unpushed: 0 })).toEqual({ text: "Tout est poussé", safe: true });
    expect(gitLabel({ dirty: true, upstream: true, unpushed: 2 })).toEqual({ text: "Modifications non commitées, 2 commits non poussés", safe: false });
    expect(gitLabel({ dirty: false, upstream: false, unpushed: null })?.safe).toBe(false);
    expect(gitLabel(null)).toBeNull();
  });
});

describe("defense", () => {
  const defense = "2026-12-10T09:00+01:00";
  const at = "2026-12-10T18:00+01:00";
  it("frees the folder from 18:00 that day", () => {
    expect(isArchivable(at, new Date("2026-12-10T17:59:00+01:00"))).toBe(false);
    expect(isArchivable(at, new Date("2026-12-10T18:00:00+01:00"))).toBe(true);
    expect(isArchivable(at, new Date("2026-12-11T08:00:00+01:00"))).toBe(true);
    expect(isArchivable(null, new Date())).toBe(false);
  });
  it("reads as a sentence", () => {
    expect(defenseLabel(defense, at, new Date("2026-12-09T12:00:00+01:00"))).toBe("Défense jeudi 10 décembre à 09:00, archivable dès 18:00 ce jour-là");
    expect(defenseLabel(defense, at, new Date("2026-12-11T12:00:00+01:00"))).toBe("Défense passée (jeudi 10 décembre à 09:00)");
    expect(defenseLabel(null, null, new Date())).toBeNull();
  });
});

describe("archiveNews", () => {
  const ev = (state: ArchiveEvent["state"], over: Partial<ArchiveEvent> = {}): ArchiveEvent => ({
    projectId: 1,
    name: "My Hunter",
    rel: "maths/myhunter",
    defense: "2026-12-10T09:00+01:00",
    state,
    git: null,
    to: state === "archived" ? "archive/maths/myhunter" : null,
    error: null,
    ...over,
  });

  it("announces every archiving", () => {
    expect(archiveNews([ev("archived")], []).messages).toEqual([{ title: "Projet archivé", body: "My Hunter → archive/maths/myhunter", projectId: 1, name: "My Hunter" }]);
  });

  it("warns once about unpushed work, and says nothing when only due", () => {
    const first = archiveNews([ev("blocked"), ev("due", { projectId: 2 })], []);
    expect(first.messages).toEqual([{ title: "My Hunter", body: "défense passée, mais des changements ne sont pas poussés", projectId: 1, name: "My Hunter" }]);
    expect(archiveNews([ev("blocked")], first.warned).messages).toEqual([]);
    // A new defense date (a second defense): warned again.
    expect(archiveNews([ev("blocked", { defense: "2027-01-10T09:00+01:00" })], first.warned).messages).toHaveLength(1);
  });
});
