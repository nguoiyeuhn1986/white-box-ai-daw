import { expect, test } from "@playwright/test";

test("production Full Score inserts one note and one rest transactionally", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "white-box-score-editor-view",
      JSON.stringify({
        layoutMode: "full",
        scrollMode: "page",
        pitchMode: "written",
      })
    );
  });
  await page.goto("/");
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Orchestration" }).click();

  const renderer = page.locator('[data-renderer-ready="true"]');
  await expect(renderer).toBeVisible({ timeout: 30_000 });
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
  const surface = renderer.locator('[data-renderer="orchestral-score-renderer"]');
  await expect(surface).toHaveAttribute("data-canonical-note-count", "0");
  const revisionBefore = Number(await surface.getAttribute("data-edit-revision"));
  const historyBefore = Number(
    await surface.getAttribute("data-musical-history-length")
  );

  const target = renderer.locator(
    '[data-full-score-hit-target="true"][data-entity-type="rest"]'
  ).first();
  await expect(target).toBeAttached({ timeout: 20_000 });
  const targetBounds = await target.boundingBox();
  expect(targetBounds).not.toBeNull();
  const expectedStaff = await target.getAttribute("data-staff-id");
  const expectedInstrument = await target.getAttribute("data-instrument-id");
  await page.mouse.click(
    targetBounds!.x + targetBounds!.width / 2,
    targetBounds!.y + targetBounds!.height / 2
  );

  const status = renderer.locator('[data-full-score-selection-status="true"]');
  await expect(status).toHaveAttribute("data-staff-id", expectedStaff!);
  await expect(status).toHaveAttribute("data-instrument-id", expectedInstrument!);
  await surface.press("n");
  await expect(status).toHaveAttribute("data-full-score-input-status", "true");

  await surface.press("d");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "1");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore + 1));
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    String(historyBefore + 1)
  );
  await expect(status).toHaveAttribute("data-selection-kind", "note");
  await expect(status).toHaveAttribute("data-canonical-event-kind", "note");
  await expect(status).toHaveAttribute("data-canonical-pitch", /D\d/);
  await expect(status).toHaveAttribute("data-staff-id", expectedStaff!);
  await expect(status).toHaveAttribute("data-instrument-id", expectedInstrument!);

  await surface.press("r");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "2");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore + 2));
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    String(historyBefore + 2)
  );
  await expect(status).toHaveAttribute("data-selection-kind", "rest");
  await expect(status).toHaveAttribute("data-canonical-event-kind", "rest");
  await expect(status).toHaveAttribute("data-staff-id", expectedStaff!);
  await expect(status).toHaveAttribute("data-instrument-id", expectedInstrument!);
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
});
