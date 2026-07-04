import { describe, expect, it } from "vitest";
import {
  AI_PIPELINE_STAGES,
  estimatePipelineDuration,
  formatEstimatedDuration,
  getPipelineStageViews,
  nextRunnableStage,
  PIPELINE_STAGE_ESTIMATES_MS,
} from "@/lib/aiPipeline";

describe("aiPipeline", () => {
  it("defines eight stages in compositional order", () => {
    expect(AI_PIPELINE_STAGES).toEqual([
      "MOTIF",
      "PHRASE",
      "THEME",
      "HARMONY",
      "COUNTERPOINT",
      "ORCHESTRATION",
      "MOVEMENT",
      "SYMPHONY",
    ]);
  });

  it("sums stage estimates for full pipeline duration", () => {
    const total = estimatePipelineDuration();
    const manual = AI_PIPELINE_STAGES.reduce(
      (sum, s) => sum + PIPELINE_STAGE_ESTIMATES_MS[s],
      0
    );
    expect(total).toBe(manual);
    expect(total).toBeGreaterThan(5000);
  });

  it("formats estimated duration for display", () => {
    expect(formatEstimatedDuration(850)).toBe("~850ms");
    expect(formatEstimatedDuration(1500)).toBe("~1.5s");
    expect(formatEstimatedDuration(12000)).toBe("~12s");
  });

  it("marks completed, current, and pending stages", () => {
    const views = getPipelineStageViews(["MOTIF", "PHRASE"], null, false);
    expect(views[0].status).toBe("completed");
    expect(views[1].status).toBe("completed");
    expect(views[2].status).toBe("current");
    expect(views[3].status).toBe("pending");
  });

  it("marks running stage as current during generation", () => {
    const views = getPipelineStageViews(["MOTIF"], "PHRASE", true);
    expect(views[1].status).toBe("current");
    expect(views[2].status).toBe("pending");
  });

  it("returns next runnable stage after completed set", () => {
    expect(nextRunnableStage([])).toBe("MOTIF");
    expect(nextRunnableStage(["MOTIF", "PHRASE"])).toBe("THEME");
    expect(nextRunnableStage([...AI_PIPELINE_STAGES])).toBe("MOTIF");
  });
});
