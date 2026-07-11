import { describe, expect, it } from "vitest";
import {
  buildClassicalOrchestraFixture,
  buildGrandStaffFixture,
} from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { buildOrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import {
  buildRenderedOrchestralPageModel,
  validateRenderedOrchestralPageModel,
} from "@/lib/engraving/vexflow/orchestralRenderSmoke";
import {
  MIN_STAFF_VERTICAL_DISTANCE,
  ORCHESTRAL_LABEL_COLUMN_WIDTH,
  ORCHESTRAL_PAGE_WIDTH,
  computePageViewGeometry,
  computeSystemVerticalLayout,
  estimateSystemHeight,
} from "@/lib/engraving/pageViewLayout";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import {
  findScoreGroupByName,
  STANDARD_FAMILY_GROUP_NAMES,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

function buildClassicalPageModel() {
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
  const pageModel = buildRenderedOrchestralPageModel({
    model: built.model,
    document: fixture.orchestralDocument,
    notesByStaff,
  });
  return { fixture, model: built.model, notesByStaff, pageModel };
}

describe("Phase 2C.3 orchestral page engraving spacing", () => {
  it("1. classical orchestra fixture uses page width correctly", () => {
    const { pageModel } = buildClassicalPageModel();
    expect(pageModel.geometry.pageWidth).toBe(ORCHESTRAL_PAGE_WIDTH);
    expect(pageModel.geometry.availableStaffWidth).toBeGreaterThan(500);
    const used =
      pageModel.geometry.margins.left +
      pageModel.geometry.labelColumnWidth +
      pageModel.geometry.availableStaffWidth +
      pageModel.geometry.margins.right;
    expect(used).toBeCloseTo(pageModel.geometry.pageWidth, 5);
  });

  it("2. staffStartX is after label column", () => {
    const { pageModel } = buildClassicalPageModel();
    const g = pageModel.geometry;
    expect(g.staffStartX).toBe(g.systemX + g.labelColumnWidth);
    expect(g.labelColumnWidth).toBe(ORCHESTRAL_LABEL_COLUMN_WIDTH);
    expect(g.staffStartX).toBeGreaterThan(g.labelX + 100);
  });

  it("3. staffEndX is near right page margin", () => {
    const { pageModel } = buildClassicalPageModel();
    const g = pageModel.geometry;
    expect(g.staffEndX).toBeCloseTo(g.pageWidth - g.margins.right, 5);
    expect(g.pageWidth - g.staffEndX).toBeLessThanOrEqual(g.margins.right + 1);
  });

  it("4. instrument labels never share the same X region as clefs", () => {
    const { pageModel } = buildClassicalPageModel();
    const g = pageModel.geometry;
    expect(g.labelX + g.labelColumnWidth).toBeLessThanOrEqual(g.staffStartX + 0.01);
    expect(
      pageModel.layoutDiagnostics.some((d) => d.code === "LABEL_NOTATION_COLLISION")
    ).toBe(false);
  });

  it("5. staff Y positions are strictly increasing", () => {
    const { pageModel } = buildClassicalPageModel();
    const staffYs = pageModel.pages[0]!.systems[0]!.staffYs;
    for (let i = 1; i < staffYs.length; i++) {
      expect(staffYs[i]!).toBeGreaterThan(staffYs[i - 1]!);
    }
  });

  it("6. minimum staff vertical distance is enforced", () => {
    const { pageModel } = buildClassicalPageModel();
    const staffYs = pageModel.pages[0]!.systems[0]!.staffYs;
    for (let i = 1; i < staffYs.length; i++) {
      expect(staffYs[i]! - staffYs[i - 1]!).toBeGreaterThanOrEqual(
        MIN_STAFF_VERTICAL_DISTANCE
      );
    }
  });

  it("7. system height grows with staff count", () => {
    const small = estimateSystemHeight(5, 0);
    const large = estimateSystemHeight(35, 3);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeGreaterThan(35 * 50);

    const { model, fixture } = buildClassicalPageModel();
    const layout = buildSystemStaffLayout({
      systemIndex: 0,
      renderStaves: model.staves,
      groups: fixture.orchestralDocument.groups,
    });
    const vertical = computeSystemVerticalLayout(layout.staves, 0);
    expect(vertical.systemHeight).toBeGreaterThan(layout.staves.length * 50);
  });

  it("8. two-measure system measure widths sum to available staff width", () => {
    const geometry = computePageViewGeometry({ measuresInSystem: 2 });
    const sum = geometry.measureWidths.reduce((a, b) => a + b, 0);
    expect(geometry.measureWidths).toHaveLength(2);
    expect(sum).toBeCloseTo(geometry.availableStaffWidth, 5);
    expect(geometry.measureWidth).toBeCloseTo(geometry.availableStaffWidth / 2, 5);

    const { pageModel } = buildClassicalPageModel();
    const system = pageModel.pages[0]!.systems[0]!;
    if (system.measureIndices.length === 2) {
      const systemSum = system.measureWidths.reduce((a, b) => a + b, 0);
      expect(systemSum).toBeCloseTo(system.geometry.availableStaffWidth, 5);
    }
  });

  it("9. Piano/Harp brace bounds match their two staff Y positions", () => {
    const fixture = buildGrandStaffFixture();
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
    const pageModel = buildRenderedOrchestralPageModel({
      model: built.model,
      document: fixture.orchestralDocument,
      notesByStaff,
    });
    const system = pageModel.pages[0]!.systems[0]!;
    for (const key of ["piano", "harp"] as const) {
      const staves = system.staves.filter((staff) => staff.templateKey === key);
      expect(staves).toHaveLength(2);
      const start = Math.min(...staves.map((s) => s.systemStaffIndex));
      const end = Math.max(...staves.map((s) => s.systemStaffIndex));
      const brace = system.connectorBounds.find(
        (bound) =>
          bound.kind === "brace" &&
          bound.startSystemStaffIndex === start &&
          bound.endSystemStaffIndex === end
      );
      expect(brace).toBeTruthy();
      expect(brace!.topY).toBe(system.staffYs[start]);
      expect(brace!.bottomY).toBeGreaterThan(system.staffYs[end]!);
    }
  });

  it("10. Strings/Woodwinds/Brass brackets have valid bounds", () => {
    const { pageModel, fixture } = buildClassicalPageModel();
    const system = pageModel.pages[0]!.systems[0]!;
    for (const name of [
      STANDARD_FAMILY_GROUP_NAMES.woodwinds,
      STANDARD_FAMILY_GROUP_NAMES.brass,
      STANDARD_FAMILY_GROUP_NAMES.strings,
    ] as const) {
      const group = findScoreGroupByName(fixture.orchestralDocument.groups, name);
      expect(group).toBeTruthy();
      const bound = system.connectorBounds.find(
        (b) => b.kind === "bracket" && b.groupId === group!.id
      );
      expect(bound).toBeTruthy();
      expect(bound!.topY).toBeLessThan(bound!.bottomY);
      expect(bound!.startSystemStaffIndex).toBeLessThanOrEqual(bound!.endSystemStaffIndex);
    }
  });

  it("11-13. no STAFF_VERTICAL_OVERLAP / LABEL_NOTATION_COLLISION / SYSTEM_WIDTH_TOO_SMALL", () => {
    const { pageModel, fixture } = buildClassicalPageModel();
    const validation = validateRenderedOrchestralPageModel(
      pageModel,
      fixture.orchestralDocument
    );
    const codes = new Set(validation.issues.map((issue) => issue.code));
    expect(codes.has("STAFF_VERTICAL_OVERLAP")).toBe(false);
    expect(codes.has("LABEL_NOTATION_COLLISION")).toBe(false);
    expect(codes.has("SYSTEM_WIDTH_TOO_SMALL")).toBe(false);
    expect(codes.has("MEASURE_WIDTH_TOO_SMALL")).toBe(false);
    expect(codes.has("CONNECTOR_BOUNDS_INVALID")).toBe(false);
  });

  it("14. rendered note count is still preserved", () => {
    const { pageModel } = buildClassicalPageModel();
    expect(pageModel.droppedNoteIds).toEqual([]);
    expect(pageModel.totalRenderedNotes).toBe(pageModel.totalSourceNotes);
  });

  it("15. renderer remains read-only and does not mutate document/tracks/events", () => {
    const fixture = buildClassicalOrchestraFixture();
    const before = {
      document: JSON.stringify(fixture.orchestralDocument),
      tracks: JSON.stringify(fixture.tracks),
      events: JSON.stringify(fixture.orchestralDocument.scoreEvents),
      flag: fixture.orchestralDocument.layoutSettings.useOrchestralScoreRenderer,
    };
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
    buildRenderedOrchestralPageModel({
      model: built.model,
      document: fixture.orchestralDocument,
      notesByStaff,
    });
    expect(JSON.stringify(fixture.orchestralDocument)).toBe(before.document);
    expect(JSON.stringify(fixture.tracks)).toBe(before.tracks);
    expect(JSON.stringify(fixture.orchestralDocument.scoreEvents)).toBe(before.events);
    expect(fixture.orchestralDocument.layoutSettings.useOrchestralScoreRenderer).toBe(
      before.flag
    );
  });
});
