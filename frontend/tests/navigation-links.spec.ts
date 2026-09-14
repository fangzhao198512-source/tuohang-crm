import { expect, test } from "@playwright/test";

test("every sidebar submenu and tool entry opens its declared view", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/");
  await page.locator("#loginEmail").fill("admin@goodjob.com");
  await page.locator("#loginPassword").fill("goodjob123");
  await page.locator("#loginButton").click();
  await expect(page.locator("body")).toHaveClass(/is-authenticated/u);

  const entries = await page.locator(".sidebar button[data-view]").evaluateAll((buttons) => buttons.map((button, index) => ({
    index,
    target: (button as HTMLElement).dataset.view || "",
    label: button.getAttribute("title") || button.textContent?.trim() || ""
  })));
  expect(entries.length).toBeGreaterThanOrEqual(40);

  for (const entry of entries) {
    const button = page.locator(".sidebar button[data-view]").nth(entry.index);
    const section = button.locator("xpath=ancestor::details[1]");
    if (await section.count()) {
      const isOpen = await section.getAttribute("open");
      if (isOpen === null) await section.locator(":scope > summary").click();
    }
    await expect(button, `${entry.label} should be visible`).toBeVisible();
    await button.click();
    const target = page.locator(`#${entry.target}`);
    await expect(target, `${entry.label} should activate #${entry.target}`).toHaveClass(/active/u);
    await expect.poll(async () => (await target.innerText()).trim().length, {
      message: `${entry.label} should not open a blank view`,
      timeout: 5_000
    }).toBeGreaterThan(0);
  }

  const toolsButton = page.locator('.sidebar button[data-view="tools"]');
  const toolsSection = toolsButton.locator("xpath=ancestor::details[1]");
  if (await toolsSection.getAttribute("open") === null) await toolsSection.locator(":scope > summary").click();
  await toolsButton.click();
  await expect(page.locator("#tools")).toHaveClass(/active/u);

  const toolEntries = await page.locator("#toolCards [data-tool-view]").evaluateAll((buttons) => buttons.map((button, index) => ({
    index,
    target: (button as HTMLElement).dataset.toolView || "",
    label: button.textContent?.replace(/\s+/gu, " ").trim() || ""
  })));
  expect(toolEntries).toHaveLength(5);
  for (const entry of toolEntries) {
    await page.locator("#toolCards [data-tool-view]").nth(entry.index).click();
    const target = page.locator(`#${entry.target}`);
    await expect(target, `${entry.label} should activate #${entry.target}`).toHaveClass(/active/u);
    await expect.poll(async () => (await target.innerText()).trim().length, {
      message: `${entry.label} should not open a blank view`,
      timeout: 5_000
    }).toBeGreaterThan(0);
    if (entry.index < toolEntries.length - 1) {
      const parent = page.locator('.sidebar button[data-view="tools"]');
      const parentSection = parent.locator("xpath=ancestor::details[1]");
      if (await parentSection.getAttribute("open") === null) await parentSection.locator(":scope > summary").click();
      await parent.click();
    }
  }
});
