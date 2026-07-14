/**
 * Phase 3A.7 — Current Part staff/voice command-bus pilot equivalence tests.
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { moveNotesToPartStaff } from "@/lib/notation/partStaffMoveCommands";
import {
  assignNotesToVoiceOrdinal,
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";
import { useMusicStore } from "@/store/useMusicStore";
import {
  ASSIGN_NOTES_TO_VOICE_V1,
  MOVE_NOTES_TO_STAFF_V1,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createAssignNotesToVoiceTransaction,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createMoveNotesToStaffTransaction,
  createPilotSideEffectRecorder,
  createSequentialEditingIdFactory,
  CURRENT_PART_PILOT_COMMAND_VERSION,
  dispatchEditCommand,
  executeEditHistoryRedoWithEffects,
  executeEditHistoryUndoWithEffects,
  executeEditTransactionWithHistory,
  getCurrentPartPilotDevMetadata,
  getCurrentPartPilotRegistry,
  resetCurrentPartPilotDevMetadataForTests,
  resetCurrentPartPilotRegistryForTests,
  runCurrentPartPilotTransaction,
  setCurrentPartPilotEditRevision,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const projectId = asProjectId("phase3a7-pilot");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function harpStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "harp", index)!;
}

function keyEvent(init: {
  key: string;
  code?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

function snapshotFrom(input: {
  tracks: CommandBusHistoryState["tracks"];
  noteRouting: CommandBusHistoryState["noteRouting"];
  voiceRouting?: CommandBusHistoryState["voiceRouting"];
}): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return withCommandBusHistoryFields(
    {
      ...empty,
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      voiceRouting: input.voiceRouting ?? emptyVoiceRoutingState(),
    },
    asEditRevision(0)
  );
}

function pianoCatalog() {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

describe("Phase 3A.7 Current Part command bus pilot", () => {
  beforeEach(() => {
    resetCurrentPartPilotRegistryForTests();
    resetCurrentPartPilotDevMetadataForTests();
    setCurrentPartPilotEditRevision(0);
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScoreEditorFocused(true);
  });

  afterEach(() => {
    setScoreEditorFocused(false);
    resetScoreEditorViewForTests();
  });

  it("1. Piano upper → lower (helper ≡ handler)", () => {
    const note = createNote({
      id: "p-u",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const helper = moveNotesToPartStaff({
      noteIds: [note.id],
      instrumentId: "piano",
      targetStaffId: lower,
      tracks,
      noteRouting,
      document: documentSlice,
    });

    const state = snapshotFrom({ tracks, noteRouting });
    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("c1"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetStaffId: lower,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t1" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(helper.changed).toBe(true);
    expect(result.state.noteRouting.assignments[note.id]?.staffId).toBe(
      helper.noteRouting.assignments[note.id]?.staffId
    );
    expect(result.state.tracks.strings[0]?.staffClef).toBe(
      helper.tracks.strings[0]?.staffClef
    );
    expect(result.state.tracks.strings[0]?.pitch).toBe(note.pitch);
  });

  it("2. Piano lower → upper (helper ≡ handler)", () => {
    const note = createNote({
      id: "p-l",
      pitch: "C3",
      duration: 1,
      velocity: 70,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "bass",
    });
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: lower,
          origin: "explicit" as const,
        },
      },
    };

    const helper = moveNotesToPartStaff({
      noteIds: [note.id],
      instrumentId: "piano",
      targetStaffId: upper,
      tracks,
      noteRouting,
      document: documentSlice,
    });

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c2"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetStaffId: upper,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t2" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments[note.id]?.staffId).toBe(
      helper.noteRouting.assignments[note.id]?.staffId
    );
  });

  it("3. Harp staff movement (helper ≡ handler)", () => {
    const note = createNote({
      id: "hp",
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "harp",
      track: "strings",
      staffClef: "treble",
    });
    const upper = harpStaff(0);
    const lower = harpStaff(1);
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const helper = moveNotesToPartStaff({
      noteIds: [note.id],
      instrumentId: "harp",
      targetStaffId: lower,
      tracks,
      noteRouting,
      document: documentSlice,
    });

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c3"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("harp"),
          noteIds: [asNoteId(note.id)],
          targetStaffId: lower,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t3" }),
        activeInstrumentId: asInstrumentId("harp"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments[note.id]?.staffId).toBe(
      helper.noteRouting.assignments[note.id]?.staffId
    );
  });

  it("4. Multi-note staff move", () => {
    const a = createNote({
      id: "a",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const b = createNote({
      id: "b",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const tracks = { ...emptyTracks(), strings: [a, b] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [a.id]: {
          noteId: asNoteId(a.id),
          staffId: upper,
          origin: "explicit" as const,
        },
        [b.id]: {
          noteId: asNoteId(b.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const helper = moveNotesToPartStaff({
      noteIds: [a.id, b.id],
      instrumentId: "piano",
      targetStaffId: lower,
      tracks,
      noteRouting,
      document: documentSlice,
    });

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c4"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(a.id), asNoteId(b.id)],
          targetStaffId: lower,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t4" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds).toHaveLength(2);
    expect(result.state.noteRouting.assignments[a.id]?.staffId).toBe(lower);
    expect(result.state.noteRouting.assignments[b.id]?.staffId).toBe(lower);
    expect(JSON.stringify(result.state.noteRouting)).toBe(
      JSON.stringify(helper.noteRouting)
    );
  });

  it("5. Voice 1 → Voice 2 (helper ≡ handler)", () => {
    const catalog = pianoCatalog();
    const upper = pianoStaff(0);
    const note = createNote({
      id: "v1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voice1 = catalog.voices.find(
      (v) => v.ordinal === 1 && String(v.homeStaffId) === String(upper)
    )!;
    const voice2 = catalog.voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
    )!;
    expect(voice1).toBeTruthy();
    expect(voice2).toBeTruthy();
    const voiceRouting = {
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          voiceId: voice1.id,
          origin: "explicit" as const,
        },
      },
    };

    const helper = assignNotesToVoiceOrdinal({
      noteIds: [note.id],
      targetOrdinal: 2,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting,
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });
    expect(helper.changed).toBe(true);

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting, voiceRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c5"),
        type: ASSIGN_NOTES_TO_VOICE_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetVoiceId: voice2.id,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t5" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
        voiceDefinitions: catalog.voices,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments[note.id]?.voiceId).toBe(
      helper.voiceRouting.assignments[note.id]?.voiceId
    );
  });

  it("6. Multi-note voice assignment", () => {
    const catalog = pianoCatalog();
    const upper = pianoStaff(0);
    const a = createNote({
      id: "va",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const b = createNote({
      id: "vb",
      pitch: "E5",
      duration: 1,
      velocity: 80,
      time: 1,
      instrument: "piano",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [a, b] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [a.id]: {
          noteId: asNoteId(a.id),
          staffId: upper,
          origin: "explicit" as const,
        },
        [b.id]: {
          noteId: asNoteId(b.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voice2 = catalog.voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
    )!;

    const helper = assignNotesToVoiceOrdinal({
      noteIds: [a.id, b.id],
      targetOrdinal: 2,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });
    expect(helper.changed).toBe(true);

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c6"),
        type: ASSIGN_NOTES_TO_VOICE_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(a.id), asNoteId(b.id)],
          targetVoiceId: voice2.id,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t6" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
        voiceDefinitions: catalog.voices,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds).toHaveLength(2);
    expect(JSON.stringify(result.state.voiceRouting)).toBe(
      JSON.stringify(helper.voiceRouting)
    );
  });

  it("7. Physical staff unchanged during voice assignment", () => {
    const catalog = pianoCatalog();
    const upper = pianoStaff(0);
    const note = createNote({
      id: "staff-keep",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voice2 = catalog.voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
    )!;

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c7"),
        type: ASSIGN_NOTES_TO_VOICE_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetVoiceId: voice2.id,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t7" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
        voiceDefinitions: catalog.voices,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.state.noteRouting).toEqual(noteRouting);
    expect(result.state.tracks.strings[0]?.staffClef).toBe("treble");
  });

  it("8. Voice unchanged during staff movement", () => {
    const catalog = pianoCatalog();
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const note = createNote({
      id: "voice-keep",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voiceRouting = {
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          voiceId: catalog.voices.find(
            (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
          )!.id,
          origin: "explicit" as const,
        },
      },
    };

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting, voiceRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c8"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetStaffId: lower,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t8" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting).toEqual(voiceRouting);
  });

  it("9. No-op command", () => {
    const upper = pianoStaff(0);
    const note = createNote({
      id: "noop",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c9"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetStaffId: upper,
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t9" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("noop");
    expect(result.state).toBeDefined();
  });

  it("10. Invalid target rejection", () => {
    const note = createNote({
      id: "bad",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [note] };

    const result = dispatchEditCommand({
      state: snapshotFrom({ tracks, noteRouting: emptyNoteRoutingState() }),
      command: createEditCommandEnvelope({
        id: asEditCommandId("c10"),
        type: MOVE_NOTES_TO_STAFF_V1,
        version: CURRENT_PART_PILOT_COMMAND_VERSION,
        source: "currentPart",
        payload: {
          instrumentId: asInstrumentId("piano"),
          noteIds: [asNoteId(note.id)],
          targetStaffId: asStaffId("not-a-real-staff"),
        },
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "t10" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
      }),
      registry: getCurrentPartPilotRegistry(),
    });

    expect(result.status).toBe("rejected");
    expect(result.diagnostics.some((d) => d.code === "STAFF_MOVE_TARGET_NOT_FOUND")).toBe(
      true
    );
  });

  it("11–12. One history entry and one revision increment", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const note = createNote({
      id: "hist",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const adapter = createInMemoryEditHistoryAdapter();
    const fx = createPilotSideEffectRecorder();

    const result = runCurrentPartPilotTransaction({
      snapshot: snapshotFrom({ tracks, noteRouting }),
      scoreDocument: documentSlice,
      transaction: createMoveNotesToStaffTransaction({
        transactionId: asEditTransactionId("tx-hist"),
        commandId: asEditCommandId("cmd-hist"),
        instrumentId: "piano",
        noteIds: [note.id],
        targetStaffId: lower,
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "headless",
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });

    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
    expect(getCurrentPartPilotDevMetadata().lastCommandType).toBe(
      MOVE_NOTES_TO_STAFF_V1
    );
    expect(getCurrentPartPilotDevMetadata().affectedNoteCount).toBe(1);
  });

  it("13. Correct affected-system invalidation", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const sysA = asSystemId("sys-a");
    const sysB = asSystemId("sys-b");
    const note = createNote({
      id: "inv",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const fx = createPilotSideEffectRecorder();
    fx.state.cachedSystemIds.add(String(sysA));
    fx.state.cachedSystemIds.add(String(sysB));

    const result = runCurrentPartPilotTransaction({
      snapshot: snapshotFrom({ tracks, noteRouting }),
      scoreDocument: documentSlice,
      transaction: createMoveNotesToStaffTransaction({
        transactionId: asEditTransactionId("tx-inv"),
        commandId: asEditCommandId("cmd-inv"),
        instrumentId: "piano",
        noteIds: [note.id],
        targetStaffId: lower,
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "headless",
      historyAdapter: createInMemoryEditHistoryAdapter(),
      sideEffects: fx.adapter,
      systemMapping: {
        reliable: true,
        allSystemIds: [sysA, sysB],
        measureByNoteId: {
          inv: asMeasureId("m1"),
        },
        systemsByMeasureId: {
          m1: [sysA],
        },
        systemsByStaffId: {
          [String(upper)]: [sysA],
          [String(lower)]: [sysA],
        },
        systemsByInstrumentId: {
          piano: [sysA],
        },
      },
    });

    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.invalidateAllSystems).toBe(false);
    expect(result.invalidationPlan.affectedSystemIds).toEqual([sysA]);
    expect(fx.state.cachedSystemIds.has(String(sysA))).toBe(false);
    expect(fx.state.cachedSystemIds.has(String(sysB))).toBe(true);
  });

  it("14–15. Undo and Redo exact restoration", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const note = createNote({
      id: "ur",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const adapter = createInMemoryEditHistoryAdapter();
    const fx = createPilotSideEffectRecorder();

    const applied = runCurrentPartPilotTransaction({
      snapshot: snapshotFrom({ tracks, noteRouting }),
      scoreDocument: documentSlice,
      transaction: createMoveNotesToStaffTransaction({
        transactionId: asEditTransactionId("tx-ur"),
        commandId: asEditCommandId("cmd-ur"),
        instrumentId: "piano",
        noteIds: [note.id],
        targetStaffId: lower,
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "headless",
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });
    expect(applied.status).toBe("applied");
    const afterRouting = applied.state.noteRouting.assignments[note.id]?.staffId;

    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.state,
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });
    expect(undone.ok).toBe(true);
    expect(undone.state.noteRouting.assignments[note.id]?.staffId).toBe(upper);
    expect(undone.state.tracks.strings[0]?.staffClef).toBe("treble");

    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });
    expect(redone.ok).toBe(true);
    expect(redone.state.noteRouting.assignments[note.id]?.staffId).toBe(afterRouting);
    expect(redone.state.tracks.strings[0]?.staffClef).toBe("bass");
  });

  it("16. Full Score source rejected", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const note = createNote({
      id: "fs",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };

    const result = runCurrentPartPilotTransaction({
      snapshot: snapshotFrom({ tracks, noteRouting }),
      scoreDocument: documentSlice,
      transaction: createMoveNotesToStaffTransaction({
        transactionId: asEditTransactionId("tx-fs"),
        commandId: asEditCommandId("cmd-fs"),
        instrumentId: "piano",
        noteIds: [note.id],
        targetStaffId: lower,
        source: "fullScore",
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "fullScore",
      readOnly: true,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });

    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
  });

  it("17. Existing shortcuts invoke the command bus", () => {
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowUp", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToUpperStaff" });
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowDown", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToLowerStaff" });
    expect(
      matchScoreShortcut(
        keyEvent({ key: "1", altKey: true, ctrlKey: true, code: "Digit1" }),
        "select"
      )
    ).toEqual({ action: "assignSelectionToVoice1" });

    const store = useMusicStore;
    const before = store.getState();
    const doc = before.orchestralDocument
      ? structuredClone(before.orchestralDocument)
      : null;
    expect(doc).toBeTruthy();
    const upper = findStaffForLegacyInstrument(doc!, "piano", 0)!;
    const lower = findStaffForLegacyInstrument(doc!, "piano", 1)!;
    const note = createNote({
      id: "shortcut-n",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });

    resetCurrentPartPilotDevMetadataForTests();
    setCurrentPartPilotEditRevision(0);
    setScoreLayoutMode("part");
    store.setState({
      tracks: { ...emptyTracks(), strings: [note] },
      activeTrack: "strings",
      activeInstrument: "piano",
      selectedNoteIds: [note.id],
      historyPast: [],
      historyFuture: [],
      orchestralDocument: {
        ...doc!,
        noteRouting: {
          ...emptyNoteRoutingState(),
          assignments: {
            [note.id]: {
              noteId: asNoteId(note.id),
              staffId: upper,
              origin: "explicit",
            },
          },
        },
      },
    });

    store.getState().moveSelectedNotesToPartStaff("lower");

    expect(getCurrentPartPilotDevMetadata().lastCommandType).toBe(
      MOVE_NOTES_TO_STAFF_V1
    );
    expect(getCurrentPartPilotDevMetadata().resultStatus).toBe("applied");
    expect(
      store.getState().orchestralDocument?.noteRouting.assignments[note.id]?.staffId
    ).toBe(lower);

    store.setState(before);
  });

  it("18. No duplicate direct store mutation", () => {
    const storeSource = readFileSync(
      join(process.cwd(), "src/store/useMusicStore.ts"),
      "utf8"
    );
    expect(storeSource).not.toMatch(
      /import\s*\{\s*moveNotesToPartStaff\s*\}\s*from/
    );
    expect(storeSource).not.toMatch(/moveNotesToPartStaff\s*\(/);
    expect(storeSource).not.toMatch(/assignNotesToVoiceOrdinal\s*\(/);
    expect(storeSource).toMatch(/runCurrentPartPilotTransaction/);
    expect(storeSource).toMatch(/createMoveNotesToStaffTransaction/);
    expect(storeSource).toMatch(/createAssignNotesToVoiceTransaction/);

    // Ordinal helper remains available for domain/tests; store uses VoiceId commands.
    const catalog = pianoCatalog();
    const upper = pianoStaff(0);
    const note = createNote({
      id: "ord",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const ordinal = assignNotesToVoiceOrdinal({
      noteIds: [note.id],
      targetOrdinal: 2,
      instrumentId: "piano",
      tracks,
      noteRouting,
      voiceRouting: emptyVoiceRoutingState(),
      voiceDefinitions: catalog.voices,
      document: documentSlice,
    });
    expect(ordinal.changed).toBe(true);

    const voice2 = catalog.voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
    )!;
    const voiceTx = createAssignNotesToVoiceTransaction({
      transactionId: asEditTransactionId("tx-ord"),
      commands: [
        {
          commandId: asEditCommandId("cmd-ord"),
          instrumentId: "piano",
          noteIds: [note.id],
          targetVoiceId: voice2.id,
        },
      ],
    });
    const bus = executeEditTransactionWithHistory({
      currentState: snapshotFrom({ tracks, noteRouting }),
      transaction: voiceTx,
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "ord" }),
        activeInstrumentId: asInstrumentId("piano"),
        scoreDocument: documentSlice,
        voiceDefinitions: catalog.voices,
      }),
      registry: getCurrentPartPilotRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(bus.status).toBe("applied");
    expect(bus.state.voiceRouting?.assignments[note.id]?.voiceId).toBe(
      ordinal.voiceRouting.assignments[note.id]?.voiceId
    );
  });
});
