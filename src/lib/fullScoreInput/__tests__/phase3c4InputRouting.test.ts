/**
 * Phase 3C.4 — Full Score staff/voice input routing resolution tests.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asProjectId,
  asSystemId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  FULL_SCORE_INSERT_COMMAND_VERSION,
  INSERT_FULL_SCORE_NOTE_V1,
  registerFullScoreInsertHandlers,
  withCommandBusHistoryFields,
} from "@/lib/editing/commandBus";
import {
  FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES,
  createFullScoreEditSession,
  resolveAndBuildInsertFullScoreNotePayload,
  resolveFullScoreInputRouting,
  type FullScoreInputStickyContext,
} from "@/lib/fullScoreInput";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction";

const projectId = asProjectId("phase3c4-routing");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function staff(instrument: string, index: 0 | 1 = 0) {
  return findStaffForLegacyInstrument(documentSlice, instrument, index)!;
}

function catalog(instrumentId: string) {
  return resolvePartVoiceCatalog({
    instrumentId,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceOn(
  instrumentId: string,
  staffId: ReturnType<typeof staff>,
  ordinal: 1 | 2 = 1
) {
  const voice = catalog(instrumentId).voices.find(
    (v) =>
      v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  );
  if (!voice) throw new Error(`missing voice ${ordinal}`);
  return voice.id;
}

function resolve(
  input: Partial<Parameters<typeof resolveFullScoreInputRouting>[0]> & {
    instrumentId: string;
  }
) {
  return resolveFullScoreInputRouting({
    document: documentSlice,
    voiceDefinitions: catalog(input.instrumentId).voices,
    ...input,
  });
}

function activeSession(overrides: {
  instrumentId?: string;
  staffId: ReturnType<typeof staff>;
  voiceId: ReturnType<typeof voiceOn>;
}) {
  const instrumentId = overrides.instrumentId ?? "piano";
  const caret = createVisibleFullScoreCaret({
    instrumentId: asInstrumentId(instrumentId),
    staffId: overrides.staffId,
    measureId: asMeasureId("m-0"),
    position: { numerator: 0, denominator: 1 },
    systemId: asSystemId("sys-3c4"),
  });
  return createFullScoreEditSession({
    caret,
    voiceId: overrides.voiceId,
  });
}

describe("Phase 3C.4 resolveFullScoreInputRouting", () => {
  it("1. Explicit upper Piano staff wins", () => {
    const upper = staff("piano", 0);
    const lower = staff("piano", 1);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: upper,
      pitch: { step: "C", octave: 2 },
      sticky: { staffId: lower },
      session: activeSession({
        staffId: lower,
        voiceId: voiceOn("piano", lower),
      }),
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(upper);
    expect(result.staffOrigin).toBe("explicit");
    expect(result.staffClef).toBe("treble");
  });

  it("2. Explicit lower Piano staff wins", () => {
    const upper = staff("piano", 0);
    const lower = staff("piano", 1);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: lower,
      pitch: { step: "C", octave: 6 },
      sticky: { staffId: upper },
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(lower);
    expect(result.staffOrigin).toBe("explicit");
    expect(result.staffClef).toBe("bass");
  });

  it("3. High note on lower remains lower", () => {
    const lower = staff("piano", 1);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: lower,
      pitch: { step: "C", octave: 6 },
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(lower);
    expect(result.staffOrigin).toBe("explicit");
  });

  it("4. Low note on upper remains upper", () => {
    const upper = staff("piano", 0);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: upper,
      pitch: { step: "C", octave: 2 },
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(upper);
    expect(result.staffOrigin).toBe("explicit");
  });

  it("5. Session staff fallback", () => {
    const upper = staff("piano", 0);
    const result = resolve({
      instrumentId: "piano",
      pitch: { step: "C", octave: 2 },
      session: activeSession({
        staffId: upper,
        voiceId: voiceOn("piano", upper),
      }),
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(upper);
    expect(result.staffOrigin).toBe("session");
  });

  it("6. Sticky staff fallback", () => {
    const lower = staff("piano", 1);
    const sticky: FullScoreInputStickyContext = { staffId: lower };
    const result = resolve({
      instrumentId: "piano",
      pitch: { step: "C", octave: 6 },
      sticky,
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(lower);
    expect(result.staffOrigin).toBe("sticky");
  });

  it("7. Pitch split only without staff context", () => {
    const high = resolve({
      instrumentId: "piano",
      pitch: { step: "C", octave: 5 },
    });
    const low = resolve({
      instrumentId: "piano",
      pitch: { step: "C", octave: 3 },
    });
    expect(high.status).toBe("resolved");
    expect(low.status).toBe("resolved");
    if (high.status !== "resolved" || low.status !== "resolved") return;
    expect(high.staffOrigin).toBe("pitchSplit");
    expect(low.staffOrigin).toBe("pitchSplit");
    expect(high.staffId).toBe(staff("piano", 0));
    expect(low.staffId).toBe(staff("piano", 1));
    expect(
      high.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_PITCH_SPLIT_USED
      )
    ).toBe(true);
  });

  it("8. Primary staff final fallback", () => {
    const result = resolve({ instrumentId: "piano" });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(staff("piano", 0));
    expect(result.staffOrigin).toBe("primaryFallback");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_PRIMARY_FALLBACK_USED
      )
    ).toBe(true);
  });

  it("9. Explicit voice wins", () => {
    const upper = staff("piano", 0);
    const v2 = voiceOn("piano", upper, 2);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: upper,
      requestedVoiceId: v2,
      sticky: { voiceId: voiceOn("piano", upper, 1) },
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.voiceId).toBe(v2);
    expect(result.voiceOrigin).toBe("explicit");
  });

  it("10. Voice 1 fallback", () => {
    const upper = staff("piano", 0);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: upper,
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.voiceId).toBe(voiceOn("piano", upper, 1));
    expect(result.voiceOrigin).toBe("voice1Fallback");
  });

  it("11. Staff change preserves valid voice", () => {
    const upper = staff("piano", 0);
    const lower = staff("piano", 1);
    const upperV2 = voiceOn("piano", upper, 2);
    const lowerV2 = voiceOn("piano", lower, 2);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: lower,
      sticky: { voiceId: upperV2 },
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(lower);
    expect(result.voiceId).toBe(lowerV2);
    expect(result.voiceOrigin).toBe("sticky");
  });

  it("12. Voice change preserves staff", () => {
    const upper = staff("piano", 0);
    const v2 = voiceOn("piano", upper, 2);
    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: upper,
      requestedVoiceId: v2,
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(upper);
    expect(result.voiceId).toBe(v2);
  });

  it("13. Violin one-staff routing", () => {
    const violinStaff = staff("violin1", 0);
    const result = resolve({
      instrumentId: "violin1",
      pitch: { step: "C", octave: 3 },
    });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(violinStaff);
    expect(result.staffClef).toBe("treble");
    expect(result.scoreFamily).toBe("strings");
    expect(result.staffOrigin).not.toBe("pitchSplit");
  });

  it("14. Viola/Cello routing", () => {
    const viola = resolve({ instrumentId: "viola" });
    const cello = resolve({ instrumentId: "cello" });
    expect(viola.status).toBe("resolved");
    expect(cello.status).toBe("resolved");
    if (viola.status !== "resolved" || cello.status !== "resolved") return;
    expect(viola.staffId).toBe(staff("viola", 0));
    expect(viola.staffClef).toBe("alto");
    expect(cello.staffId).toBe(staff("cello", 0));
    expect(cello.staffClef).toBe("bass");
  });

  it("15. Harp paired routing", () => {
    const high = resolve({
      instrumentId: "harp",
      pitch: { step: "A", octave: 5 },
    });
    const explicitLower = resolve({
      instrumentId: "harp",
      requestedStaffId: staff("harp", 1),
      pitch: { step: "A", octave: 5 },
    });
    expect(high.status).toBe("resolved");
    expect(explicitLower.status).toBe("resolved");
    if (high.status !== "resolved" || explicitLower.status !== "resolved") {
      return;
    }
    expect(high.staffOrigin).toBe("pitchSplit");
    expect(explicitLower.staffId).toBe(staff("harp", 1));
    expect(explicitLower.staffOrigin).toBe("explicit");
    expect(high.scoreFamily).toBe("strings");
  });

  it("16. Percussion routing", () => {
    const result = resolve({ instrumentId: "percussion" });
    expect(result.status).toBe("resolved");
    if (result.status !== "resolved") return;
    expect(result.staffId).toBe(staff("percussion", 0));
    expect(result.staffClef).toBe("percussion");
    expect(result.scoreFamily).toBe("percussion");
    expect(result.voiceOrigin).toBe("voice1Fallback");
  });

  it("17. Hidden instrument rejection", () => {
    const organ = documentSlice.instruments.find(
      (i) => i.legacyTrackId === "organ" || i.templateKey === "organ"
    );
    expect(organ?.visible).toBe(false);
    const result = resolve({ instrumentId: "organ" });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES.INPUT_ROUTING_INSTRUMENT_UNAVAILABLE
      )
    ).toBe(true);
  });

  it("18. Command payload contains explicit routing", () => {
    const upper = staff("piano", 0);
    const built = resolveAndBuildInsertFullScoreNotePayload(
      {
        document: documentSlice,
        instrumentId: "piano",
        requestedStaffId: upper,
        voiceDefinitions: catalog("piano").voices,
      },
      {
        instrumentId: "piano",
        measureId: "m-0",
        position: { numerator: 0, denominator: 1 },
        pitch: { step: "C", octave: 5 },
        duration: { base: "quarter", dots: 0 },
        noteId: "n-explicit",
      }
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.payload.staffId).toBe(upper);
    expect(built.payload.voiceId).toBe(voiceOn("piano", upper, 1));
    expect(JSON.stringify(built.payload)).not.toMatch(/session|sticky|caret/i);
  });

  it("19. Redo requires no routing heuristic", () => {
    const built = resolveAndBuildInsertFullScoreNotePayload(
      {
        document: documentSlice,
        instrumentId: "piano",
        requestedStaffId: staff("piano", 1),
        voiceDefinitions: catalog("piano").voices,
      },
      {
        instrumentId: "piano",
        measureId: "m-0",
        position: { numerator: 0, denominator: 1 },
        pitch: { step: "C", octave: 6 },
        duration: { base: "quarter", dots: 0 },
        noteId: "redo-note",
      }
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    // Replay the same explicit payload under a contradictory session/sticky —
    // handler must honor payload IDs, not re-resolve.
    const registry = createEditCommandRegistry<
      import("@/lib/editing/commandBus").CommandBusHistoryState
    >();
    expect(registerFullScoreInsertHandlers(registry).ok).toBe(true);
    const state = withCommandBusHistoryFields(
      {
        ...createEmptyCommandBusHistoryState(asEditRevision(0)),
        tracks: emptyTracks(),
        noteRouting: emptyNoteRoutingState(),
        voiceRouting: emptyVoiceRoutingState(),
      },
      asEditRevision(0)
    );
    const result = dispatchEditCommand({
      registry,
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("redo-1"),
        type: INSERT_FULL_SCORE_NOTE_V1,
        version: FULL_SCORE_INSERT_COMMAND_VERSION,
        source: "fullScore",
        payload: built.payload,
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "3c4" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
        voiceDefinitions: catalog("piano").voices,
        measures: [{ id: asMeasureId("m-0"), order: 0 }],
        measureBeats: 4,
      }),
    });
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.state.noteRouting.assignments["redo-note"]?.staffId).toBe(
      staff("piano", 1)
    );
    expect(
      result.state.tracks.strings.find((n) => n.id === "redo-note")?.staffClef
    ).toBe("bass");
  });

  it("20. No cross-staff beam or placement inference", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/resolveInputRouting.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/crossStaffBeam|CrossStaffPlacement|arpeggio/i);
    expect(src).not.toMatch(/from ["']react["']/);
    expect(src).not.toMatch(/useMusicStore/);

    const result = resolve({
      instrumentId: "piano",
      requestedStaffId: staff("piano", 0),
      pitch: { step: "C", octave: 2 },
    });
    expect(result.status).toBe("resolved");
    // Result exposes only routing IDs — no placement/beam artifacts.
    expect(result).not.toHaveProperty("crossStaffPlacements");
    expect(result).not.toHaveProperty("crossStaffBeams");
  });
});
