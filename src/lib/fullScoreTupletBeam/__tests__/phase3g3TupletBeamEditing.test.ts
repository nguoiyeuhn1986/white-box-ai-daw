import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3G.3 — Full Score tuplet and beam editing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNote, emptyTracks, type Tracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asSystemId,
} from "@/types/orchestralScore";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";
import { buildDefaultVoicesForPartLayout } from "@/lib/notation/voices/buildDefaultVoices";
import { createTripletGroup } from "@/lib/notation/tupletCommands";
import { placeNotesOnDisplayStaff } from "@/lib/notation/crossStaffPlacementCommands";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
  createInMemoryEditHistoryAdapter,
  isFullScoreSurfaceMutationAllowed,
  asEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus";
import {
  CREATE_TUPLET_V1,
  REMOVE_TUPLET_V1,
  UPDATE_TUPLET_V1,
  CREATE_BEAM_GROUP_V1,
  BREAK_BEAM_V1,
  RESTORE_AUTOMATIC_BEAMING_V1,
  CREATE_CROSS_STAFF_BEAM_V1,
} from "@/lib/editing/commandBus/fullScoreTupletBeamCommands";
import {
  createTupletBeamCommandTransaction,
  resetFullScoreTupletBeamRegistryForTests,
  runFullScoreTupletBeamTransaction,
} from "@/lib/editing/commandBus/fullScoreTupletBeamAdapter";
import {
  resetFullScoreInputHistoryBridgeForTests,
} from "@/lib/fullScoreInput/historyBridge";
import {
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  toggleFullScoreEntityAction,
} from "@/lib/fullScoreInteraction";
import {
  isFullScoreBlockedScoreShortcutAction,
  canCommitFullScoreInspectorRhythmicEdit,
} from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import type { FullScoreEntityRef } from "@/lib/fullScoreInteraction/types";
import type { FullScoreEditStoreHooks } from "@/lib/fullScoreEdit/applyFullScoreEditToStore";
import {
  applyFullScoreBeamOverrideCommandViaStore,
  applyFullScoreCrossStaffBeamCommandViaStore,
  applyFullScoreTupletCommandViaStore,
  setFullScoreTupletNumberDisplayViaStore,
  shouldRouteFullScoreTupletBeamShortcut,
} from "@/lib/fullScoreTupletBeam";
import { getCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { validateTupletRenderDuration } from "@/lib/notation/tupletRender";

const PIANO = asInstrumentId("piano");
const HARP = asInstrumentId("harp");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");

function documentSlice(instrument: "piano" | "harp" = "piano") {
  const base = seedDocument();
  return {
    instruments: base.instruments,
    staves: base.staves,
    staffTrackMappings: base.staffTrackMappings,
    ...(instrument === "harp" ? {} : {}),
  };
}

function upperStaff(instrument: "piano" | "harp" = "piano") {
  return findStaffForLegacyInstrument(documentSlice(instrument), instrument, 0)!;
}

function lowerStaff(instrument: "piano" | "harp" = "piano") {
  return findStaffForLegacyInstrument(documentSlice(instrument), instrument, 1)!;
}

function voiceForStaff(
  instrument: typeof PIANO | typeof HARP,
  staffId: ReturnType<typeof upperStaff>,
  ordinal: 1 | 2 = 1
) {
  return buildStableVoiceId(instrument, staffId, ordinal);
}

function instrumentCatalog(instrument: "piano" | "harp") {
  const id = instrument === "piano" ? PIANO : HARP;
  return buildDefaultVoicesForPartLayout({
    instrumentId: id,
    staves: [
      { staffId: upperStaff(instrument), role: "upper" },
      { staffId: lowerStaff(instrument), role: "lower" },
    ],
    additionalOrdinalsPerStaff: [2],
  });
}

function seedDocument() {
  return migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: EMPTY_SCORE_EVENTS,
    timeSignature: "4/4",
    projectId: asProjectId("phase3g3"),
    title: "3G.3",
  }).project.orchestralDocument!;
}

function routingEntry(
  noteId: string,
  staffId: ReturnType<typeof upperStaff>,
  voiceId: ReturnType<typeof voiceForStaff>
) {
  return {
    noteId: asNoteId(noteId),
    staffId,
    voiceId,
  };
}

