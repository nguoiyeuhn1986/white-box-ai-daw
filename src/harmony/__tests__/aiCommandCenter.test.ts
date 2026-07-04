import { describe, expect, it } from "vitest";
import {
  AI_COMMAND_BY_ID,
  AI_COMMAND_IDS,
  AI_COMMANDS,
  commandsByCategory,
  resolveAiCommandId,
} from "@/types/aiCommandCenter";

describe("aiCommandCenter types", () => {
  it("lists 25 composition commands", () => {
    expect(AI_COMMAND_IDS).toHaveLength(25);
    expect(AI_COMMANDS.map((cmd) => cmd.label)).toContain("Generate Motif");
    expect(AI_COMMANDS.map((cmd) => cmd.label)).toContain("Generate Ending");
  });

  it("groups commands into five categories", () => {
    const grouped = commandsByCategory();
    expect(grouped.melody.length).toBeGreaterThanOrEqual(5);
    expect(grouped.harmony.length).toBeGreaterThanOrEqual(5);
    expect(grouped.orchestration.length).toBeGreaterThanOrEqual(5);
    expect(grouped.form.length).toBeGreaterThanOrEqual(5);
    expect(grouped.refinement.length).toBeGreaterThanOrEqual(3);
  });

  it("maps pipeline stages for generate actions", () => {
    expect(AI_COMMAND_BY_ID["generate-theme"].pipelineStage).toBe("THEME");
    expect(AI_COMMAND_BY_ID["generate-harmony"].pipelineStage).toBe("HARMONY");
    expect(AI_COMMAND_BY_ID["generate-counterpoint"].pipelineStage).toBe(
      "COUNTERPOINT"
    );
    expect(AI_COMMAND_BY_ID["generate-orchestration"].pipelineStage).toBe(
      "ORCHESTRATION"
    );
    expect(AI_COMMAND_BY_ID["generate-motif"].pipelineStage).toBe("MOTIF");
    expect(AI_COMMAND_BY_ID["generate-phrase"].pipelineStage).toBe("PHRASE");
  });

  it("maps composer goals for expressive actions", () => {
    expect(AI_COMMAND_BY_ID.reharmonize.goal).toBe("REHARMONIZE");
    expect(AI_COMMAND_BY_ID.humanize.goal).toBe("MAKE_MORE_EMOTIONAL");
    expect(AI_COMMAND_BY_ID["generate-variation"].goal).toBe("DEVELOP");
    expect(AI_COMMAND_BY_ID["develop-motif"].goal).toBe("DEVELOP");
    expect(AI_COMMAND_BY_ID["continue-melody"].goal).toBe("CONTINUE");
  });

  it("resolves legacy command aliases", () => {
    expect(resolveAiCommandId("variation")).toBe("generate-variation");
    expect(resolveAiCommandId("ai-composer")).toBe("style-transfer");
  });
});
