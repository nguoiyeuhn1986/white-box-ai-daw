/**
 * Phase 2Z.1B — Large-orchestra browser QA fixture gate.
 */
import { describe, expect, it } from "vitest";
import { getOrchestralFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveDevOrchestralFixtureId } from "@/lib/engraving/devOrchestralRendererOverride";

describe("Phase 2Z.1B large-orchestra browser QA fixture", () => {
  it("exposes ≥35 visible Full Score staves with Piano/Harp paired topology", () => {
    const fixture = getOrchestralFixture("large-orchestra");
    const visible = resolveVisibleStaves(fixture.orchestralDocument, fixture.tracks, {
      mode: "fullScore",
    });

    expect(visible.length).toBeGreaterThanOrEqual(35);

    const piano = visible.filter((s) => s.displayName === "Piano");
    expect(piano).toHaveLength(2);
    expect(piano.map((s) => s.role).sort()).toEqual(["lower", "upper"]);

    const harp = visible.filter((s) => s.displayName === "Harp");
    expect(harp).toHaveLength(2);
    expect(harp.map((s) => s.role).sort()).toEqual(["lower", "upper"]);

    const labels = visible.map((s) => s.displayName);
    for (const required of [
      "Violin I",
      "Violin II",
      "Viola",
      "Cello",
      "Contrabass",
      "Piano",
      "Harp",
      "Timpani",
      "Percussion",
    ]) {
      expect(labels).toContain(required);
    }

    expect(fixture.expected.measureCountMin).toBeGreaterThanOrEqual(24);
  });

  it("builds an orchestral render model and is selectable via URL override", () => {
    const fixture = getOrchestralFixture("large-orchestra");
    const built = buildOrchestralRenderModel(
      fixture,
      { useOrchestralScoreRenderer: true },
      { mode: "fullScore", pitchDisplay: "concert" }
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.model.staves.length).toBeGreaterThanOrEqual(35);

    expect(
      resolveDevOrchestralFixtureId({
        nodeEnv: "development",
        search: "?orchestralRenderer=1&orchestralFixture=large-orchestra",
      })
    ).toBe("large-orchestra");
  });
});
