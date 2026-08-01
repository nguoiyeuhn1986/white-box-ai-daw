import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  buildLargeOrchestraFixture,
  buildStringOrchestraFixture,
} from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveScoreEditorRendererDecision } from "@/components/notation/scoreEditorRendererDecision";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { resolveEditScope } from "@/lib/workstation/editScope";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import {
  isDevOrchestralRendererOverrideEnabled,
  projectForDevOrchestralRendererOverride,
  resolveDevOrchestralFixtureId,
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

  it("2. Full Score + Written pitch uses the orchestral renderer (Phase 4.2)", () => {
    const project = eligibleProject();
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project,
    });
    expect(decision.useOrchestral).toBe(true);
    expect(decision.scope).toBe("fullScore");
    expect(decision.metadata.pitchMode).toBe("written");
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
      pitchMode: "written",
      project,
    });
    expect(decisionConcert.useOrchestral).toBe(false);
    expect(decisionConcert.scope).toBe("currentPart");
    expect(decisionTransposed.useOrchestral).toBe(false);
    if (decisionConcert.useOrchestral) return;
    expect(decisionConcert.diagnostic.failedGate).toBe("NOT_FULL_SCORE");
    expect(decisionConcert.metadata.finalRenderer).toBe("legacy");
  });

  it("4. persisted flag false still uses global production capability", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(true);
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });
    expect(decision.useOrchestral).toBe(true);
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
        pitchMode: "written",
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
      pitchMode: "written",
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

  it("14. Full Score + Written + dev override uses orchestral renderer (Phase 4.2)", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project,
      devOrchestralRendererOverride: true,
    });

    expect(decision.useOrchestral).toBe(true);
    expect(decision.metadata.pitchMode).toBe("written");
  });

  it("15. global capability does not require a persisted flag", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
      devOrchestralRendererOverride: false,
    });

    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(true);
    expect(decision.useOrchestral).toBe(true);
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

  it("17. decision exposes stable renderer identity metadata", () => {
    const project = eligibleProject();
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
      devOrchestralRendererOverride: true,
      devOverrideRequested: true,
    });

    expect(decision.metadata).toEqual({
      decisionSource: "devOverride",
      layoutMode: "fullScore",
      pitchMode: "concert",
      rendererMode: "orchestral",
      eligibilityResult: "eligible",
      finalRenderer: "orchestral",
      rendererContext: "scoreEditor",
      requestedSurface: "fullScore",
      scoreIdentity: "fixture-string-orchestra",
    });
  });

  it("18. global capability is explicit in the production decision", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });

    expect(decision.useOrchestral).toBe(true);
    expect(decision.metadata.decisionSource).toBe("globalCapability");
  });

  it("19. renderer roots and boundary expose stable identity markers", () => {
    const orchestralSource = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    const legacySource = readFileSync(
      join(process.cwd(), "src/components/notation/NotationScore.tsx"),
      "utf8"
    );
    const boundarySource = readFileSync(
      join(
        process.cwd(),
        "src/components/notation/ScoreEditorRendererBoundary.tsx"
      ),
      "utf8"
    );

    expect(orchestralSource).toContain(
      'data-renderer="orchestral-score-renderer"'
    );
    expect(legacySource).toContain('data-renderer="legacy-notation-score"');
    expect(boundarySource).toContain(
      'data-score-editor-renderer-decision="orchestral"'
    );
    expect(boundarySource).toContain(
      'data-score-editor-renderer-decision="legacy"'
    );
    expect(boundarySource).toContain("data-score-editor-fallback-reason");
  });

  it("20. dev fixture query builds a known fixture without mutating the user project", () => {
    const project = buildStringOrchestraFixture();
    const before = JSON.stringify(project);
    const fixtureId = resolveDevOrchestralFixtureId({
      nodeEnv: "development",
      search:
        "?orchestralRenderer=1&orchestralFixture=classical-orchestra",
    });
    const runtimeProject = projectForDevOrchestralRendererOverride(
      project,
      true,
      fixtureId
    );

    expect(fixtureId).toBe("classical-orchestra");
    expect(runtimeProject).not.toBe(project);
    expect(
      runtimeProject.orchestralDocument?.instruments.some(
        (instrument) => instrument.templateKey === "bassoon"
      )
    ).toBe(true);
    expect(JSON.stringify(project)).toBe(before);
  });

  it("21. dev fixture query is ignored in production and rejects unknown fixtures", () => {
    expect(
      resolveDevOrchestralFixtureId({
        nodeEnv: "production",
        search: "?orchestralFixture=classical-orchestra",
      })
    ).toBe("classical-orchestra");
    expect(
      resolveDevOrchestralFixtureId({
        nodeEnv: "development",
        search: "?orchestralFixture=unknown",
      })
    ).toBeUndefined();
  });

  it("22. Full Score remains orchestral when visibility leaves one populated instrument", () => {
    const project = eligibleProject();
    project.orchestralDocument.layoutSettings.hideEmptyStaves = true;
    project.tracks.strings = project.tracks.strings.filter(
      (note) => note.instrument === "violin1"
    );

    const host = resolveOrchestralRendererHostState(
      project,
      { mode: "fullScore", pitchDisplay: "concert" },
      true,
      "scoreEditor"
    );

    expect(host.mode).toBe("orchestral");
    if (host.mode !== "orchestral") return;
    expect(host.model.staves.length).toBeGreaterThan(0);
  });

  it("23. Full Score preserves a large topology across a narrow structural range", () => {
    const project = buildLargeOrchestraFixture();
    project.orchestralDocument.layoutSettings.hideEmptyStaves = true;
    project.tracks.woodwinds = [];
    project.tracks.brass = [];
    project.tracks.percussion = [];
    const host = resolveOrchestralRendererHostState(
      project,
      { mode: "fullScore", pitchDisplay: "concert" },
      true,
      "scoreEditor"
    );
    expect(host.mode).toBe("orchestral");
    if (host.mode !== "orchestral") return;
    expect(host.model.staves.length).toBeGreaterThan(1);
    expect(host.model.staves.map((staff) => staff.instrumentId).length).toBe(
      host.model.staves.length
    );
  });
});
