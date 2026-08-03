import { expect, test, type Locator, type Page } from "@playwright/test";

async function clickSemanticTarget(page: Page, target: Locator) {
  await expect(target).toBeAttached({ timeout: 20_000 });
  await target.scrollIntoViewIfNeeded();
  const bounds = await target.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.click(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2
  );
}

test("production Full Score duplicates a measure across staves atomically", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.removeItem("white-box-composer-focus");
    localStorage.setItem(
      "white-box-score-editor-view",
      JSON.stringify({ layoutMode: "full", scrollMode: "page", pitchMode: "concert" })
    );
    localStorage.setItem(
      "white-box-score",
      JSON.stringify({
        tracks: {
          strings: [
            { id: "phase174a-violin", pitch: "D4", duration: 1, velocity: 80, time: 0, instrument: "violin1", track: "strings", writtenDuration: "q" },
            { id: "phase174a-cello", pitch: "F3", duration: 1, velocity: 80, time: 0, instrument: "cello", track: "strings", writtenDuration: "q" },
          ],
          woodwinds: [], brass: [], percussion: [],
        },
        globalSettings: { tempo: 120, key: "C", density: 80, year: 2026, style: "symphonic" },
        measureChords: {},
        timeSignature: "4/4",
      })
    );
  });
  await page.goto("/");
  await expect(page.locator('[data-application-hydrated="true"]')).toBeVisible();
  const orchestration = page.getByRole("button", { name: "Orchestration" });
  if (await orchestration.isVisible()) await orchestration.click();
  if (!(await page.getByTitle("Exit Focus Score Mode (F)").isVisible())) {
    await page.keyboard.press("F11");
  }

  const renderer = page.locator('[data-renderer-ready="true"]');
  await expect(renderer).toBeVisible({ timeout: 30_000 });
  const surface = renderer.locator('[data-renderer="orchestral-score-renderer"]');
  const status = renderer.locator('[data-full-score-selection-status="true"]');
  await page.getByTitle("View options").click();
  await page.getByRole("button", { name: "Quick load" }).click();
  await expect(surface).toHaveAttribute("data-canonical-note-count", "2");

  const source = renderer.locator(
    '[data-full-score-hit-target="true"][data-note-id="phase174a-violin"]'
  ).first();
  await clickSemanticTarget(page, source);
  const sourceMeasureId = await source.getAttribute("data-measure-id");
  expect(sourceMeasureId).toBeTruthy();
  const measureCountBefore = Number(
    await surface.getAttribute("data-canonical-measure-count")
  );
  const revisionBefore = Number(await surface.getAttribute("data-edit-revision"));
  const historyBefore = Number(
    await surface.getAttribute("data-musical-history-length")
  );

  await page.getByTitle("View options").click();
  const duplicate = page.getByLabel("Score editor").locator(
    '[data-command-name="structural-duplicateMeasure"]'
  );
  await expect(duplicate).toBeEnabled();
  await duplicate.click();

  await expect(surface).toHaveAttribute(
    "data-canonical-measure-count",
    String(measureCountBefore + 1)
  );
  await expect(surface).toHaveAttribute("data-canonical-note-count", "4");
  await expect(surface).toHaveAttribute(
    "data-edit-revision",
    String(revisionBefore + 1)
  );
  await expect(surface).toHaveAttribute(
    "data-musical-history-length",
    String(historyBefore + 1)
  );
  await expect(status).toHaveAttribute("data-full-score-caret-status", "true");
  await expect(status).toHaveAttribute("data-selection-mode", "none");
  const caretMeasureId = await status.getAttribute("data-measure-id");
  expect(caretMeasureId).toBeTruthy();
  await expect(
    renderer.locator(
      `[data-full-score-hit-target="true"][data-measure-id="${caretMeasureId}"]`
    ).first()
  ).toBeAttached();
  await expect(
    renderer.locator('[data-full-score-hit-target="true"][data-note-id="phase174a-violin"]')
  ).toHaveCount(1);
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
});
