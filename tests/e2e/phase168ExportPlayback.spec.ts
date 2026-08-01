import { test, expect } from "@playwright/test";

async function openExportCenter(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("dialog", { name: "Export Center" })).toBeVisible();
}

for (const format of ["musicxml", "midi", "pdf"] as const) {
  test(`real ${format} export downloads a valid artifact`, async ({ page }) => {
    if (format === "pdf") test.setTimeout(120_000);
    await page.goto("/");
    await expect(page.locator('[data-application-ready="true"]')).toBeVisible();
    await openExportCenter(page);
    const dialog = page.getByRole("dialog", { name: "Export Center" });
    await dialog.locator(`[data-export-format="${format}"]`).click();
    const downloadPromise = page.waitForEvent("download");
    await dialog.locator('[data-export-start="true"]').click();
    const acknowledge = dialog.getByRole("button", { name: "Acknowledge warnings" });
    if (await acknowledge.isVisible().catch(() => false)) {
      await acknowledge.click();
      await dialog.locator('[data-export-start="true"]').click();
    }
    const download = await downloadPromise;
    const path = await download.path();
    expect(path).toBeTruthy();
    const bytes = await (await import("node:fs/promises")).readFile(path!);
    expect(bytes.byteLength).toBeGreaterThan(32);
    if (format === "musicxml") {
      const xml = bytes.toString("utf8");
      expect(xml).toContain("<score-partwise");
      expect(xml).toContain("<part-list>");
    } else if (format === "midi") {
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("MThd");
      expect(bytes.includes(Buffer.from("MTrk"))).toBe(true);
    } else {
      expect(bytes.subarray(0, 4).toString("ascii")).toBe("%PDF");
      expect(bytes.toString("latin1")).toContain("/Type /Page");
    }
    await expect(dialog.locator("header p")).toContainText("Revision");
    await download.delete();
  });
}

test("real playback controls preserve UI state without export/document coupling", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator('[data-application-ready="true"]')).toBeVisible();
  const play = page.locator('[data-playback-action="play"]');
  if (await play.isEnabled()) {
    await play.click();
    await expect(page.locator('[data-playback-action="pause"]')).toBeVisible();
    await page.locator('[data-playback-action="pause"]').click();
  }
  await page.locator('[data-playback-action="stop"]').click();
  const loop = page.locator('[data-playback-loop="true"]').first();
  if (await loop.count()) await loop.click();
  await expect(page.getByRole("status", { name: "Workstation status" })).toBeVisible();
});
