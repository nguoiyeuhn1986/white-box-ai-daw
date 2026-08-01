import { describe, expect, it } from "vitest";
import { assertStatusIdentityInvariant, resolveStatusIdentity } from "@/lib/statusBar";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";

const tracks = { strings: [], woodwinds: [], brass: [], percussion: [] };
const base = {
  activeInstrument: "celesta",
  activeTrack: "strings" as const,
  selectedNoteIds: [],
  tracks,
  inputCaret: { staffId: "celesta-staff", measure: 0, beatInMeasure: 0, voice: 2 },
};

describe("Phase 16.4 Full Score status identity", () => {
  it("uses Full Score for an empty selection even after a part was active", () => {
    const identity = resolveStatusIdentity({ ...base, layoutMode: "full", fullScore: { selection: createEmptyFullScoreSelection(), caret: null } });
    expect(identity.surface).toBe("fullScore");
    expect(identity.selection).toBe("Full Score");
    assertStatusIdentityInvariant(identity);
  });

  it("uses selected staff/note IDs instead of activeInstrument", () => {
    const selection = {
      ...createEmptyFullScoreSelection(),
      mode: "note" as const,
      selectedEntities: [{ type: "note" as const, noteId: "n1" as never, instrumentId: "harp" as never, staffId: "harp-staff" as never, measureId: "m1" as never, systemId: "s1" as never, voiceId: "voice-1" as never }],
    };
    const identity = resolveStatusIdentity({ ...base, layoutMode: "full", fullScore: { selection, caret: null } });
    expect(identity.instrumentId).toBe("harp");
    expect(identity.staffId).toBe("harp-staff");
    expect(identity.voice).toBe("voice-1");
    expect(identity.surface).toBe("fullScore");
  });

  it("keeps Current Part identity separate", () => {
    const identity = resolveStatusIdentity({ ...base, layoutMode: "part", fullScore: { selection: createEmptyFullScoreSelection(), caret: null } });
    expect(identity.surface).toBe("currentPart");
    expect(identity.instrumentId).toBe("celesta");
    expect(identity.voice).toBe("Voice 2");
  });
});
