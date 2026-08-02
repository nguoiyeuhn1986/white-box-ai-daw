import { test, expect } from "@playwright/test";

const matrix = [
  { name: "empty", fixture: "empty-grand-staff", staffCount: 9, view: "continuous", pitch: "concert", zoom: "100" },
  { name: "notes", fixture: "string-orchestra", view: "continuous", pitch: "concert", zoom: "100" },
  { name: "piano-page-written-50", fixture: "grand-staff", view: "page", pitch: "written", zoom: "50" },
  { name: "classical-200", fixture: "classical-orchestra", view: "continuous", pitch: "concert", zoom: "200" },
  { name: "large-fit-width", fixture: "large-orchestra", view: "continuous", pitch: "written", zoom: "fit" },
] as const;
const snapshotSuffix = process.env.PLAYWRIGHT_SERVER === "production" ? "-production" : "-development";

for (const scenario of matrix) {
  test(`visual matrix: ${scenario.name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.addInitScript((view) => {
      localStorage.setItem("white-box-score-editor-view", JSON.stringify({
        layoutMode: "full",
        scrollMode: view.scrollMode,
        pitchMode: view.pitchMode,
      }));
    }, { scrollMode: scenario.view, pitchMode: scenario.pitch });
    await page.goto(`/?orchestralRenderer=1&orchestralFixture=${scenario.fixture}`);
    await expect(page.locator('[data-application-ready="true"]')).toBeVisible();
    await page.getByRole("button", { name: "Orchestration" }).click();
    await expect(page.locator('[data-renderer-ready="true"]')).toBeVisible({
      timeout: scenario.fixture === "large-orchestra" ? 30_000 : 10_000,
    });
    const renderer = page.locator('[data-renderer-ready="true"]');
    const scoreSurface = renderer.locator('[data-renderer="orchestral-score-renderer"]');
    const view = renderer.locator('[data-orchestral-viewport="true"]');
    await expect(view).toHaveAttribute("data-scroll-mode", scenario.view);
    await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
    await expect(renderer.locator('[data-renderer-recovery="true"]')).toHaveCount(0);
    await expect(renderer.locator('[data-notation-rests="true"]')).not.toHaveCount(0);
    await expect(renderer.locator('[data-renderer-capability-label="Select"]')).toHaveText("Capability: Select");
    await expect(renderer.getByText(/read-only/i)).toHaveCount(0);
    if (scenario.name === "empty") {
      await expect(renderer).toHaveAttribute("data-staff-count", String(scenario.staffCount));
      await expect(scoreSurface).toHaveAttribute("data-canonical-note-count", "0");
      await expect(scoreSurface).toHaveAttribute("data-rendered-note-count", "0");
      await expect(scoreSurface).toHaveAttribute("data-rendered-rest-staff-count", String(scenario.staffCount));
    }
    if (scenario.zoom === "fit") {
      await renderer.getByRole("button", { name: "Fit width" }).click();
      await expect(renderer.locator('[data-orchestral-zoom-mode="fitWidth"]')).toHaveCount(1);
    } else {
      await renderer.getByLabel("Zoom percentage").selectOption(scenario.zoom);
      await expect(renderer.locator(`[data-orchestral-zoom-percent="${scenario.zoom}"]`)).toHaveCount(1);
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
    await expect(renderer).toHaveScreenshot(`${scenario.name}${snapshotSuffix}.png`, {
      animations: "disabled",
      caret: "hide",
      scale: "css",
    });
  });
}
