import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { buildStringOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveScoreEditorRendererDecision } from "@/components/notation/scoreEditorRendererDecision";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { resolveEditScope } from "@/lib/workstation/editScope";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import {
  isDevOrchestralRendererOverrideEnabled,
  projectForDevOrchestralRendererOverride,
} from "@/lib/engraving/devOrchestralRendererOverride";
import { resolveOrchestralRendererHostState } from "@/components/notation/orchestralRendererHostState";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function eligibleProject() {
  const fixture = buildStringOrchestraFixture();
  fixture.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
  return fixture;
}

describe("Phase 2C.2 Score Editor renderer boundary", () => {
  it("1. Full Score + Concert + flag true mounts the orchestral path", () => {
    const project = eligibleProject();
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });
    expect(decision.useOrchestral).toBe(true);
    expect(decision.scope).toBe("fullScore");
  });

  it("2. Full Score + Transposed + flag true does not use the unsupported Phase 2C renderer", () => {
    const project = eligibleProject();
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "transposed",
      project,
    });
    expect(decision.useOrchestral).toBe(false);
    if (decision.useOrchestral) return;
    expect(decision.diagnostic?.code).toBe("UNSUPPORTED_PITCH_DISPLAY");
    expect(decision.diagnostic?.eligibilityReason).toBe("UNSUPPORTED_PITCH_DISPLAY");
  });

  it("3. Current Part keeps the legacy renderer regardless of flag/pitch", () => {
    const project = eligibleProject();
    const decisionConcert = resolveScoreEditorRendererDecision({
      layoutMode: "part",
      pitchMode: "concert",
      project,
    });
    const decisionTransposed = resolveScoreEditorRendererDecision({
      layoutMode: "part",
      pitchMode: "transposed",
      project,
    });
    expect(decisionConcert.useOrchestral).toBe(false);
    expect(decisionConcert.scope).toBe("currentPart");
    expect(decisionTransposed.useOrchestral).toBe(false);
    if (decisionConcert.useOrchestral) return;
    // Current Part is an expected, non-buggy legacy path — no diagnostic noise.
    expect(decisionConcert.diagnostic).toBeUndefined();
  });

  it("4. Flag false keeps legacy behavior", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(false);
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });
    expect(decision.useOrchestral).toBe(false);
    if (decision.useOrchestral) return;
    expect(decision.diagnostic?.code).toBe("FALLBACK_TO_LEGACY");
  });

  it("5. Full Score + Concert + flag true but ineligible document emits the not-active diagnostic", () => {
    const project = eligibleProject();
    // Force NO_VISIBLE_STAVES deterministically: hide every instrument/staff
    // without touching document structure, so eligibility fails cleanly
    // instead of throwing.
    project.orchestralDocument.layoutSettings.showAllStaves = false;
    for (const instrument of project.orchestralDocument.instruments) {
      instrument.visible = false;
    }
    for (const staff of project.orchestralDocument.staves) {
      staff.visible = false;
    }

    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });
    expect(decision.useOrchestral).toBe(false);
    if (decision.useOrchestral) return;
    expect(decision.diagnostic?.code).toBe("ORCHESTRAL_RENDERER_NOT_ACTIVE_IN_SCORE_EDITOR");
    expect(decision.diagnostic?.eligibilityReason).toBe("NO_VISIBLE_STAVES");
  });

  it("6. Full Score header does not show the active instrument name", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "mov-2",
      activeInstrument: "violin1",
      layoutMode: "full",
    });
    expect(scope.summary).not.toContain("Violin I");
    expect(scope.summary).toContain("Full Score");
  });

  it("7. Current Part header still shows the active instrument name", () => {
    const tree = createDefaultProjectTree();
    const scope = resolveEditScope({
      projectTree: tree,
      selectedProjectNodeId: "mov-2",
      activeInstrument: "violin1",
      layoutMode: "part",
    });
    expect(scope.summary).toContain("Violin I");
    expect(scope.summary).not.toContain("Full Score");
  });

  it("8. Violin I is not routed through an active-instrument grand staff when orchestral renders", () => {
    const project = eligibleProject();
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });
    expect(decision.useOrchestral).toBe(true);

    const staves = resolveVisibleStaves(project.orchestralDocument, project.tracks);
    const violin1 = staves.filter(
      (staff) =>
        project.orchestralDocument.instruments.find((i) => i.id === staff.instrumentId)
          ?.templateKey === "violin1"
    );
    expect(violin1).toHaveLength(1);
    expect(violin1[0]!.clef).toBe("treble");
  });

  it("9. Orchestral renderer component contains no legacy track-lane card markup", () => {
    const source = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(source).not.toContain("TrackControlLane");
    expect(source).not.toContain("StaffLabelMargin");
    expect(source).not.toContain("visibleInstruments.map");
  });

  it("10. Score editor renderer boundary is read-only and does not mutate the project", () => {
    const project = eligibleProject();
    const frozen = deepFreeze(project);
    expect(() =>
      resolveScoreEditorRendererDecision({
        layoutMode: "full",
        pitchMode: "concert",
        project: frozen,
      })
    ).not.toThrow();
    expect(() =>
      resolveScoreEditorRendererDecision({
        layoutMode: "full",
        pitchMode: "transposed",
        project: frozen,
      })
    ).not.toThrow();
  });

  it("11. Decision function emits no store/edit command hooks (pure function contract)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const project = eligibleProject();
    const before = JSON.stringify(project.tracks);
    resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "transposed",
      project,
    });
    const after = JSON.stringify(project.tracks);
    expect(after).toBe(before);
    warn.mockRestore();
  });

  it("12. dev URL override enables orchestral selection without mutating the document", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    project.orchestralDocument.layoutSettings.hideEmptyStaves = true;
    const before = JSON.stringify(project.orchestralDocument);
    const enabled = isDevOrchestralRendererOverrideEnabled({
      nodeEnv: "development",
      search: "?orchestralRenderer=1",
    });
    const runtimeProject = projectForDevOrchestralRendererOverride(
      project,
      enabled
    );

    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project: runtimeProject,
      devOrchestralRendererOverride: enabled,
    });

    expect(enabled).toBe(true);
    expect(decision.useOrchestral).toBe(true);
    expect(JSON.stringify(project.orchestralDocument)).toBe(before);
    expect(
      project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer
    ).toBe(false);
    expect(project.orchestralDocument.layoutSettings.hideEmptyStaves).toBe(true);
    expect(
      runtimeProject.orchestralDocument?.layoutSettings.hideEmptyStaves
    ).toBe(false);
    const runtimeDocument = runtimeProject.orchestralDocument!;
    const runtimeStaffIds = new Set(
      runtimeDocument.staves.map((staff) => staff.id)
    );
    expect(
      runtimeDocument.groups.every((group) =>
        group.staffIds.every((staffId) => runtimeStaffIds.has(staffId))
      )
    ).toBe(true);
  });

  it("13. dev URL override is ignored in production", () => {
    expect(
      isDevOrchestralRendererOverrideEnabled({
        nodeEnv: "production",
        search: "?orchestralRenderer=1",
      })
    ).toBe(false);
    expect(
      isDevOrchestralRendererOverrideEnabled({
        nodeEnv: "development",
        search: "?orchestralRenderer=0",
      })
    ).toBe(false);
  });

  it("14. Full Score + Transposed + dev override falls back safely", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "transposed",
      project,
      devOrchestralRendererOverride: true,
    });

    expect(decision.useOrchestral).toBe(false);
    if (decision.useOrchestral) return;
    expect(decision.diagnostic?.code).toBe("UNSUPPORTED_PITCH_DISPLAY");
    expect(decision.diagnostic?.eligibilityReason).toBe(
      "UNSUPPORTED_PITCH_DISPLAY"
    );
  });

  it("15. default flag false still preserves legacy behavior without override", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
      devOrchestralRendererOverride: false,
    });

    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(false);
    expect(decision.useOrchestral).toBe(false);
  });

  it("16. renderer host honors runtime override without persisting it", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const before = JSON.stringify(project.orchestralDocument);
    const host = resolveOrchestralRendererHostState(
      project,
      { mode: "fullScore", pitchDisplay: "concert" },
      true
    );

    expect(host.mode).toBe("orchestral");
    expect(JSON.stringify(project.orchestralDocument)).toBe(before);
    expect(
      project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer
    ).toBe(false);
  });
});
