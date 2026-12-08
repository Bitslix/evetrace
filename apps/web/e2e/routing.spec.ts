import { expect, sample, test } from "./fixtures";

test("name URLs redirect permanently to the id URL", async ({ page, request }) => {
  const s = await sample(page);
  for (const prefix of ["/character/", "/pilot/"]) {
    const res = await request.get(`${prefix}${encodeURIComponent(s.characterName)}`, { maxRedirects: 0 });
    expect(res.status(), prefix).toBe(308);
    expect(res.headers().location).toMatch(new RegExp(`/character/${s.characterId}$`));
  }
});

test("ids of another entity type redirect to the right page", async ({ page, request }) => {
  const s = await sample(page);
  const res = await request.get(`/character/${s.corporationId}`, { maxRedirects: 0 });
  expect(res.status()).toBe(308);
  expect(res.headers().location).toMatch(new RegExp(`/corporation/${s.corporationId}$`));
});

test("impossible ids and unknown names are real 404s", async ({ request }) => {
  for (const path of [
    "/character/12",
    "/character/99999999999",
    "/alliance/12345678",
    "/character/No%20Such%20Pilot%20zzzq",
  ]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(404);
  }
});

test("old list URLs redirect", async ({ page, request }) => {
  const s = await sample(page);
  const res = await request.get(`/list/corp/char/current/${s.corporationId}/1`, { maxRedirects: 0 });
  expect([307, 308]).toContain(res.status());
  expect(res.headers().location).toMatch(new RegExp(`/corporation/${s.corporationId}$`));
});

test("API v1 keeps the old format and CORS", async ({ page, request }) => {
  const s = await sample(page);
  const res = await request.get(`/api/character/${s.characterId}`);
  expect(res.status()).toBe(200);
  expect(res.headers()["access-control-allow-origin"]).toBe("*");
  const json = await res.json();
  expect(json.info[0].character_id).toBe(s.characterId);
  expect(Array.isArray(json.history)).toBe(true);
});

test("API v2 alts responds with a disclaimer", async ({ page, request }) => {
  const s = await sample(page);
  const json = await (await request.get(`/api/v2/character/${s.characterId}/alts`)).json();
  expect(json.characterId).toBe(s.characterId);
  expect(typeof json.disclaimer).toBe("string");
  expect(Array.isArray(json.candidates)).toBe(true);
});

test("Open Graph image is a PNG", async ({ page, request }) => {
  const s = await sample(page);
  const res = await request.get(`/character/${s.characterId}/opengraph-image`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
});

/** What a link-preview bot (Discord, Facebook, X) reads: everything in <head>, absolute image URLs. */
async function previewTags(request: import("@playwright/test").APIRequestContext, path: string) {
  const html = await (await request.get(path, { headers: { "User-Agent": "Discordbot/2.0" } })).text();
  const head = html.slice(0, html.indexOf("</head>"));
  const tag = (attr: string, key: string) =>
    head.match(new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`))?.[1] ?? null;
  return {
    title: tag("property", "og:title"),
    description: tag("property", "og:description"),
    url: tag("property", "og:url"),
    image: tag("property", "og:image"),
    twitterCard: tag("name", "twitter:card"),
    themeColor: tag("name", "theme-color"),
    canonical: head.match(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/)?.[1] ?? null,
  };
}

test("every kind of page has a complete link preview with its own image", async ({ page, request }) => {
  const s = await sample(page);
  for (const path of [
    "/",
    `/character/${s.characterId}`,
    `/corporation/${s.corporationId}`,
    "/corp",
    "/stats",
    "/moves/biomassed",
  ]) {
    const t = await previewTags(request, path);
    expect(t.title, path).toBeTruthy();
    expect(t.description, path).toBeTruthy();
    expect(t.twitterCard, path).toBe("summary_large_image");
    expect(t.themeColor, path).toBeTruthy();
    expect(t.canonical, path).toMatch(/^https?:\/\//);
    expect(t.url, path).toBe(t.canonical);
    expect(t.image, path).toMatch(/^https?:\/\/.+opengraph-image/);
    const img = await request.get(new URL(t.image as string).pathname);
    expect(img.status(), path).toBe(200);
    expect(img.headers()["content-type"], path).toBe("image/png");
  }
});

test("robots, sitemap, manifest and icons are served", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Sitemap:");
  expect(robots).toContain("Disallow: /api/");
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("<urlset");
  expect(sitemap).toContain("/moves/biomassed</loc>");
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.short_name).toBe("EVETrace");
  for (const path of ["/favicon.ico", "/icon.svg", "/apple-icon.png", "/icon-192.png", "/icon-512.png"])
    expect((await request.get(path)).status(), path).toBe(200);
});
