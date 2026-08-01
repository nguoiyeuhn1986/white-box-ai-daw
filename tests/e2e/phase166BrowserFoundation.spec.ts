import { test, expect } from "@playwright/test";

test.describe("Phase 16.6 browser foundation", () => {
  test("renders a production Full Score with stable notation markers", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('[data-application-ready="true"]')).toBeVisible();
    await page.getByRole("button", { name: "Orchestration" }).click();

    const fullScore = page.getByRole("button", { name: "Full Score" }).first();
    if (await fullScore.count()) await fullScore.click();

    const renderer = page.locator('[data-renderer-ready="true"]');
    await expect(renderer).toBeVisible();
    await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
    const system = renderer.locator('[data-system-svg-host]').first();
    await expect(system).toHaveAttribute("data-notation-clefs", "true");
    await expect(system).toHaveAttribute("data-notation-staff-lines", "true");
    await expect(system).toHaveAttribute("data-notation-barlines", "true");
    await expect(system).toHaveAttribute("data-notation-rests", "true");
    await expect(page.locator('[data-renderer-recovery="true"]')).toHaveCount(0);
    await expect(page.locator('[style*="min-height: 50000px"]')).toHaveCount(0);
    await expect(page.locator('[style*="min-width: 50000px"]')).toHaveCount(0);
  });
});
