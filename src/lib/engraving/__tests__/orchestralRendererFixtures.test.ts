import { describe, expect, it, vi } from "vitest";
import {
  buildClassicalOrchestraFixture,
  buildEmptyGrandStaffFixture,
  buildGrandStaffFixture,
  buildGroupTopologyFixture,
  buildStringOrchestraFixture,
} from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import {
  runOrchestralFixtureSmoke,
  snapshotOrchestralFixtureMetadata,
} from "@/lib/engraving/fixtures/orchestralFixtureSmokeHarness";
import { buildOrchestralRenderModel, resolveScoreRendererMode } from "@/lib/engraving/orchestralRenderModel";
import {
  buildRenderedOrchestralPageModel,
  validateRenderedOrchestralPageModel,
} from "@/lib/engraving/vexflow/orchestralRenderSmoke";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import {
  findScoreGroupByName,
  STANDARD_FAMILY_GROUP_NAMES,
} from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import { scoreGroupHasConnector } from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import {
  resolveOrchestralFeatureFlags,
  resolveOrchestralRendererHostState,
} from "@/components/notation/orchestralRendererHostState";
import {
  categorizeOrchestralDiagnostic,
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

const ENABLED = { useOrchestralScoreRenderer: true } as const;

describe("Phase 2C.1 orchestral renderer fixtures and smoke validation", () => {
  it("string orchestra fixture renders correct staff count and clefs", () => {
    const report = runOrchestralFixtureSmoke("string-orchestra");
    expect(report.modelOk).toBe(true);
    expect(report.staffCount).toBe(5);
    expect(report.clefsByTemplateKey.violin1).toEqual(["treble"]);
    expect(report.clefsByTemplateKey.violin2).toEqual(["treble"]);
    expect(report.clefsByTemplateKey.viola).toEqual(["alto"]);
    expect(report.clefsByTemplateKey.cello).toEqual(["bass"]);
    expect(report.clefsByTemplateKey.contrabass).toEqual(["bass"]);
    expect(report.validation?.ok).toBe(true);
  });

  it("classical orchestra fixture renders family order", () => {
    const fixture = buildClassicalOrchestraFixture();
    const report = runOrchestralFixtureSmoke("classical-orchestra");
    expect(report.modelOk).toBe(true);
    expect(report.familyOrder[0]).toBe("woodwinds");
    expect(report.familyOrder.includes("brass")).toBe(true);
    expect(report.familyOrder.includes("percussion")).toBe(true);
    expect(report.familyOrder[report.familyOrder.length - 1]).toBe("strings");

    const woodwindEnd = report.familyOrder.lastIndexOf("woodwinds");
    const brassStart = report.familyOrder.indexOf("brass");
    const percStart = report.familyOrder.indexOf("percussion");
    const stringsStart = report.familyOrder.indexOf("strings");
    expect(woodwindEnd).toBeLessThan(brassStart);
    expect(brassStart).toBeLessThan(percStart);
    expect(percStart).toBeLessThan(stringsStart);

    const events = fixture.orchestralDocument.scoreEvents;
    expect(events.some((event) => event.type === "tempo")).toBe(true);
    expect(events.some((event) => event.type === "rehearsalMark")).toBe(true);
    expect(events.some((event) => event.type === "keySignature")).toBe(true);
    expect(events.some((event) => event.type === "timeSignature")).toBe(true);
    expect(report.validation?.ok).toBe(true);
  });

  it("grand staff fixture renders Piano/Harp braces", () => {
    const report = runOrchestralFixtureSmoke("grand-staff");
    expect(report.modelOk).toBe(true);
    expect(report.clefsByTemplateKey.piano).toEqual(["treble", "bass"]);
    expect(report.clefsByTemplateKey.harp).toEqual(["treble", "bass"]);
    expect(report.validation?.snapshot.braceCount).toBeGreaterThanOrEqual(2);
    expect(report.validation?.ok).toBe(true);

    const fixture = buildGrandStaffFixture();
    for (const key of ["violin1", "violin2", "viola", "cello", "contrabass"] as const) {
      expect(report.clefsByTemplateKey[key]?.length).toBe(1);
    }
    expect(fixture.expected.templateKeys).toContain("piano");
    expect(fixture.expected.templateKeys).toContain("harp");
  });

  it("empty grand staff fixture contains no canonical or rendered notes and retains rests", () => {
    const fixture = buildEmptyGrandStaffFixture();
    const built = buildOrchestralRenderModel(fixture, ENABLED, {
      mode: "fullScore",
      pitchDisplay: "concert",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const notesByStaff = resolveNotesForRender(
      { orchestralDocument: fixture.orchestralDocument, tracks: fixture.tracks },
      built.model.staves
    );
    expect(Object.values(fixture.tracks).flat()).toHaveLength(0);
    expect([...notesByStaff.values()].flat()).toHaveLength(0);
    const pageModel = buildRenderedOrchestralPageModel({
      model: built.model,
      document: fixture.orchestralDocument,
      notesByStaff,
    });
    expect(pageModel.totalSourceNotes).toBe(0);
    expect(pageModel.totalRenderedNotes).toBe(0);
    expect(pageModel.visibleStaves).toHaveLength(9);
  });

  it("group topology fixture has correct brackets and barlines", () => {
    const fixture = buildGroupTopologyFixture();
    const report = runOrchestralFixtureSmoke("group-topology");
    expect(report.modelOk).toBe(true);
    expect(report.validation?.snapshot.bracketCount).toBeGreaterThanOrEqual(3);
    expect(report.validation?.snapshot.braceCount).toBeGreaterThanOrEqual(2);
    expect(report.validation?.snapshot.barlineSpanCount).toBeGreaterThan(0);

    for (const name of [
      STANDARD_FAMILY_GROUP_NAMES.woodwinds,
      STANDARD_FAMILY_GROUP_NAMES.brass,
      STANDARD_FAMILY_GROUP_NAMES.percussion,
      STANDARD_FAMILY_GROUP_NAMES.strings,
    ] as const) {
      const group = findScoreGroupByName(fixture.orchestralDocument.groups, name);
      expect(group).toBeTruthy();
      expect(scoreGroupHasConnector(group!, "bracket")).toBe(true);
    }
    expect(report.validation?.ok).toBe(true);
  });

  it("no note count loss between render model and rendered page model", () => {
    for (const id of [
      "string-orchestra",
      "classical-orchestra",
      "grand-staff",
      "group-topology",
    ] as const) {
      const fixture =
        id === "string-orchestra"
          ? buildStringOrchestraFixture()
          : id === "classical-orchestra"
            ? buildClassicalOrchestraFixture()
            : id === "grand-staff"
              ? buildGrandStaffFixture()
              : buildGroupTopologyFixture();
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
      const validation = validateRenderedOrchestralPageModel(
        pageModel,
        fixture.orchestralDocument
      );
      expect(pageModel.droppedNoteIds).toEqual([]);
      expect(pageModel.totalRenderedNotes).toBe(pageModel.totalSourceNotes);
      expect(validation.issues.some((issue) => issue.code === "NOTE_COUNT_LOSS")).toBe(
        false
      );
    }
  });

  it("renderer fallback emits structured diagnostic", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = resolveOrchestralRendererHostState({
      orchestralDocument: undefined,
      tracks: buildStringOrchestraFixture().tracks,
    });
    expect(host.mode).toBe("legacy");
    if (host.mode !== "legacy") return;
    expect(host.diagnostic?.code).toBe("FALLBACK_TO_LEGACY");
    expect(host.diagnostic?.eligibilityReason).toBeTruthy();
    expect(host.diagnostic?.category).toBeTruthy();

    const diagnostic = createOrchestralDiagnostic(
      "UNSUPPORTED_PITCH_DISPLAY",
      "Transposed pitch display is not supported",
      undefined,
      { staffId: undefined }
    );
    expect(categorizeOrchestralDiagnostic(diagnostic.code)).toBe("data");
    expect(categorizeOrchestralDiagnostic("VEXFLOW_FORMAT_ERROR")).toBe("vexflow");
    expect(
      categorizeOrchestralDiagnostic("FALLBACK_TO_LEGACY", "FEATURE_FLAG_DISABLED")
    ).toBe("feature");

    logOrchestralDiagnostic(diagnostic, { force: true });
    expect(warn.mock.calls.some((call) => call[0] === "[OrchestralScoreRenderer]")).toBe(
      true
    );
    const payload = warn.mock.calls.find(
      (call) => call[0] === "[OrchestralScoreRenderer]"
    )?.[1] as Record<string, unknown>;
    expect(payload).toMatchObject({
      code: "UNSUPPORTED_PITCH_DISPLAY",
      category: "data",
    });

    warn.mockRestore();
  });

  it("production global capability is enabled", () => {
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(true);
    const fixture = buildStringOrchestraFixture();
    expect(
      resolveOrchestralFeatureFlags(fixture.orchestralDocument).useOrchestralScoreRenderer
    ).toBe(true);
    expect(resolveOrchestralRendererHostState(fixture).mode).toBe("orchestral");
    expect(snapshotOrchestralFixtureMetadata("string-orchestra").featureFlagDefault).toBe(
      true
    );
  });

  it("smoke validation allows written pitch (no UNSUPPORTED_PITCH_DISPLAY)", () => {
    const fixture = buildStringOrchestraFixture();
    const built = buildOrchestralRenderModel(fixture, ENABLED, {
      pitchDisplay: "written",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.model.pitchDisplay).toBe("written");

    const resolution = resolveScoreRendererMode(fixture, ENABLED, {
      mode: "fullScore",
      pitchDisplay: "written",
    });
    expect(resolution.mode).toBe("orchestral");
    expect(resolution.eligibility.eligible).toBe(true);
  });

  it("snapshot metadata is stable and includes label kinds", () => {
    const meta = snapshotOrchestralFixtureMetadata("string-orchestra");
    expect(meta.ok).toBe(true);
    expect(meta.firstSystemNameKind).toBe("full");
    expect(meta.laterSystemNameKinds.every((kind) => kind === "short")).toBe(true);
    expect(meta.pageCount).toBeGreaterThan(0);
    expect(meta.staffCount).toBe(5);
  });
});
