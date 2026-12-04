import { describe, expect, it } from "vitest";
import { postDate } from "../pages/Teams";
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
