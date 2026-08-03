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

test("production Full Score edits a semantic range across two staves atomically", async ({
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
            { id: "phase173a-violin", pitch: "D4", duration: 1, velocity: 80, time: 0, instrument: "violin1", track: "strings" },
            { id: "phase173a-cello", pitch: "F4", duration: 1, velocity: 80, time: 0, instrument: "cello", track: "strings" },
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
  const exitFocus = page.getByTitle("Exit Focus Score Mode (F)");
  if (!(await exitFocus.isVisible())) await page.keyboard.press("F11");

  const renderer = page.locator('[data-renderer-ready="true"]');
  await expect(renderer).toBeVisible({ timeout: 30_000 });
  const surface = renderer.locator('[data-renderer="orchestral-score-renderer"]');
  const status = renderer.locator('[data-full-score-selection-status="true"]');
  await page.getByTitle("View options").click();
  await page.getByRole("button", { name: "Quick load" }).click();
  await expect(surface).toHaveAttribute("data-canonical-note-count", "2");

  const revisionBefore = Number(await surface.getAttribute("data-edit-revision"));
  const historyBefore = Number(await surface.getAttribute("data-musical-history-length"));
  const noteIds = ["phase173a-violin", "phase173a-cello"];

  const noteTarget = (noteId: string) => renderer.locator(
    `[data-full-score-hit-target="true"][data-note-id="${noteId}"]`
  ).first();
  const noteStaffIds = await Promise.all(
    noteIds.map((noteId) => noteTarget(noteId).getAttribute("data-staff-id"))
  );
  expect(new Set(noteStaffIds).size).toBe(2);
  const overlay = renderer.locator('[data-full-score-selection-overlay="true"]');
  await expect.poll(async () => {
    const ids = await overlay.getAttribute("data-range-universe-staff-ids");
    return noteStaffIds.every((staffId) =>
      Boolean(staffId && ids?.split(",").includes(staffId))
    );
  }).toBe(true);
  const selectRange = async () => {
    await clickSemanticTarget(page, noteTarget(noteIds[0]!));
    await expect(status).toHaveAttribute("data-note-id", noteIds[0]!);
    await clickSemanticTarget(page, noteTarget(noteIds[1]!), ["Shift"]);
    await expect(status).toHaveAttribute("data-selection-mode", "range");
    await expect(status).toHaveAttribute(
      "data-selected-note-ids",
      /phase173a-cello.*phase173a-violin|phase173a-violin.*phase173a-cello/
    );
  };
  const assertRangePitches = async (violin: string, cello: string) => {
    await expect(status).toHaveAttribute(
      "data-selected-canonical-pitches",
      `phase173a-cello:${cello},phase173a-violin:${violin}`
    );
  };

  await selectRange();
  await surface.press("Control+ArrowUp");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore + 1));
  await expect(surface).toHaveAttribute("data-musical-history-length", String(historyBefore + 1));
  await assertRangePitches("D#4", "F#4");

  await selectRange();
  await surface.press("Control+Alt+ArrowUp");
  await assertRangePitches("E#4", "G#4");

  await selectRange();
  await surface.press("Control+Shift+ArrowDown");
  await assertRangePitches("E#3", "G#3");

  await selectRange();
  await surface.press("Delete");
  await expect(surface).toHaveAttribute("data-canonical-note-count", "0");
  await expect(surface).toHaveAttribute("data-edit-revision", String(revisionBefore + 4));
  await expect(surface).toHaveAttribute("data-musical-history-length", String(historyBefore + 4));
  await expect(renderer.locator('[data-system-svg-host] svg').first()).toBeVisible();
});