function buildDocumentWithRouting(
  entries: Array<{
    noteId: string;
    staffId: ReturnType<typeof upperStaff>;
    voiceId: ReturnType<typeof voiceForStaff>;
  }>,
  measures = [M0, M1]
) {
  const base = seedDocument();
  const noteRouting = emptyNoteRoutingState();
  const voiceRouting = emptyVoiceRoutingState();
  for (const e of entries) {
    const noteId = asNoteId(String(e.noteId));
    noteRouting.assignments[noteId] = {
      noteId,
      staffId: e.staffId,
      origin: "explicit",
    };
    voiceRouting.assignments[noteId] = {
      noteId,
      voiceId: e.voiceId,
      origin: "explicit",
    };
  }
  return {
    ...base,
    timeline: {
      measures: measures.map((id, order) => ({ id, order, implicit: false })),
    },
    noteRouting,
    voiceRouting,
    tuplets: emptyTupletGroupState(),
    beamOverrides: emptyBeamOverrideState(),
    crossStaffBeams: emptyCrossStaffBeamState(),
    crossStaffPlacements: emptyCrossStaffPlacementState(),
  };
}

function noteEntity(
  noteId: string,
  opts?: {
    staffIndex?: 0 | 1;
    instrument?: typeof PIANO | typeof HARP;
    measureId?: typeof M0;
  }
): FullScoreEntityRef {
  const instrument = opts?.instrument ?? PIANO;
  const staff =
    opts?.staffIndex === 1 ? lowerStaff("piano") : upperStaff("piano");
  const catalog = instrumentCatalog("piano");
  const voiceId =
    catalog.voices.find(
      (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staff)
    )?.id ?? voiceForStaff(instrument, staff, 1);
  return {
    type: "note",
    noteId: asNoteId(noteId),
    instrumentId: instrument,
    staffId: staff,
    voiceId,
    measureId: opts?.measureId ?? M0,
    systemId: SYS_A,
  };
}

function makeHooks(initial: {
  tracks: Tracks;
  document: ReturnType<typeof buildDocumentWithRouting>;
}): FullScoreEditStoreHooks & {
  getState: () => {
    tracks: Tracks;
    document: ReturnType<typeof buildDocumentWithRouting>;
  };
  historyCount: () => number;
} {
  let tracks = initial.tracks;
  let document = initial.document;
  let history = 0;
  return {
    getTracks: () => tracks,
    getScoreEvents: () => EMPTY_SCORE_EVENTS,
    getDocument: () => document as never,
    pushHistory: () => {
      history += 1;
    },
    setScoreState: (patch) => {
      tracks = patch.tracks;
      document = patch.orchestralDocument as never;
    },
    runValidation: () => undefined,
    getState: () => ({ tracks, document }),
    historyCount: () => history,
  };
}

function tripletEighthNotes(ids: [string, string, string]) {
  const tracks = emptyTracks();
  const dur = 1 / 3;
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: dur,
      velocity: 80,
      time: 0,
      instrument: "piano",
      writtenDuration: "8",
    }),
    createNote({
      id: ids[1],
      pitch: "D4",
      duration: dur,
      velocity: 80,
      time: dur,
      instrument: "piano",
      writtenDuration: "8",
    }),
    createNote({
      id: ids[2],
      pitch: "E4",
      duration: dur,
      velocity: 80,
      time: dur * 2,
      instrument: "piano",
      writtenDuration: "8",
    })
  );
  return tracks;
}

function beamableEighthNotes(ids: [string, string], times: [number, number]) {
  const tracks = emptyTracks();
  tracks.strings.push(
    createNote({
      id: ids[0],
      pitch: "C4",
      duration: 0.5,
      velocity: 80,
      time: times[0],
      instrument: "piano",
      writtenDuration: "8",
    }),
    createNote({
      id: ids[1],
      pitch: "D4",
      duration: 0.5,
      velocity: 80,
      time: times[1],
      instrument: "piano",
      writtenDuration: "8",
    })
  );
  return tracks;
}

