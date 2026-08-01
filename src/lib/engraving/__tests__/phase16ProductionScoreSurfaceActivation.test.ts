import { describe, expect, it } from "vitest";
import { buildStringOrchestraFixture } from "@/lib/engraving/fixtures/orchestralRendererFixtures";
import { resolveScoreEditorRendererDecision } from "@/components/notation/scoreEditorRendererDecision";
import {
  resolveOrchestralFeatureFlags,
  resolveOrchestralRendererHostState,
} from "@/components/notation/orchestralRendererHostState";
import { ORCHESTRAL_SCORE_FEATURE_FLAGS } from "@/lib/orchestralScore/featureFlags";
import { validateOrchestralDocument } from "@/lib/orchestralScore/validation/validateDocument";

describe("Phase 16 — production score surface activation", () => {
  it("enables the production orchestral renderer by default", () => {
    expect(ORCHESTRAL_SCORE_FEATURE_FLAGS.useOrchestralScoreRenderer).toBe(true);
  });

  it("ignores persisted renderer flags for production routing", () => {
    const project = buildStringOrchestraFixture();

    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = false;
    expect(resolveOrchestralFeatureFlags(project.orchestralDocument)).toEqual({
      useOrchestralScoreRenderer: true,
    });
    expect(resolveOrchestralRendererHostState(project).mode).toBe("orchestral");

    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
    expect(resolveOrchestralRendererHostState(project).mode).toBe("orchestral");
  });

  it("activates only Full Score in the score editor and keeps Current Part legacy", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;

    const fullScore = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });
    const currentPart = resolveScoreEditorRendererDecision({
      layoutMode: "part",
      pitchMode: "written",
      project,
    });

    expect(fullScore.useOrchestral).toBe(true);
    expect(currentPart.useOrchestral).toBe(false);
    expect(currentPart.metadata.failedGate).toBe("NOT_FULL_SCORE");
  });

  it("treats renderer activation as valid persisted view policy", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
    expect(validateOrchestralDocument(project.orchestralDocument)).toEqual({
      valid: true,
    });
  });

  it("does not mutate canonical project data while deciding the surface", () => {
    const project = buildStringOrchestraFixture();
    project.orchestralDocument.layoutSettings.useOrchestralScoreRenderer = true;
    const before = JSON.stringify(project);

    resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project,
    });

    expect(JSON.stringify(project)).toBe(before);
  });

  it("routes empty Full Score without activeInstrument or query state", () => {
    const project = buildStringOrchestraFixture();
    project.tracks = {
      strings: [],
      woodwinds: [],
      brass: [],
      percussion: [],
    };
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project,
    });

    expect(decision.useOrchestral).toBe(true);
    expect(decision.metadata.decisionSource).toBe("globalCapability");
    expect(decision.metadata.requestedSurface).toBe("fullScore");
    expect(decision.metadata.scoreIdentity).toBe(project.orchestralDocument.id);
  });

  it("does not inherit a previously active part into Full Score routing", () => {
    const project = buildStringOrchestraFixture();
    const previousPartDecision = resolveScoreEditorRendererDecision({
      layoutMode: "part",
      pitchMode: "written",
      project,
    });
    const fullScoreDecision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "written",
      project,
    });

    expect(previousPartDecision.useOrchestral).toBe(false);
    expect(fullScoreDecision.useOrchestral).toBe(true);
    expect(fullScoreDecision.metadata.pitchMode).toBe("written");
  });

  it("survives persisted project reload without renderer state serialization", () => {
    const project = buildStringOrchestraFixture();
    const reloaded = JSON.parse(JSON.stringify(project));
    const decision = resolveScoreEditorRendererDecision({
      layoutMode: "full",
      pitchMode: "concert",
      project: reloaded,
    });

    expect(decision.useOrchestral).toBe(true);
    expect(reloaded.orchestralDocument).not.toHaveProperty("rendererState");
    expect(reloaded.orchestralDocument).not.toHaveProperty("diagnostics");
  });
});
