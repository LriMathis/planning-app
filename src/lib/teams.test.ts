import { describe, expect, it } from "vitest";
import { plainText, postDate, toMessage } from "./teams";
import { freshPosts } from "./watcher";

describe("freshPosts", () => {
  const posts = [{ id: "3" }, { id: "2" }, { id: "1" }];

  it("announces nothing the first time, only remembers", () => {
    expect(freshPosts(posts, null)).toEqual([]);
  });

  it("announces the posts not seen yet", () => {
    expect(freshPosts(posts, ["1", "2"])).toEqual([{ id: "3" }]);
  });
});

describe("postDate", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  it("is relative for recent posts", () => {
    expect(postDate("2026-12-03T11:59:40Z", now)).toBe("à l'instant");
    expect(postDate("2026-12-03T11:35:00Z", now)).toBe("il y a 25 min");
    expect(postDate("2026-12-03T09:00:00Z", now)).toBe("il y a 3 h");
  });
});

describe("plainText", () => {
  it("drops the Markdown marks and joins the lines", () => {
    expect(plainText("**Salut** à *tous*\n\n- un [lien](https://x.y)\n1. deux")).toBe("Salut à tous un lien deux");
  });
  it("cuts long texts", () => {
    expect(plainText("a ".repeat(200), 11)).toBe("a a a a a…");
  });
});

describe("toMessage", () => {
  const post = {
    id: "1",
    author: "Jordan De gruttola",
    channel: null,
    subject: "Noël",
    text: "Rendez-vous **jeudi**",
    created: "2026-12-03T11:00:00Z",
    url: null,
    replies: null,
    bannerTitle: "Soirée",
    bannerColor: "mulberryRed",
    bannerImageUrl: null,
  };
  it("keeps the followed channel's name and a plain preview", () => {
    const m = toMessage(post, "Général");
    expect(m.channel).toBe("Général");
    expect(m.preview).toBe("Noël · Rendez-vous jeudi");
    expect(m.bannerColor).toBe("mulberryRed");
  });
});
