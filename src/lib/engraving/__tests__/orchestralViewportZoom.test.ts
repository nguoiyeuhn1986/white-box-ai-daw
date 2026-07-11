import { describe, expect, it } from "vitest";
import {
  ORCHESTRAL_ZOOM_PRESETS,
  clampOrchestralZoom,
  computeFitWidthScale,
  computeScaledContentBox,
  computeScrollCapability,
  formatZoomPercent,
  nearestZoomPreset,
  resetZoom,
  resolveZoomScale,
  zoomIn,
  zoomOut,
} from "@/lib/engraving/orchestralZoom";
import { buildClassicalOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import { buildEngravedSystemPlans } from "@/lib/engraving/engravedSystemPlan";
import { buildContinuousViewLayout } from "@/lib/engraving/continuousViewLayout";
import { collectAllRenderNotes, resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { parseTimeSignature } from "@/lib/notationUtils";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

describe("Phase 2D.1 orchestral zoom and viewport scrolling", () => {
  it("1-5. zoom presets, clamp, step, reset", () => {
    expect(ORCHESTRAL_ZOOM_PRESETS).toContain(1);
    expect(clampOrchestralZoom(0.2)).toBe(0.5);
    expect(clampOrchestralZoom(3)).toBe(2);
    expect(zoomIn(1)).toBeCloseTo(1.1);
    expect(zoomOut(1)).toBeCloseTo(0.9);
    expect(resetZoom()).toBe(1);
    expect(nearestZoomPreset(1.12)).toBe(1.1);
  });

  it("6-8. Fit Width and displayed scale", () => {
    const fit = computeFitWidthScale({
      viewportWidth: 900,
      unscaledContentWidth: 1100,
      horizontalPadding: 32,
    });
    expect(fit).toBeGreaterThanOrEqual(0.5);
    expect(fit).toBeLessThanOrEqual(2);
    expect(resolveZoomScale({ kind: "fitWidth" }, {
      viewportWidth: 900,
      unscaledContentWidth: 1100,
      horizontalPadding: 32,
    })).toBe(fit);
    expect(formatZoomPercent(fit)).toMatch(/%$/);
  });

  it("9. zoom helpers do not mutate score data", () => {
    const fixture = buildClassicalOrchestraFixture();
    const before = JSON.stringify(fixture.orchestralDocument);
    clampOrchestralZoom(1.5);
    computeFitWidthScale({ viewportWidth: 800, unscaledContentWidth: 1100 });
    expect(JSON.stringify(fixture.orchestralDocument)).toBe(before);
  });

  it("10-13. continuous content taller than viewport → canScrollY; scaled box", () => {
    const fixture = buildClassicalOrchestraFixture();
    const built = buildOrchestralRenderModel(fixture, ENABLED, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const notesByStaff = resolveNotesForRender(
      {
        orchestralDocument: fixture.orchestralDocument,
        tracks: fixture.tracks,
      },
      built.model.staves
    );
    const { measureBeats } = parseTimeSignature(
      resolveOrchestralTimeSignature(built.model)
    );
    const systems = buildEngravedSystemPlans({
      measureCount: fixture.orchestralDocument.timeline.measures.length,
      measures: fixture.orchestralDocument.timeline.measures,
      allNotes: collectAllRenderNotes(notesByStaff),
      measureBeats,
      renderStaves: built.model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const layout = buildContinuousViewLayout({ systemPlans: systems, viewportWidth: 1100 });
    expect(layout.contentHeight).toBeGreaterThan(800);

    const box100 = computeScaledContentBox({
      unscaledWidth: layout.width,
      unscaledHeight: layout.contentHeight,
      scale: 1,
    });
    const box50 = computeScaledContentBox({
      unscaledWidth: layout.width,
      unscaledHeight: layout.contentHeight,
      scale: 0.5,
    });
    const box200 = computeScaledContentBox({
      unscaledWidth: layout.width,
      unscaledHeight: layout.contentHeight,
      scale: 2,
    });
    expect(box50.scaledHeight).toBeCloseTo(box100.scaledHeight * 0.5, 0);
    expect(box200.scaledHeight).toBeCloseTo(box100.scaledHeight * 2, 0);

    const scroll = computeScrollCapability({
      viewportWidth: 900,
      viewportHeight: 600,
      scrollWidth: box100.scaledWidth,
      scrollHeight: box100.scaledHeight,
    });
    expect(scroll.canScrollY).toBe(true);

    const wide = computeScrollCapability({
      viewportWidth: 800,
      viewportHeight: 2000,
      scrollWidth: box200.scaledWidth,
      scrollHeight: 400,
    });
    expect(wide.canScrollX).toBe(true);
  });

  it("14-16. orchestral viewport owns scrolling; flex ancestors constrain height", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain('data-orchestral-viewport="true"');
    expect(source).toContain('data-orchestral-scaled-content="true"');
    expect(source).toContain("overflowY: \"auto\"");
    expect(source).toContain("overflowX: \"auto\"");
    expect(source).toContain("overscrollBehavior: \"contain\"");
    expect(source).toContain("min-h-0");
    expect(source).toContain("min-w-0");
    expect(source).toContain("overflow-hidden");
    expect(source.includes("document.body.scroll")).toBe(false);

    const dock = readFileSync(
      join(process.cwd(), "src/components/workstation/DockPanel.tsx"),
      "utf8"
    );
    expect(dock).toContain("flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden");

    const workspace = readFileSync(
      join(process.cwd(), "src/components/Workspace.tsx"),
      "utf8"
    );
    expect(workspace).toContain("overflow-hidden");
    expect(workspace).toContain("h-full");
  });

  it("17-20. navigation uses internal viewport (structural)", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain("findClosestSystemAtScrollOffset");
    expect(source).toContain("findContinuousSystemForMeasure");
    expect(source).toContain("viewportRef.current.scrollTop");
    expect(source).toContain("goToSystem");
  });

  it("21-25. viewport anchor helpers used for zoom/mode (structural)", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain("captureViewportAnchor");
    expect(source).toContain("resolveAnchorInContinuousView");
    expect(source).toContain("resolveAnchorInPageView");
    expect(source).toContain("applyZoomValue");
  });

  it("26-29. pan requires Space or middle button (structural)", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain("spaceHeldRef");
    expect(source).toContain("event.button === 1");
    expect(source).toContain("Hold Space + drag to pan");
    expect(source).toContain('data-orchestral-zoom-controls="true"');
    expect(source).toContain("isInteractiveTarget");
  });

  it("33-34. Fit Width reactive only in fitWidth mode (structural)", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain('zoomModeKind !== "fitWidth"');
    expect(source).toContain("computeFitWidthScale");
    expect(source).toContain('setZoomModeKind(mode)');
  });

  it("31-32. toolbar and orchestral zoom share notationZoom (structural)", () => {
    const toolbar = readFileSync(
      join(process.cwd(), "src/components/notation/NotationToolbar.tsx"),
      "utf8"
    );
    const renderer = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(toolbar).toContain("setNotationZoom");
    expect(toolbar).toContain("data-notation-zoom-percent");
    expect(renderer).toContain("notationZoom");
    expect(renderer).toContain("setNotationZoom");
    expect(renderer).toContain("data-orchestral-zoom-percent");
  });

  it("37-38. flag remains false; read-only preserved", () => {
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(false);
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).toContain("read-only");
    expect(source.includes("addNote")).toBe(false);
  });
});
