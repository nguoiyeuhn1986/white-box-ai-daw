import { describe, expect, it } from "vitest";
import { runLocalComposerChat } from "@/lib/composerChatLocal";
import type { ComposerChatScoreContext } from "@/types/composerChatApi";

const baseContext: ComposerChatScoreContext = {
  key: "D",
  tempo: 140,
  timeSignature: "4/4",
  step: "THEME",
  leitmotif: null,
  noteCount: 24,
  stringNotes: 18,
  chordMeasures: 4,
  lastSummary: null,
};

describe("runLocalComposerChat", () => {
  it("remembers Mahler style across turns", () => {
    const turn1 = runLocalComposerChat({
      messages: [
        { role: "user", content: "Viết motif theo phong cách Mahler." },
      ],
      scoreContext: baseContext,
    });
    expect(turn1.shouldCompose).toBe(true);
    expect(turn1.goal).toBe("DEVELOP");

    const turn2 = runLocalComposerChat({
      messages: [
        { role: "user", content: "Viết motif theo phong cách Mahler." },
        { role: "assistant", content: turn1.reply },
        { role: "user", content: "Giờ phát triển đoạn đó mạnh hơn." },
      ],
      scoreContext: baseContext,
    });
    expect(turn2.reply.toLowerCase()).toContain("mahler");
    expect(turn2.shouldCompose).toBe(true);
  });

  it("answers explain requests without composing", () => {
    const turn = runLocalComposerChat({
      messages: [{ role: "user", content: "Explain the current score." }],
      scoreContext: baseContext,
    });
    expect(turn.shouldCompose).toBe(false);
    expect(turn.reply).toContain("D");
  });

  it("infers orchestrate intent", () => {
    const turn = runLocalComposerChat({
      messages: [{ role: "user", content: "Orchestrate for full strings and brass." }],
      scoreContext: baseContext,
    });
    expect(turn.goal).toBe("ORCHESTRATE");
    expect(turn.shouldCompose).toBe(true);
  });
});