function selectNotes(ids: string[]) {
  if (ids.length === 0) return;
  selectFullScoreEntityAction(noteEntity(ids[0]!));
  for (let i = 1; i < ids.length; i += 1) {
    toggleFullScoreEntityAction(noteEntity(ids[i]!));
  }
}

function revision() {
  return asEditRevision(getCurrentPartPilotEditRevision());
}

function catalogVoice(
  document: ReturnType<typeof buildDocumentWithRouting>,
  staffId: ReturnType<typeof upperStaff>,
  ordinal: 1 | 2
) {
  return resolvePartVoiceCatalog({
    instrumentId: "piano",
    orchestralDocument: document as never,
  })!.voices.find(
    (v) => v.ordinal === ordinal && String(v.homeStaffId) === String(staffId)
  )!.id;
}

describe("Phase 3G.3 — Full Score tuplet and beam editing", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    resetFullScoreInputHistoryBridgeForTests();
    resetFullScoreTupletBeamRegistryForTests();
    setCurrentPartPilotEditRevision(0);
  });

  it("1. Full Score triplet", () => {
    const tracks = tripletEighthNotes(["t1", "t2", "t3"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("t1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("t2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("t3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["t1", "t2", "t3"]);
    const result = applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    expect(result.status).toBe("applied");
    expect(Object.keys(hooks.getState().document.tuplets?.tuplets ?? {})).toHaveLength(
      1
    );
  });

  it("2. Supported custom ratio", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "r1",
        pitch: "C4",
        duration: 0.75,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "r2",
        pitch: "D4",
        duration: 0.75,
        velocity: 80,
        time: 0.75,
        instrument: "piano",
        writtenDuration: "8",
      })
    );
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("r1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("r2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["r1", "r2"]);
    const result = applyFullScoreTupletCommandViaStore(hooks, "createRatio", {
      actualNotes: 2,
      normalNotes: 3,
    });
    expect(result.status).toBe("applied");
    const tuplet = Object.values(
      hooks.getState().document.tuplets?.tuplets ?? {}
    )[0]!;
    expect(tuplet.actualNotes).toBe(2);
    expect(tuplet.normalNotes).toBe(3);
  });

  it("3. Remove tuplet", () => {
    const tracks = tripletEighthNotes(["rm1", "rm2", "rm3"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("rm1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("rm2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("rm3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["rm1", "rm2", "rm3"]);
    applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    const result = applyFullScoreTupletCommandViaStore(hooks, "remove");
    expect(result.status).toBe("applied");
    expect(Object.keys(hooks.getState().document.tuplets?.tuplets ?? {})).toHaveLength(
      0
    );
  });

  it("4. Tuplet ratio display update", () => {
    const tracks = tripletEighthNotes(["tu1", "tu2", "tu3"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("tu1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("tu2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("tu3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["tu1", "tu2", "tu3"]);
    applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    const result = setFullScoreTupletNumberDisplayViaStore(hooks, "ratio");
    expect(result.status).toBe("applied");
    expect(
      Object.values(hooks.getState().document.tuplets?.tuplets ?? {})[0]!
        .numberDisplay
    ).toBe("ratio");
  });

  it("5. Mixed voice rejection", () => {
    const tracks = tripletEighthNotes(["mv1", "mv2", "mv3"]);
    const staff = upperStaff();
    const baseDocument = buildDocumentWithRouting([]);
    const document = buildDocumentWithRouting([
      routingEntry("mv1", staff, catalogVoice(baseDocument, staff, 1)),
      routingEntry("mv2", staff, catalogVoice(baseDocument, staff, 2)),
      routingEntry("mv3", staff, catalogVoice(baseDocument, staff, 1)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["mv1", "mv2", "mv3"]);
    const result = applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    expect(result.status).toBe("rejected");
  });

  it("6. Non-contiguous rejection", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "nc1",
        pitch: "C4",
        duration: 1 / 3,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "8",
      }),
      createNote({
        id: "nc2",
        pitch: "D4",
        duration: 1 / 3,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "8",
      })
    );
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("nc1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("nc2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["nc1", "nc2"]);
    const result = applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    expect(result.status).toBe("rejected");
  });

  it("7. Unsupported nesting rejection", () => {
    const tracks = tripletEighthNotes(["n1", "n2", "n3"]);
    const staff = upperStaff();
    const catalog = instrumentCatalog("piano");
    let document = buildDocumentWithRouting([
      routingEntry("n1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("n2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("n3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const nested = createTripletGroup({
      noteIds: ["n1", "n2", "n3"],
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting,
      voiceDefinitions: catalog.voices,
      tuplets: emptyTupletGroupState(),
      document,
      measureBeats: 4,
    });
    document = { ...document, tuplets: nested.tuplets };
    const hooks = makeHooks({ tracks, document });
    selectNotes(["n1", "n2"]);
    const result = applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    expect(result.status).toBe("rejected");
  });

  it("8. Normal beam creation", () => {
    const tracks = beamableEighthNotes(["b1", "b2"], [0, 0.5]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("b1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("b2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["b1", "b2"]);
    const result = applyFullScoreBeamOverrideCommandViaStore(hooks, "join");
    expect(result.status).toBe("applied");
    expect(
      Object.keys(hooks.getState().document.beamOverrides?.overrides ?? {})
    ).toHaveLength(1);
  });

  it("9. Beam break", () => {
    const tracks = beamableEighthNotes(["bb1", "bb2"], [0, 0.5]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("bb1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("bb2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["bb2"]);
    const result = applyFullScoreBeamOverrideCommandViaStore(hooks, "break");
    expect(result.status).toBe("applied");
  });

  it("10. Restore automatic beaming", () => {
    const tracks = beamableEighthNotes(["ra1", "ra2"], [0, 0.5]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("ra1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("ra2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["ra1", "ra2"]);
    applyFullScoreBeamOverrideCommandViaStore(hooks, "join");
    const result = applyFullScoreBeamOverrideCommandViaStore(
      hooks,
      "restoreAuto"
    );
    expect(result.status).toBe("applied");
    expect(
      Object.keys(hooks.getState().document.beamOverrides?.overrides ?? {})
    ).toHaveLength(0);
  });

  it("11. Non-beamable duration rejection", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "q1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "piano",
        writtenDuration: "q",
      }),
      createNote({
        id: "q2",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 1,
        instrument: "piano",
        writtenDuration: "q",
      })
    );
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("q1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("q2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["q1", "q2"]);
    const result = applyFullScoreBeamOverrideCommandViaStore(hooks, "join");
    expect(result.status).toBe("rejected");
  });

  it("12. Cross-staff Piano beam", () => {
    const tracks = beamableEighthNotes(["cp1", "cp2"], [0, 0.5]);
    const upper = upperStaff("piano");
    const lower = lowerStaff("piano");
    const voice = voiceForStaff(PIANO, upper);
    let document = buildDocumentWithRouting([
      routingEntry("cp1", upper, voice),
      routingEntry("cp2", upper, voice),
    ]);
    const catalog = instrumentCatalog("piano");
    const placed = placeNotesOnDisplayStaff({
      noteIds: ["cp2"],
      displayStaffId: lower,
      instrumentId: "piano",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document,
    });
    document = {
      ...document,
      crossStaffPlacements: placed.crossStaffPlacements,
    };
    const hooks = makeHooks({ tracks, document });
    selectNotes(["cp1", "cp2"]);
    const result = applyFullScoreCrossStaffBeamCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
    expect(
      Object.keys(hooks.getState().document.crossStaffBeams?.groups ?? {})
    ).toHaveLength(1);
  });

  it("13. Cross-staff Harp beam", () => {
    const tracks = emptyTracks();
    tracks.strings.push(
      createNote({
        id: "h1",
        pitch: "C5",
        duration: 0.5,
        velocity: 80,
        time: 0,
        instrument: "harp",
        writtenDuration: "8",
      }),
      createNote({
        id: "h2",
        pitch: "E4",
        duration: 0.5,
        velocity: 80,
        time: 0.5,
        instrument: "harp",
        writtenDuration: "8",
      })
    );
    const upper = upperStaff("harp");
    const lower = lowerStaff("harp");
    const voice = voiceForStaff(HARP, upper);
    let document = buildDocumentWithRouting([
      routingEntry("h1", upper, voice),
      routingEntry("h2", upper, voice),
    ]);
    const catalog = instrumentCatalog("harp");
    const placed = placeNotesOnDisplayStaff({
      noteIds: ["h2"],
      displayStaffId: lower,
      instrumentId: "harp",
      tracks,
      noteRouting: document.noteRouting,
      voiceRouting: document.voiceRouting,
      voiceDefinitions: catalog.voices,
      crossStaffPlacements: emptyCrossStaffPlacementState(),
      document: documentSlice("harp"),
    });
    document = {
      ...document,
      crossStaffPlacements: placed.crossStaffPlacements,
    };
    const hooks = makeHooks({ tracks, document });
    selectFullScoreEntityAction({
      type: "note",
      noteId: asNoteId("h1"),
      instrumentId: HARP,
      staffId: upper,
      voiceId: voice,
      measureId: M0,
      systemId: SYS_A,
    });
    toggleFullScoreEntityAction({
      type: "note",
      noteId: asNoteId("h2"),
      instrumentId: HARP,
      staffId: upper,
      voiceId: voice,
      measureId: M0,
      systemId: SYS_A,
    });
    const result = applyFullScoreCrossStaffBeamCommandViaStore(hooks, "create");
    expect(result.status).toBe("applied");
  });

  it("14. Cross-staff same-voice requirement", () => {
    const tracks = beamableEighthNotes(["cv1", "cv2"], [0, 0.5]);
    const upper = upperStaff();
    const baseDocument = buildDocumentWithRouting([]);
    const document = buildDocumentWithRouting([
      routingEntry("cv1", upper, catalogVoice(baseDocument, upper, 1)),
      routingEntry("cv2", upper, catalogVoice(baseDocument, upper, 2)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["cv1", "cv2"]);
    const result = applyFullScoreCrossStaffBeamCommandViaStore(hooks, "create");
    expect(result.status).toBe("rejected");
  });

  it("15. No automatic cross-staff generation", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/notation/crossStaffBeamCommands.ts"),
      "utf8"
    );
    expect(src).not.toMatch(
      /crossStaffBeams[\s\S]{0,200}createMeterBasedBeams/
    );
    expect(src).not.toMatch(/inferCrossStaffBeam/);
  });

  it("16. One transaction/history/revision", () => {
    const src = readFileSync(
      join(
        process.cwd(),
        "src/lib/fullScoreTupletBeam/applyFullScoreTupletBeamToStore.ts"
      ),
      "utf8"
    );
    expect(src).toMatch(/createTupletBeamCommandTransaction/);
    expect(src).toMatch(/runFullScoreTupletBeamTransaction/);
  });

  it("17. Undo/Redo exact group IDs", () => {
    const tracks = tripletEighthNotes(["u1", "u2", "u3"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("u1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("u2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("u3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const adapter = createInMemoryEditHistoryAdapter();
    const transaction = createTupletBeamCommandTransaction({
      type: CREATE_TUPLET_V1,
      version: 1,
      payload: {
        noteIds: [asNoteId("u1"), asNoteId("u2"), asNoteId("u3")],
        instrumentId: PIANO,
      },
      revision: revision(),
    });
    const execution = runFullScoreTupletBeamTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        tuplets: emptyTupletGroupState(),
      } as never,
      scoreDocument: document,
      transaction,
      historyAdapter: adapter,
    });
    expect(execution.status).toBe("applied");
    const tupletId = execution.transactionResult.changeSet.relationIds?.[0];
    expect(tupletId).toBeTruthy();
    const undone = adapter.undo(execution.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(Object.keys(undone.state.tuplets?.tuplets ?? {})).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(Object.keys(redone.state.tuplets?.tuplets ?? {})[0]).toBe(
      String(tupletId)
    );
  });

  it("18. Current Part sync", () => {
    const tracks = beamableEighthNotes(["sync1", "sync2"], [0, 0.5]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("sync1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("sync2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["sync1", "sync2"]);
    applyFullScoreBeamOverrideCommandViaStore(hooks, "join");
    expect(
      Object.keys(hooks.getState().document.beamOverrides?.overrides ?? {})
    ).toHaveLength(1);
  });

  it("19. Meter-aware automatic beaming remains intact", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/notation/voices/partVoiceVexflow.ts"),
      "utf8"
    );
    expect(src).toContain("createMeterBasedBeams");
    expect(src).toContain("coveredByHigherPrecedence");
  });

  it("20. Tuplet measure duration remains valid", () => {
    const tracks = tripletEighthNotes(["md1", "md2", "md3"]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("md1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("md2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("md3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["md1", "md2", "md3"]);
    applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    const tuplet = Object.values(
      hooks.getState().document.tuplets?.tuplets ?? {}
    )[0]!;
    expect(validateTupletRenderDuration(tuplet, 1)).toBeNull();
  });

  it("21. Multi-system invalidation where required", () => {
    const tracks = beamableEighthNotes(["inv1", "inv2"], [0, 0.5]);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("inv1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("inv2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const transaction = createTupletBeamCommandTransaction({
      type: CREATE_BEAM_GROUP_V1,
      version: 1,
      payload: {
        noteIds: [asNoteId("inv1"), asNoteId("inv2")],
        instrumentId: PIANO,
      },
      revision: revision(),
    });
    const execution = runFullScoreTupletBeamTransaction({
      snapshot: {
        tracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeline: document.timeline,
        noteRouting: document.noteRouting,
        voiceRouting: document.voiceRouting,
        beamOverrides: emptyBeamOverrideState(),
      } as never,
      scoreDocument: document,
      transaction,
      historyAdapter: createInMemoryEditHistoryAdapter(),
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        systemsByMeasureId: {},
        relationSpans: {},
      },
    });
    expect(execution.status).toBe("applied");
    expect(execution.transactionResult.changeSet.noteIds?.length).toBeGreaterThan(
      0
    );
    expect(execution.transactionResult.changeSet.instrumentIds).toContain(
      String(PIANO)
    );
  });

  it("22. No note pitch/onset/staff/voice mutation", () => {
    const tracks = tripletEighthNotes(["nm1", "nm2", "nm3"]);
    const before = JSON.stringify(tracks);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("nm1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("nm2", staff, voiceForStaff(PIANO, staff)),
      routingEntry("nm3", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["nm1", "nm2", "nm3"]);
    applyFullScoreTupletCommandViaStore(hooks, "createTriplet");
    expect(JSON.stringify(hooks.getState().tracks)).toBe(before);
  });

  it("23. No playback/MIDI changes", () => {
    const tracks = beamableEighthNotes(["midi1", "midi2"], [0, 0.5]);
    const velocities = tracks.strings.map((n) => n.velocity);
    const staff = upperStaff();
    const document = buildDocumentWithRouting([
      routingEntry("midi1", staff, voiceForStaff(PIANO, staff)),
      routingEntry("midi2", staff, voiceForStaff(PIANO, staff)),
    ]);
    const hooks = makeHooks({ tracks, document });
    selectNotes(["midi1", "midi2"]);
    applyFullScoreBeamOverrideCommandViaStore(hooks, "join");
    expect(hooks.getState().tracks.strings.map((n) => n.velocity)).toEqual(
      velocities
    );
  });

  it("allowlist and shortcuts surface", () => {
    expect(FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST).toEqual([
      CREATE_TUPLET_V1,
      UPDATE_TUPLET_V1,
      REMOVE_TUPLET_V1,
      CREATE_BEAM_GROUP_V1,
      BREAK_BEAM_V1,
      "REMOVE_BEAM_OVERRIDE_V1",
      RESTORE_AUTOMATIC_BEAMING_V1,
      CREATE_CROSS_STAFF_BEAM_V1,
      "REMOVE_CROSS_STAFF_BEAM_V1",
    ]);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    for (const cmd of FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
    expect(isFullScoreBlockedScoreShortcutAction("createTriplet")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("beamJoin")).toBe(false);
    expect(canCommitFullScoreInspectorRhythmicEdit("full", "tuplet-bracket")).toBe(
      true
    );
    expect(
      shouldRouteFullScoreTupletBeamShortcut({
        action: "createTriplet",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: false,
        hasNoteOrRelationSelection: true,
        inputMode: "navigate",
        tupletShortcutsEnabled: true,
        beamShortcutsEnabled: true,
        crossStaffBeamShortcutsEnabled: true,
      })
    ).toBe(true);
  });
});
