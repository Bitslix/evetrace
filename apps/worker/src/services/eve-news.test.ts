import { describe, expect, it } from "vitest";
import { activeEvent, eventWindow, type FeedItem, ogImage } from "./eve-news";

const at = (iso: string) => Date.parse(iso) / 1000;

/** Abridged from https://www.eveonline.com/rss/json in December 2026. */
const live: FeedItem = {
  title: "Winter Nexus Is Live: Brave the Storms ",
  link: "https://www.eveonline.com/news/view/winter-nexus-is-live-brave-the-storms",
  description:
    "<p>Volatile Ice Storms have arrived. Combat, hacking, and ice mining sites await inside every storm until 7 January.&#160;</p>",
  tags: ["in-game-events"],
  publishingDate: "2026-12-08T00:00:00",
};
const announced: FeedItem = {
  title: "Winter Nexus Returns on 8 December ",
  link: "https://www.eveonline.com/news/view/winter-nexus-returns-on-8-december",
  description: "",
  tags: ["in-game-events"],
  publishingDate: "2026-12-03T00:00:00",
};
const sale: FeedItem = {
  title: "2 for 1 Mastery Packs in the NES ",
  link: "https://www.eveonline.com/news/view/2-for-1-mastery-packs-in-the-nes",
  description:
    "<p>From 11:00 UTC on 4 December to 23:59 UTC on 9 December, every Mastery pack is 2 for 1.</p>",
  tags: ["store"],
  publishingDate: "2026-12-04T00:00:00",
};

describe("eventWindow", () => {
  it("reads the end from the text, across new year", () => {
    expect(eventWindow(live)).toEqual({
      startsAt: at("2026-12-08T00:00:00Z"),
      endsAt: at("2027-01-08T00:00:00Z") - 1,
    });
  });

  it("starts an announcement on the date in its title, for two weeks without an end date", () => {
    expect(eventWindow(announced)).toEqual({
      startsAt: at("2026-12-08T00:00:00Z"),
      endsAt: at("2026-12-22T00:00:00Z"),
    });
  });

  it("reads 'until 23:59 UTC on 9 December'", () => {
    const w = eventWindow({
      ...sale,
      tags: ["in-game-events"],
      description: "<p>Runs until 23:59 UTC on 9 December.</p>",
    });
    expect(w?.endsAt).toBe(at("2026-12-10T00:00:00Z") - 1);
  });

  it("ignores articles that are no event", () => {
    expect(eventWindow(sale)).toBeNull();
  });
});

describe("activeEvent", () => {
  const feed = [announced, sale, live];

  it("picks the newest running event", () => {
    expect(activeEvent(feed, at("2026-12-10T12:00:00Z"))?.link).toBe(live.link);
  });

  it("shows nothing before an announced event starts or after it ends", () => {
    expect(activeEvent([announced, sale], at("2026-12-05T12:00:00Z"))).toBeNull();
    expect(activeEvent(feed, at("2027-01-09T12:00:00Z"))).toBeNull();
  });
});

describe("ogImage", () => {
  it("takes the header image from CCP's CDN in a wider size", () => {
    const html =
      '<meta data-rh="true" property="og:image" content="https://images.ctfassets.net/7lhcm73ukv5p/6AO2/aec7/Header_1920x1080.jpg?fm=jpg&amp;w=1200&amp;h=630&amp;fit=fill"/>';
    expect(ogImage(html)).toBe(
      "https://images.ctfassets.net/7lhcm73ukv5p/6AO2/aec7/Header_1920x1080.jpg?fm=jpg&w=1600&q=80",
    );
  });

  it("refuses images from elsewhere", () => {
    expect(ogImage('<meta property="og:image" content="https://evil.example/x.jpg"/>')).toBeNull();
    expect(ogImage("<html></html>")).toBeNull();
  });
});
