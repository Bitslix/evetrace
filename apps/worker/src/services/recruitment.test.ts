import { describe, expect, it } from "vitest";
import { isSeeking, parseForumPage } from "./recruitment";

describe("isSeeking", () => {
  it("spots pilots looking for a corporation", () => {
    expect(isSeeking("USTZ 200mil pvp toon plus 3 alts looking for pvp corperatoin")).toBe(true);
    expect(isSeeking("Returning player seeking a new home")).toBe(true);
    expect(isSeeking("LF corp, EU TZ miner")).toBe(true);
  });

  it("keeps corporations looking for pilots as adverts", () => {
    expect(isSeeking("[HRDKX] Hard Knocks Inc. Recruiting PVPers in all TZs")).toBe(false);
    expect(isSeeking("Looking for pilots! Null sec PvP corp [ABC]")).toBe(false);
    expect(isSeeking("Cult Of Magik (WH/HS/LS Corporation)")).toBe(false);
  });
});

describe("parseForumPage", () => {
  it("skips pinned threads and takes the original poster's display name", () => {
    const { ads, more } = parseForumPage(
      {
        users: [
          { id: 1, username: "ISD_Buldath", name: "ISD Buldath" },
          { id: 2, username: "Julius_Kane", name: "" },
        ],
        topic_list: {
          more_topics_url: "/c/63?page=1",
          topics: [
            {
              id: 10,
              slug: "welcome",
              title: "Welcome to the Recruitment Center",
              posts_count: 1,
              created_at: "2022-06-05T00:00:00Z",
              last_posted_at: "2022-06-05T00:00:00Z",
              pinned: true,
              closed: true,
              posters: [{ user_id: 1, description: "Original Poster" }],
            },
            {
              id: 11,
              slug: "hepae",
              title: "[HEPAE] High-Sec Recruitment | US TZ",
              posts_count: 4,
              created_at: "2026-11-01T00:00:00Z",
              last_posted_at: "2026-12-08T00:00:00Z",
              pinned: false,
              closed: false,
              posters: [{ user_id: 2, description: "Original Poster, Most Recent Poster" }],
            },
          ],
        },
      },
      63,
    );
    expect(more).toBe(true);
    expect(ads).toHaveLength(1);
    expect(ads[0]).toMatchObject({ topicId: 11, categoryId: 63, authorName: "Julius Kane", seeking: false });
  });
});
