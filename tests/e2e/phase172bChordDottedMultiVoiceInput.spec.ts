import { expect, test, type Locator, type Page } from "@playwright/test";

async function clickSemanticTarget(page: Page, target: Locator) {
  await expect(target).toBeAttached({ timeout: 20_000 });
  const bounds = await target.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.click(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2
  );
}

test("production Full Score isolates Voice 1 and Voice 2 input", async ({
  page,
}) => {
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
  await page.goto("/");
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  await page.getByRole("button", { name: "Orchestration" }).click();

  const renderer = page.locator('[data-renderer-ready="true"]');
  await expect(renderer).toBeVisible({ timeout: 30_000 });
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
  const surface = renderer.locator('[data-renderer="orchestral-score-renderer"]');
  const status = renderer.locator('[data-full-score-selection-status="true"]');
  const revisionBefore = Number(await surface.getAttribute("data-edit-revision"));
  const historyBefore = Number(
    await surface.getAttribute("data-musical-history-length")
  );
  await expect(surface).toHaveAttribute("data-canonical-note-count", "0");

  const initialRest = renderer.locator(
    '[data-full-score-hit-target="true"][data-entity-type="rest"]'
  ).first();
  await clickSemanticTarget(page, initialRest);
  await surface.press("n");
  await surface.press("d");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "1");
  await expect(surface).toHaveAttribute(
    "data-edit-revision",
    String(revisionBefore + 1)
  );
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    String(historyBefore + 1)
  );
  await expect(status).toHaveAttribute("data-selection-kind", "note");
  await expect(status).toHaveAttribute("data-canonical-event-kind", "note");
  const voice1 = await status.getAttribute("data-voice-id");
  const voice1NoteId = await status.getAttribute("data-note-id");
  expect(voice1).toBeTruthy();
  expect(voice1NoteId).toBeTruthy();

  await surface.press("Control+Alt+2");
  await expect(surface).toHaveAttribute(
    "data-edit-revision",
    String(revisionBefore + 2)
  );
  const reassigned = renderer.locator(
    `[data-full-score-hit-target="true"][data-note-id="${voice1NoteId}"]`
  );
  await expect
    .poll(() => reassigned.getAttribute("data-voice-id"))
    .not.toBe(voice1);
  const voice2 = await reassigned.getAttribute("data-voice-id");
  expect(voice2).toBeTruthy();

  await clickSemanticTarget(page, reassigned);
  await expect(status).toHaveAttribute("data-voice-id", voice2!);
  await surface.press("n");
  await expect(status).toHaveAttribute("data-input-session-voice-id", voice2!);
  const revisionBeforeCaret = await surface.getAttribute("data-edit-revision");
  const historyBeforeCaret = await surface.getAttribute(
    "data-musical-history-length"
  );
  await surface.press("ArrowRight");
  await expect(surface).toHaveAttribute("data-edit-revision", revisionBeforeCaret!);
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    historyBeforeCaret!
  );
  await surface.press("e");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "2");
  await expect(status).toHaveAttribute("data-selection-kind", "note");
  await expect(status).toHaveAttribute("data-voice-id", voice2!);
  await expect(surface).toHaveAttribute(
    "data-edit-revision",
    String(revisionBefore + 3)
  );
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    String(historyBefore + 3)
  );

  await surface.press("Control+Alt+1");
  await expect(status).toHaveAttribute("data-voice-id", voice1!);
  await expect(surface).toHaveAttribute(
    "data-edit-revision",
    String(revisionBefore + 4)
  );
  await surface.press("n");
  await surface.press("r");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "3");
  await expect(status).toHaveAttribute("data-selection-kind", "rest");
  await expect(status).toHaveAttribute("data-voice-id", voice1!);
  await expect(surface).toHaveAttribute(
    "data-edit-revision",
    String(revisionBefore + 5)
  );
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    String(historyBefore + 5)
  );
  await expect(reassigned).toHaveAttribute("data-voice-id", voice2!);
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
});
