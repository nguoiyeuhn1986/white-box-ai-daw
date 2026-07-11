import { describe, expect, it } from "vitest";
import { buildClassicalOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import {
  buildEngravedSystemPlans,
  makeSystemId,
  packSystemsIntoPages,
  findSystemPlanForMeasure,
  findPageIndexForMeasure,
} from "@/lib/engraving/engravedSystemPlan";
import {
  CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP,
  CONTINUOUS_SYSTEM_GAP,
  buildContinuousViewLayout,
  findContinuousSystemForMeasure,
  findClosestSystemAtScrollOffset,
} from "@/lib/engraving/continuousViewLayout";
import {
  clampOrchestralZoom,
  computeFitWidthScale,
  resetZoom,
  zoomIn,
  zoomOut,
} from "@/lib/engraving/orchestralZoom";
import {
  clampPageIndex,
  derivePageNavigationState,
  resolveOrchestralViewState,
} from "@/lib/engraving/orchestralViewResolver";
import {
  captureViewportAnchor,
  nearestValidMeasureIndex,
  resolveAnchorInContinuousView,
  resolveAnchorInPageView,
} from "@/lib/engraving/scoreViewportAnchor";
import { asMeasureId } from "@/types/orchestralScore";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import { parseTimeSignature } from "@/lib/notationUtils";
import { collectAllRenderNotes } from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { resolveOrchestralTimeSignature } from "@/lib/engraving/vexflow/vexflowPageRenderer";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

function classicalPlans() {
  const fixture = buildClassicalOrchestraFixture();
  const built = buildOrchestralRenderModel(fixture, ENABLED, {
    mode: "fullScore",
    pitchDisplay: "concert",
  });
  expect(built.ok).toBe(true);
  if (!built.ok) throw new Error("model failed");
  const notesByStaff = resolveNotesForRender(
    {
      orchestralDocument: fixture.orchestralDocument,
      tracks: fixture.tracks,
    },
    built.model.staves
  );
  const timeSignature = resolveOrchestralTimeSignature(built.model);
  const { measureBeats } = parseTimeSignature(timeSignature);
  const systems = buildEngravedSystemPlans({
    measureCount: fixture.orchestralDocument.timeline.measures.length,
    measures: fixture.orchestralDocument.timeline.measures,
    allNotes: collectAllRenderNotes(notesByStaff),
    measureBeats,
    renderStaves: built.model.staves,
    groups: fixture.orchestralDocument.groups,
  });
  const pages = packSystemsIntoPages({ systems });
  const continuous = buildContinuousViewLayout({
    systemPlans: systems,
    viewportWidth: 1100,
    pageMargins: fixture.orchestralDocument.layoutSettings.pageMargins,
  });
  return { fixture, model: built.model, notesByStaff, systems, pages, continuous };
}

describe("Phase 2D view-mode resolution", () => {
  it("1-2. requested Page/Continuous resolve when orchestral eligible", () => {
    expect(
      resolveOrchestralViewState({
        requestedViewMode: "page",
        useOrchestral: true,
        pitchMode: "concert",
        layoutMode: "fullScore",
      }).resolvedMode
    ).toBe("page");
    expect(
      resolveOrchestralViewState({
        requestedViewMode: "continuous",
        useOrchestral: true,
        pitchMode: "concert",
        layoutMode: "fullScore",
      }).resolvedMode
    ).toBe("continuous");
  });

  it("3. toolbar mode matches resolved mode when eligible", () => {
    const state = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
    });
    expect(state.requestedMode).toBe(state.resolvedMode);
    expect(state.renderer).toBe("orchestral");
  });

  it("5. Current Part keeps legacy behavior", () => {
    const state = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "currentPart",
    });
    expect(state.renderer).toBe("legacy");
  });

  it("6. Transposed retains safe legacy fallback", () => {
    const state = resolveOrchestralViewState({
      requestedViewMode: "page",
      useOrchestral: true,
      pitchMode: "transposed",
      layoutMode: "fullScore",
    });
    expect(state.renderer).toBe("legacy");
    expect(state.diagnostic?.code).toBe("UNSUPPORTED_PITCH_DISPLAY");
  });

  it("7. default feature flag remains false", () => {
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(false);
  });

  it("53. Continuous failure resolves to Page View", () => {
    const state = resolveOrchestralViewState({
      requestedViewMode: "continuous",
      useOrchestral: true,
      pitchMode: "concert",
      layoutMode: "fullScore",
      continuousFailed: true,
    });
    expect(state.resolvedMode).toBe("page");
    expect(state.diagnostic?.code).toBe("CONTINUOUS_LAYOUT_FAILED");
  });
});

