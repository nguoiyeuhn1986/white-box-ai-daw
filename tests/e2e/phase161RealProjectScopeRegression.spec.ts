import { test, expect } from "@playwright/test";

test("real-project-like Full Score scope survives stale part and reload", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "white-box-score-editor-view",
      JSON.stringify({ layoutMode: "full", scrollMode: "continuous", pitchMode: "concert" })
    );
  });
  await page.goto("/?orchestralRenderer=1&orchestralFixture=large-orchestra");
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Orchestration" }).click();
  const renderer = page.locator('[data-renderer-ready="true"]');
  await expect(renderer).toBeVisible({ timeout: 30_000 });
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
  await expect(renderer.locator('[data-renderer-recovery="true"]')).toHaveCount(0);
  await expect(page.getByText("Full Score", { exact: true }).last()).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Orchestration" }).click();
  await expect(page.locator('[data-renderer-ready="true"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-renderer-recovery="true"]')).toHaveCount(0);
  await expect(page.locator('[data-system-svg-host] svg').first()).toBeVisible();
});
