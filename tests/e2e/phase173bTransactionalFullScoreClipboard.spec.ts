import { expect, test, type Locator, type Page } from "@playwright/test";

async function clickSemanticTarget(
  page: Page,
  target: Locator,
  modifiers: Array<"Shift"> = []
) {
  await expect(target).toBeAttached({ timeout: 20_000 });
  await target.scrollIntoViewIfNeeded();
  const bounds = await target.boundingBox();
  expect(bounds).not.toBeNull();
  if (modifiers.includes("Shift")) await page.keyboard.down("Shift");
  await page.mouse.click(
    bounds!.x + bounds!.width / 2,
    bounds!.y + bounds!.height / 2
  );
  if (modifiers.includes("Shift")) await page.keyboard.up("Shift");
}

test("production Full Score copies two staves, pastes, then cuts transactionally", async ({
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
            { id: "phase173b-violin", pitch: "D4", duration: 1, velocity: 80, time: 0, instrument: "violin1", track: "strings", writtenDuration: "q" },
            { id: "phase173b-cello", pitch: "F#3", duration: 1, velocity: 80, time: 0, instrument: "cello", track: "strings", writtenDuration: "q" },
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

  const note = (id: string) => renderer.locator(
    `[data-full-score-hit-target="true"][data-note-id="${id}"]`
  ).first();
  const violin = note("phase173b-violin");
  const cello = note("phase173b-cello");
  const violinStaff = await violin.getAttribute("data-staff-id");
  const sourceMeasure = await violin.getAttribute("data-measure-id");
  expect(violinStaff).toBeTruthy();
  expect(sourceMeasure).toBeTruthy();

  await clickSemanticTarget(page, violin);
  await clickSemanticTarget(page, cello, ["Shift"]);
  await expect(status).toHaveAttribute("data-selection-mode", "range");
  const revisionBefore = Number(await surface.getAttribute("data-edit-revision"));
  const historyBefore = Number(await surface.getAttribute("data-musical-history-length"));
  await surface.press("Control+c");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore));
  await expect(surface).toHaveAttribute("data-musical-history-length", String(historyBefore));

  const rests = renderer.locator(
    `[data-full-score-hit-target="true"][data-entity-type="rest"][data-staff-id="${violinStaff}"]`
  );
  let destinationRest: Locator | null = null;
  for (let index = 0; index < await rests.count(); index += 1) {
    const candidate = rests.nth(index);
    if ((await candidate.getAttribute("data-measure-id")) !== sourceMeasure) {
      destinationRest = candidate;
      break;
    }
  }
  expect(destinationRest).not.toBeNull();
  await clickSemanticTarget(page, destinationRest!);
  await surface.press("Control+v");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "4");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore + 1));
  await expect(surface).toHaveAttribute("data-musical-history-length", String(historyBefore + 1));
  await expect(status).toHaveAttribute("data-selection-mode", "range");
  const pastedIds = (await status.getAttribute("data-selected-note-ids"))!.split(",");
  expect(pastedIds).toHaveLength(2);
  expect(pastedIds).not.toContain("phase173b-violin");
  expect(pastedIds).not.toContain("phase173b-cello");
  const pastedStaffIds = await Promise.all(
    pastedIds.map((id) => note(id).getAttribute("data-staff-id"))
  );
  expect(new Set(pastedStaffIds).size).toBe(2);

  await surface.press("Control+x");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "2");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore + 2));
  await expect(surface).toHaveAttribute("data-musical-history-length", String(historyBefore + 2));
  await expect(violin).toBeAttached();
  await expect(cello).toBeAttached();
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
});