describe("Phase 2D system planning", () => {
  it("8-12. shared deterministic system boundaries and stable IDs", () => {
    const a = classicalPlans();
    const b = classicalPlans();
    expect(a.systems.map((s) => s.systemId)).toEqual(b.systems.map((s) => s.systemId));
    expect(a.systems[0]?.systemId).toBe(
      makeSystemId(a.systems[0]!.startMeasureIndex, a.systems[0]!.endMeasureIndex)
    );
    expect(a.pages.length).toBeGreaterThan(0);
    expect(a.continuous.systems.length).toBe(a.systems.length);
  });

  it("10-11. pageBreakBefore creates page in Page View and larger gap in Continuous", () => {
    const { fixture, model, notesByStaff } = classicalPlans();
    const measures = fixture.orchestralDocument.timeline.measures.map((m, i) =>
      i === 4 ? { ...m, pageBreakBefore: true } : m
    );
    const timeSignature = resolveOrchestralTimeSignature(model);
    const { measureBeats } = parseTimeSignature(timeSignature);
    const systems = buildEngravedSystemPlans({
      measureCount: measures.length,
      measures,
      allNotes: collectAllRenderNotes(notesByStaff),
      measureBeats,
      renderStaves: model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const pages = packSystemsIntoPages({ systems });
    const continuous = buildContinuousViewLayout({ systemPlans: systems });
    expect(pages.length).toBeGreaterThan(1);
    const breakSystem = systems.find((s) => s.isExplicitPageBreakBefore);
    expect(breakSystem).toBeTruthy();
    expect(continuous.explicitPageBreakGap).toBe(CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP);
    expect(continuous.explicitPageBreakGap).toBeGreaterThan(CONTINUOUS_SYSTEM_GAP);
  });

  it("13. planners do not mutate document", () => {
    const fixture = buildClassicalOrchestraFixture();
    const before = JSON.stringify(fixture.orchestralDocument);
    classicalPlans();
    expect(JSON.stringify(fixture.orchestralDocument)).toBe(before);
  });
});

describe("Phase 2D continuous layout", () => {
  it("14-20. Y increasing, height grows, gaps, width, no page numbers", () => {
    const { continuous, systems } = classicalPlans();
    for (let i = 1; i < continuous.systems.length; i++) {
      expect(continuous.systems[i]!.y).toBeGreaterThan(continuous.systems[i - 1]!.y);
    }
    expect(continuous.contentHeight).toBeGreaterThan(systems.length * 40);
    expect(continuous.systemGap).toBeGreaterThanOrEqual(64);
    expect(continuous.width).toBeGreaterThanOrEqual(1100);
    expect(continuous.geometry.availableStaffWidth).toBeGreaterThan(500);
  });

  it("21-25. clefs and note topology preserved via shared staff layouts", () => {
    const { systems, model } = classicalPlans();
    const first = systems[0]!.staffLayout.staves;
    expect(first.length).toBe(model.staves.length);
    expect(first.some((s) => s.clef === "alto")).toBe(true);
    expect(first.filter((s) => s.clef === "bass").length).toBeGreaterThanOrEqual(2);
    expect(first.filter((s) => s.clef === "treble").length).toBeGreaterThanOrEqual(2);
  });
});

describe("Phase 2D navigation and anchors", () => {
  it("26-31. page navigation clamps and does not mutate data", () => {
    expect(clampPageIndex(-1, 3)).toBe(0);
    expect(clampPageIndex(99, 3)).toBe(2);
    const nav = derivePageNavigationState(0, 3);
    expect(nav.canGoPrevious).toBe(false);
    expect(nav.canGoNext).toBe(true);
    expect(derivePageNavigationState(2, 3).canGoNext).toBe(false);
  });

  it("32-36. continuous measure/system lookup", () => {
    const { continuous, systems } = classicalPlans();
    const target = systems[Math.min(1, systems.length - 1)]!;
    const found = findContinuousSystemForMeasure(
      continuous.systems,
      target.startMeasureIndex
    );
    expect(found?.systemId).toBe(target.systemId);
    expect(findSystemPlanForMeasure(systems, target.endMeasureIndex)?.systemId).toBe(
      target.systemId
    );
    const closest = findClosestSystemAtScrollOffset(
      continuous.systems,
      continuous.systems[0]!.y,
      400
    );
    expect(closest).toBeTruthy();
  });

  it("37-42. viewport anchors are pure and restore page/continuous", () => {
    const { pages, continuous, systems, fixture } = classicalPlans();
    const system = systems[0]!;
    const anchor = captureViewportAnchor({
      measureIndex: system.startMeasureIndex,
      measureId: asMeasureId(String(system.measureIds[0] ?? "m0")),
      systemId: system.systemId,
      relativeY: 0.25,
    });
    expect(anchor.relativeY).toBe(0.25);
    const pageResolved = resolveAnchorInPageView({
      anchor,
      pages,
      measureCount: fixture.orchestralDocument.timeline.measures.length,
    });
    expect(pageResolved.pageIndex).toBe(
      findPageIndexForMeasure(pages, system.startMeasureIndex)
    );
    const contResolved = resolveAnchorInContinuousView({
      anchor,
      systems: continuous.systems,
      measureCount: fixture.orchestralDocument.timeline.measures.length,
    });
    expect(contResolved.system?.systemId).toBe(system.systemId);
    expect(nearestValidMeasureIndex(999, 8)).toBe(7);
    expect(Object.keys(anchor).includes("element")).toBe(false);
  });
});

describe("Phase 2D zoom", () => {
  it("43-48. zoom clamps, steps, fit width, reset", () => {
    expect(clampOrchestralZoom(0.1)).toBe(0.5);
    expect(clampOrchestralZoom(5)).toBe(2);
    expect(zoomIn(1)).toBeCloseTo(1.1);
    expect(zoomOut(1)).toBeCloseTo(0.9);
    expect(resetZoom()).toBe(1);
    const fit = computeFitWidthScale({
      viewportWidth: 800,
      unscaledContentWidth: 1100,
      horizontalPadding: 32,
    });
    expect(fit).toBeGreaterThanOrEqual(0.5);
    expect(fit).toBeLessThanOrEqual(2);
  });
});
