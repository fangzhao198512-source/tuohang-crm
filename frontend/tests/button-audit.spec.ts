import { expect, test } from "@playwright/test";

async function login(page: import("@playwright/test").Page, password = "goodjob123", email = "admin@goodjob.com") {
  await page.goto("/");
  await page.locator("#loginEmail").fill(email);
  await page.locator("#loginPassword").fill(password);
  await page.locator("#loginButton").click();
  await expect(page.locator("body")).toHaveClass(/is-authenticated/u);
}

test("password form submits, reports progress, and accepts the new password", async ({ page }) => {
  await login(page);
  await page.locator("#profileEntryButton").click();
  await expect(page.locator("#profile")).toHaveClass(/active/u);
  await expect(page.locator("#profilePasswordStatus")).toContainText("按回车或点击按钮提交");

  const nextPassword = "Tuohang-test-2026";
  await page.locator("#profileCurrentPassword").fill("goodjob123");
  await page.locator("#profileNewPassword").fill(nextPassword);
  await page.locator("#profileConfirmPassword").fill(nextPassword);
  await page.locator("#profileChangePasswordButton").click();
  await expect(page.locator("body")).not.toHaveClass(/is-authenticated/u);
  await expect(page.locator("#loginEmail")).toBeVisible();

  await page.locator("#loginEmail").fill("admin@goodjob.com");
  await page.locator("#loginPassword").fill(nextPassword);
  await page.locator("#loginButton").click();
  await expect(page.locator("body")).toHaveClass(/is-authenticated/u);

  // Restore the shared E2E fixture so later specs remain order-independent.
  await page.locator("#profileEntryButton").click();
  await page.locator("#profileCurrentPassword").fill(nextPassword);
  await page.locator("#profileNewPassword").fill("goodjob123");
  await page.locator("#profileConfirmPassword").fill("goodjob123");
  await page.locator("#profileChangePasswordButton").click();
  await expect(page.locator("#loginEmail")).toBeVisible();
});

test("both OCR batch entry buttons open the folder picker", async ({ page }) => {
  await login(page, "goodjob123", "alex@goodjob.com");
  await page.locator('.nav-section:has(button[data-view="tools"]) > summary').click();
  await page.locator('.nav button[data-view="tools"]').click();
  await page.locator('#toolCards [data-tool-view="business-card"]').click();
  await expect(page.locator("#business-card")).toHaveClass(/active/u);

  for (const selector of ["#ocrBatchFolderTopButton", "#ocrBatchFolderButton"]) {
    const chooserPromise = page.waitForEvent("filechooser");
    await page.locator(selector).click();
    const chooser = await chooserPromise;
    expect(chooser.isMultiple()).toBe(true);
  }

  await expect(page.locator("#ocrBatchRetryButton")).toBeDisabled();
  await expect(page.locator("#ocrBatchSyncButton")).toBeDisabled();
  await expect(page.locator("#ocrBatchClearButton")).toBeDisabled();
});

test("customer bulk export is enabled by selection and downloads a workbook", async ({ page }) => {
  await login(page, "goodjob123", "alex@goodjob.com");
  await page.locator('.nav button[data-view="customers"]').first().click();
  await expect(page.locator("#customers")).toHaveClass(/active/u);

  const exportButton = page.locator("[data-bulk-export-customers]");
  await expect(exportButton).toBeDisabled();
  await page.locator("[data-select-customer]").first().check();
  await expect(exportButton).toBeEnabled();

  const downloadPromise = page.waitForEvent("download");
  await exportButton.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^拓航客户清单-\d+\.xlsx$/u);
});

test("lead finder switches between natural language and structured search without getting stuck", async ({ page }) => {
  await login(page, "goodjob123", "alex@goodjob.com");
  await page.locator('.nav button[data-view="lead-finder"]').click();
  await expect(page.locator("#lead-finder")).toHaveClass(/active/u);

  await expect(page.locator("#leadFinderGoalInput")).toBeVisible();
  await expect(page.locator("#leadProductKeywords")).toBeHidden();
  await page.locator("#leadFinderStartButton").click();
  await expect(page.locator(".toast").last()).toContainText(/(本机 Codex|Runner|数据源|AI 配置)/u);
  await expect(page.locator("#leadFinderStartButton")).toBeEnabled();

  await page.locator('[data-lead-brief-mode="form"]').click();
  await expect(page.locator("#leadFinderGoalInput")).toBeHidden();
  await expect(page.locator("#leadProductKeywords")).toBeVisible();
  await page.locator(".lead-advanced-settings > summary").click();
  await expect(page.locator("#leadFinderUrlInput")).toBeVisible();
});
