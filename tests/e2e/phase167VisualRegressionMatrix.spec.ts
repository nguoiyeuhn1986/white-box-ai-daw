import { test, expect } from "@playwright/test";

const matrix = [
  { name: "empty", fixture: "grand-staff", view: "continuous", pitch: "concert", zoom: "100" },
  { name: "notes", fixture: "string-orchestra", view: "continuous", pitch: "concert", zoom: "100" },
  { name: "piano-page-written-50", fixture: "grand-staff", view: "page", pitch: "written", zoom: "50" },
  { name: "classical-200", fixture: "classical-orchestra", view: "continuous", pitch: "concert", zoom: "200" },
  { name: "large-fit-width", fixture: "large-orchestra", view: "continuous", pitch: "written", zoom: "fit" },
] as const;

for (const scenario of matrix) {
  test(`visual matrix: ${scenario.name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/?orchestralRenderer=1&orchestralFixture=${scenario.fixture}`);
    await expect(page.locator('[data-application-ready="true"]')).toBeVisible();
    await page.getByRole("button", { name: "Orchestration" }).click();
    await expect(page.locator('[data-renderer-ready="true"]')).toBeVisible();
    const renderer = page.locator('[data-renderer-ready="true"]');
    const view = renderer.locator('[data-orchestral-viewport="true"]');
    const pitchButton = page.getByRole("button", { name: scenario.pitch === "written" ? "Written" : "Concert" }).first();
    if (await pitchButton.count()) await pitchButton.click();
    const viewButton = page.getByRole("button", { name: scenario.view === "page" ? "Page" : "Continuous" }).first();
    if (await viewButton.count()) await viewButton.click();
    await expect(view).toHaveAttribute("data-scroll-mode", scenario.view);
    await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
    await expect(renderer.locator('[data-renderer-recovery="true"]')).toHaveCount(0);
    if (scenario.zoom === "fit") {
      await renderer.getByRole("button", { name: "Fit width" }).click();
      await expect(renderer).toHaveAttribute("data-orchestral-zoom-mode", "fitWidth");
    } else {
      await renderer.getByLabel("Zoom percentage").selectOption(scenario.zoom);
      await expect(renderer).toHaveAttribute("data-orchestral-zoom-percent", scenario.zoom);
    }
    const geometry = await view.evaluate((node) => ({ width: node.scrollWidth, height: node.scrollHeight }));
    expect(Number.isFinite(geometry.width)).toBe(true);
    expect(Number.isFinite(geometry.height)).toBe(true);
    expect(geometry.width).toBeGreaterThan(0);
    expect(geometry.height).toBeGreaterThan(0);
    await expect(renderer.locator('[style*="min-height: 50000px"]')).toHaveCount(0);
    await expect(renderer.locator('[style*="min-width: 50000px"]')).toHaveCount(0);
    if (scenario.fixture === "large-orchestra") {
      const staffCount = Number(await renderer.getAttribute("data-staff-count"));
      expect(staffCount).toBeGreaterThanOrEqual(50);
      expect(staffCount).toBeLessThanOrEqual(100);
      await expect(view).toHaveAttribute("data-can-scroll-y", "true");
    }
    await expect(renderer).toHaveScreenshot(`${scenario.name}.png`, {
      animations: "disabled",
      caret: "hide",
      scale: "css",
    });
  });
}
