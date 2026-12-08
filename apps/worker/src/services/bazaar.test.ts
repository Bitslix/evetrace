import { describe, expect, it } from "vitest";
import { classifyTitle, parseBazaarPage } from "./bazaar";

describe("classifyTitle", () => {
  it("sale threads, with or without WTS", () => {
    expect(classifyTitle("WTS 33M Moros/BR L4s pilot", "Wind Air")).toEqual({ kind: "wts", sold: false });
    expect(classifyTitle("Darcey lamas 5.0~5.5 m sp, 2.0bill isk minimum bid", "Darcey Lamas").kind).toBe(
      "wts",
    );
  });
  it("sold in the title", () => {
    expect(classifyTitle("[SOLD] WTS 80M SP pilot", "X")).toEqual({ kind: "wts", sold: true });
    expect(classifyTitle("WTS pilot - not sold yet", "X").sold).toBe(false);
  });
  it("buyers and staff are not characters for sale", () => {
    expect(classifyTitle("WTB miners", "dasalt Xadi").kind).toBe("wtb");
    expect(classifyTitle("Looking for a 2008 character", "Y").kind).toBe("wtb");
    expect(classifyTitle("Bazaar rules reminder", "ISD Buldath").kind).toBe("other");
  });
});

describe("parseBazaarPage", () => {
  it("takes the original poster's display name and skips pinned threads", () => {
    const page = parseBazaarPage({
      users: [
        { id: 1, username: "ISD_Buldath", name: "ISD Buldath" },
        { id: 2, username: "Feihtproc", name: "" },
        { id: 3, username: "Some_Buyer", name: "Some Buyer" },
      ],
      topic_list: {
        more_topics_url: "/c/marketplace/character-bazaar/60?page=1",
        topics: [
          {
            id: 10,
            slug: "welcome",
            title: "Welcome to the Character Bazaar",
            posts_count: 1,
            created_at: "2022-06-05T17:11:08Z",
            last_posted_at: null,
            pinned: true,
            closed: true,
            posters: [{ user_id: 1, description: "Original Poster" }],
          },
          {
            id: 11,
            slug: "wts-feihtproc",
            title: "WTS Feihtproc 2010 character",
            posts_count: 8,
            created_at: "2026-11-12T10:00:00Z",
            last_posted_at: "2026-11-20T10:00:00Z",
            pinned: false,
            closed: false,
            posters: [
              { user_id: 3, description: "Frequent Poster" },
              { user_id: 2, description: "Original Poster" },
            ],
          },
        ],
      },
    });
    expect(page.more).toBe(true);
    expect(page.topics).toHaveLength(1);
    expect(page.topics[0]).toMatchObject({ topicId: 11, authorName: "Feihtproc", kind: "wts", sold: false });
  });
});
