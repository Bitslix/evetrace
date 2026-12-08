import { test as base, expect, type Page } from "@playwright/test";

/** Collects uncaught page errors and console errors (image 404s from the EVE image server excluded). */
export const test = base.extend<{ errors: string[] }>({
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const text = m.text();
      if (/Failed to load resource/.test(text)) return;
      errors.push(`console: ${text}`);
    });
    await use(errors);
  },
});

export { expect };

export interface Sample {
  corporationId: number;
  allianceId: number | null;
  characterId: number;
  characterName: string;
  otherCharacterId: number;
}

let cached: Sample | null = null;

/** Finds real ids in whatever data the instance has: biggest corp → two of its members. */
export async function sample(page: Page): Promise<Sample> {
  if (cached) return cached;
  await page.goto("/corp");
  const corpHref = await page.locator('main a[href^="/corporation/"]').first().getAttribute("href");
  expect(corpHref, "no corporation on /corp – seed some data first").toBeTruthy();
  const corporationId = Number(corpHref?.split("/").pop());

  await page.goto("/alli");
  const alliHref = await page.locator('main a[href^="/alliance/"]').first().getAttribute("href");
  const allianceId = alliHref ? Number(alliHref.split("/").pop()) : null;

  const res = await page.request.get(`/api/corplist/${corporationId}`);
  const json = (await res.json()) as { characters: { character_id: number; name: string }[] };
  expect(json.characters.length, "corporation without tracked members").toBeGreaterThanOrEqual(2);
  const [a, b] = json.characters as [
    { character_id: number; name: string },
    { character_id: number; name: string },
  ];
  cached = {
    corporationId,
    allianceId,
    characterId: a.character_id,
    characterName: a.name,
    otherCharacterId: b.character_id,
  };
  return cached;
}
