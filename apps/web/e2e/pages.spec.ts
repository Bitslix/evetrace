import { expect, sample, test } from "./fixtures";

test("home board renders figures, rankings and departures", async ({ page, errors }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "EVETrace" }).first()).toBeVisible();
  const entityLinks = page.locator(
    'main a[href^="/character/"], main a[href^="/corporation/"], main a[href^="/alliance/"]',
  );
  await expect(entityLinks.filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('[data-ui="departure-board"]')).toBeVisible();
  await expect(page.getByRole("heading", { name: "Alliance rankings" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("home board refreshes itself in the background while open", async ({ page, errors }) => {
  await page.clock.install();
  await page.goto("/");
  await expect(page.locator('[data-ui="live"]')).toBeVisible();
  const ticker = await page.locator(".marquee").elementHandle();
  const refresh = page.waitForRequest((r) => r.headers().rsc === "1" && new URL(r.url()).pathname === "/");
  await page.clock.runFor(36_000);
  await refresh;
  await expect(page.locator('[data-ui="live"]')).toHaveAttribute("title", /refreshes every 30 seconds/);
  // The running ticker is kept, not rebuilt.
  expect(await ticker?.evaluate((el) => el.isConnected)).toBe(true);
  expect(errors).toEqual([]);
});

test("home search answers in the tile", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto("/");
  await page.getByLabel("Look anyone up").fill(s.characterName.slice(0, 6));
  await expect(page.getByRole("list", { name: "Results" }).getByRole("button").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("home movement tiles open their lists", async ({ page, errors }) => {
  await page.goto("/");
  await page.getByRole("link", { name: /Corporation changes in 24 hours/ }).click();
  await expect(page).toHaveURL(/\/moves\/corporations\?days=1/);
  await expect(page.getByRole("heading", { name: "Who changed corporation" })).toBeVisible();
  // Each kind and window is one link away, and every list renders its board.
  for (const [tab, heading] of [
    ["Alliance changes", "Who changed alliance"],
    ["Biomassed", "Who was biomassed"],
    ["New corporations", "Who founded a corporation"],
  ]) {
    await page.getByRole("navigation", { name: "Movement lists" }).getByRole("link", { name: tab }).click();
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    await expect(page.locator('[data-ui="movement-table"]:visible')).toBeVisible();
  }
  await page.getByRole("link", { name: "30 days" }).click();
  await expect(page).toHaveURL(/days=30/);
  expect(errors).toEqual([]);
});

test("corporation changes: player corps by default, rows open like the board, more load on scroll", async ({
  page,
  errors,
}) => {
  await page.goto("/moves/corporations?days=30");
  await expect(page.getByRole("link", { name: "Player corporations only" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const board = page.locator('[data-ui="movement-table"]');
  const rows = board.locator("ul > li");
  const first = rows.first().getByRole("button");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(rows.first().getByRole("link", { name: /Open dossier/ })).toBeVisible();
  // Opening another row closes the first.
  await rows.nth(1).getByRole("button").click();
  await expect(first).toHaveAttribute("aria-expanded", "false");

  const shown = board.getByText(/ of [\d,]+ shown$/);
  const [, total] = (await shown.textContent())?.match(/of ([\d,]+)/) ?? [];
  test.skip(Number(total?.replace(/,/g, "")) <= 50, "fewer than one page of moves in the data");
  await expect(rows).toHaveCount(50);
  await board.getByText(/ shown$/).scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count()).toBeGreaterThan(50);
  expect(errors).toEqual([]);
});

test("unknown movement list is a 404", async ({ page }) => {
  const res = await page.goto("/moves/nope");
  expect(res?.status()).toBe(404);
});

for (const path of ["/corp", "/alli", "/stats"]) {
  test(`${path} renders`, async ({ page, errors }) => {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator("main")).not.toBeEmpty();
    expect(errors).toEqual([]);
  });
}

test("character page: all tabs open", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/character/${s.characterId}`);
  await expect(page.getByRole("heading", { name: s.characterName })).toBeVisible();
  for (const tab of [/Corporation history/, /Possible alts/, /Activity/, /Network/, /Changes/, /Timeline/]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
  }
  await page.getByRole("tab", { name: /Possible alts/ }).click();
  await expect(page.getByText("indications, not proof")).toBeVisible();
  expect(errors).toEqual([]);
});

test("dossier tabs stay tabs on ultrawide screens and remember the open tab", async ({ page, errors }) => {
  const s = await sample(page);
  await page.setViewportSize({ width: 2560, height: 1080 });
  await page.goto(`/character/${s.characterId}#activity`);
  await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Possible alts/ }).click();
  await expect(page).toHaveURL(/#alts$/);
  await page.goto(`/corporation/${s.corporationId}`);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  expect(errors).toEqual([]);
});

test("corporation history folds short NPC stopovers and can show them again", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/character/${s.characterId}#history`);
  const panel = page.getByRole("tabpanel", { name: "Corporation history" });
  const rows = panel.locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  const toggle = panel.locator('[data-ui="stopover-toggle"]');
  if ((await toggle.count()) === 0) return; // this character never waited in an NPC corp
  const folded = await rows.count();
  await expect(panel.getByText(/^via/).first()).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveText("Fold stopovers");
  expect(await rows.count()).toBeGreaterThan(folded);
  expect(errors).toEqual([]);
});

test("changes tab explains that transfer hints are indications only", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/character/${s.characterId}#changes`);
  const card = page.locator('[data-ui="ownership"]');
  await expect(card).toBeVisible();
  await expect(card.getByText("Indication, not proof.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("character page shows the killmail summary above the tabs", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/character/${s.characterId}`);
  const summary = page.locator('[data-ui="activity-summary"]');
  if ((await summary.count()) > 0) {
    const tabs = page.getByRole("tablist");
    const [a, b] = [await summary.boundingBox(), await tabs.boundingBox()];
    expect(a && b && a.y < b.y).toBe(true);
    await page.getByRole("tab", { name: "Activity" }).click();
    await expect(summary).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test("character timeline: killmail months link to zKillboard in a new tab", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/character/${s.characterId}`);
  const links = page.locator('[aria-label="Character timeline"] a');
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute(
      "href",
      /^https:\/\/zkillboard\.com\/character\/\d+\/(kills|losses)\/year\/\d{4}\/month\/\d{1,2}\/$/,
    );
    await expect(link).toHaveAttribute("target", "_blank");
  }
  expect(errors).toEqual([]);
});

test("biomassed list marks characters older than 15 years", async ({ page, errors }) => {
  await page.goto("/moves/biomassed?days=30");
  const badges = page.locator('[data-ui="veteran-badge"]:visible');
  test.skip((await badges.count()) === 0, "no veteran biomassed in the last 30 days");
  await expect(badges.first()).toHaveText(/^\d+y veteran$/i);
  const years = Number(((await badges.first().textContent()) ?? "").match(/\d+/)?.[0]);
  expect(years).toBeGreaterThanOrEqual(15);
  await expect(page.getByText(/over 15 years old/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("corporation page: members and alt clusters", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/corporation/${s.corporationId}`);
  await page.getByRole("tab", { name: "Members" }).click();
  await expect(page.getByRole("tabpanel").locator('a[href^="/character/"]').first()).toBeVisible();
  for (const tab of ["Flows", /Timeline/, "Activity", "Alt clusters", /Changes/, "About", "Overview"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test("corporation page: recruitment tab explains its status", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/corporation/${s.corporationId}`);
  await page.getByRole("tab", { name: "Recruitment" }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByText("Recruitment status")).toBeVisible();
  await expect(panel.getByText(/not available through ESI/)).toBeVisible();
  await expect(panel.getByText("Latest recruits")).toBeVisible();
  expect(errors).toEqual([]);
});

test("alliance page renders", async ({ page, errors }) => {
  const s = await sample(page);
  test.skip(!s.allianceId, "no alliance in the data");
  const res = await page.goto(`/alliance/${s.allianceId}`);
  expect(res?.status()).toBe(200);
  await page.getByRole("tab", { name: /Corporations/ }).click();
  await expect(page.getByRole("tabpanel").locator('a[href^="/corporation/"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("compare page shows pair signals and shared timeline", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto(`/compare?ids=${s.characterId},${s.otherCharacterId}`);
  await expect(page.getByRole("heading", { name: "Alt signals" })).toBeVisible();
  await expect(page.getByRole("img", { name: /shared time axis/ })).toBeVisible();
  // Remove one → the "add at least two" hint appears.
  await page
    .getByRole("link", { name: /^Remove / })
    .first()
    .click();
  await expect(page.getByText("Add at least two characters")).toBeVisible();
  expect(errors).toEqual([]);
});

test("search palette finds a character", async ({ page, errors }) => {
  const s = await sample(page);
  await page.goto("/");
  await page.keyboard.press("/");
  const input = page.getByRole("dialog").getByRole("combobox");
  await expect(input).toBeVisible();
  await input.fill(s.characterName);
  await page
    .getByRole("dialog")
    .getByRole("option", { name: new RegExp(s.characterName) })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/character/${s.characterId}$`));
  expect(errors).toEqual([]);
});
