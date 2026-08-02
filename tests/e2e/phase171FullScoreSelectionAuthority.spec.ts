import { expect, test, type Locator, type Page } from "@playwright/test";

async function clickSemanticTarget(page: Page, target: Locator) {
  await expect(target).toBeAttached();
  const bounds = await target.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.click(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2
  );
}

test("production Full Score owns note/rest selection identity", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "white-box-score-editor-view",
      JSON.stringify({
        layoutMode: "full",
        scrollMode: "page",
        pitchMode: "concert",
      })
    );
  });
  await page.goto("/?orchestralRenderer=1&orchestralFixture=string-orchestra");
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Orchestration" }).click();

  const renderer = page.locator('[data-renderer-ready="true"]');
  await expect(renderer).toBeVisible({ timeout: 30_000 });
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
  const surface = renderer.locator('[data-renderer="orchestral-score-renderer"]');
  const canonicalNoteCount = await surface.getAttribute("data-canonical-note-count");
  const overlay = renderer.locator('[data-full-score-selection-overlay="true"]');
  await expect(overlay).toBeAttached();
  await expect(overlay).not.toHaveAttribute("data-semantic-hit-target-count", "0", {
    timeout: 20_000,
  });

  const note = renderer.locator(
    '[data-full-score-hit-target="true"][data-entity-type="note"]'
  ).first();
  await expect(note).toBeAttached({ timeout: 20_000 });
  const expectedNote = await note.evaluate((node) => ({
    eventId: node.getAttribute("data-event-id"),
    noteId: node.getAttribute("data-note-id"),
    staffId: node.getAttribute("data-staff-id"),
    instrumentId: node.getAttribute("data-instrument-id"),
    voiceId: node.getAttribute("data-voice-id"),
    measureId: node.getAttribute("data-measure-id"),
    position: node.getAttribute("data-position"),
  }));
  await clickSemanticTarget(page, note);

  const status = renderer.locator('[data-full-score-selection-status="true"]');
  await expect(status).toHaveAttribute("data-selection-kind", "note");
  for (const [name, value] of Object.entries(expectedNote)) {
    if (value !== null) await expect(status).toHaveAttribute(`data-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, value);
  }
  expect(await status.getAttribute("data-instrument-id")).toBe(expectedNote.instrumentId);

  await surface.press("ArrowRight");
  await surface.press("Enter");
  await expect(status).toHaveAttribute("data-event-id", /.+/);

  await expect(surface).toHaveAttribute("data-canonical-note-count", canonicalNoteCount!);

  await page.goto("/?orchestralRenderer=1&orchestralFixture=empty-grand-staff");
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Orchestration" }).click();
  const emptyRenderer = page.locator('[data-renderer-ready="true"]');
  await expect(emptyRenderer).toBeVisible({ timeout: 30_000 });
  const rest = emptyRenderer.locator(
    '[data-full-score-hit-target="true"][data-entity-type="rest"]'
  ).first();
  await clickSemanticTarget(page, rest);
  const restStatus = emptyRenderer.locator('[data-full-score-selection-status="true"]');
  await expect(restStatus).toHaveAttribute("data-selection-kind", "rest");
  await expect(restStatus).toHaveAttribute(
    "data-instrument-id",
    (await rest.getAttribute("data-instrument-id"))!
  );
  await expect(
    emptyRenderer.locator('[data-renderer="orchestral-score-renderer"]')
  ).toHaveAttribute("data-canonical-note-count", "0");
});
