/**
 * Phase 4.8 gate — Pitched and unpitched percussion mapping.
 *
 * Run: npx vitest run src/lib/instrumentTopology/__tests__/phase48PitchedUnpitchedPercussionMapping.test.ts
 */

import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ADD_INSTRUMENT_CHANGE_V1,
  CREATE_PERCUSSION_MAP_V1,
  UPDATE_PERCUSSION_MAP_V1,
  REMOVE_PERCUSSION_MAP_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  TOPOLOGY_COMMAND_TYPES,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asPercussionMapId,
  asPercussionSoundId,
  asCanonicalInstrumentId,
  assertNoForbiddenPercussionPersistence,
  buildDefaultPitchedPercussionMap,
  buildDefaultUnpitchedPercussionMap,
  buildMultiLinePercussionMap,
  createAddRemoveInstrumentRegistry,
  listPercussionMaps,
  resolvePercussionInstrumentChangeText,
  resolvePercussionNotationProjection,
  type CreatePercussionMapPayloadV1,
  type PercussionMap,
  type ScoreTopologySnapshot,
} from "@/lib/instrumentTopology";
import { migrateOrchestralTopologyFields as migrateTopology } from "@/lib/fullScoreTopology/migrateOrchestralTopology";
import { setCurrentPartPilotEditRevision } from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { resetFullScoreTopologyRegistryForTests } from "@/lib/editing/commandBus/fullScoreTopologyAdapter";
import { FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST } from "@/lib/editing/commandBus/policy";

function seedInstrument(
  id: string,
  templateKey: string,
  scoreOrder: number,
  staffIds: string[],
  extras?: Partial<InstrumentDefinition>
): { instrument: InstrumentDefinition; staves: StaffDefinition[] } {
  const catalog = getCanonicalInstrument(templateKey);
  const instrument: InstrumentDefinition = {
    id: asInstrumentId(id),
    templateKey,
    displayName: extras?.displayName ?? catalog?.label ?? templateKey,
    shortName: extras?.shortName ?? catalog?.shortName ?? templateKey.slice(0, 3),
    family: "percussion",
    scoreOrder,
    staffTemplates: staffIds.map((_, i) => ({
      staffIndex: i,
      defaultClef: "percussion" as const,
      role: "main" as const,
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
    ...extras,
  };
  const staves = staffIds.map((sid, i) => ({
    id: asStaffId(sid),
    instrumentId: instrument.id,
    staffIndex: i,
    defaultClef: "percussion" as const,
    visible: true,
    showEmptyStaff: true,
  }));
  return { instrument, staves };
}

function percussionTopology(): ScoreTopologySnapshot {
  const snare = seedInstrument("inst-snare", "snare", 10, ["staff-snare"]);
  const bd = seedInstrument("inst-bd", "bass_drum", 20, ["staff-bd"]);
  const cym = seedInstrument("inst-cym", "cymbal", 30, ["staff-cym"]);
  const tri = seedInstrument("inst-tri", "triangle", 40, ["staff-tri"]);
  const timp = seedInstrument("inst-timp", "timpani", 50, ["staff-timp"]);
  const glock = seedInstrument(
    "inst-glock",
    "tubular_bells",
    60,
    ["staff-glock"],
    { displayName: "Glockenspiel", shortName: "Glock." }
  );
  const multi = seedInstrument("inst-perc", "snare", 70, ["staff-perc"], {
    displayName: "Percussion",
    shortName: "Perc.",
  });
  return {
    instruments: [
      snare.instrument,
      bd.instrument,
      cym.instrument,
      tri.instrument,
      timp.instrument,
      glock.instrument,
      multi.instrument,
    ],
    staves: [
      ...snare.staves,
      ...bd.staves,
      ...cym.staves,
      ...tri.staves,
      ...timp.staves,
      ...glock.staves,
      ...multi.staves,
    ],
    groups: [],
    staffTrackMappings: [],
    percussionMaps: [],
    instrumentDoublings: [],
    instrumentChanges: [],
  };
}

function percNote(
  id: string,
  instrument: string,
  pitch: string,
  time: number,
  extra?: Partial<Note>
): Note {
  return createNote({
    id,
    pitch,
    duration: 1,
    velocity: 80,
    time,
    instrument,
    ...extra,
  });
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    scoreTopology: percussionTopology(),
    tracks: {
      ...emptyTracks(),
      percussion: [
        percNote("n-snare-1", "inst-snare", "perc:snare", 0),
        percNote("n-bd-1", "inst-bd", "perc:bd", 0),
        percNote("n-cym-1", "inst-cym", "perc:cym", 0),
        percNote("n-tri-1", "inst-tri", "perc:tri", 0),
        percNote("n-timp-1", "inst-timp", "C3", 0),
        percNote("n-glock-1", "inst-glock", "C5", 0),
        percNote("n-multi-1", "inst-perc", "perc:a", 0),
        percNote("n-multi-2", "inst-perc", "perc:b", 1),
      ],
    },
    scoreEvents: { ...EMPTY_SCORE_EVENTS },
    noteRouting: emptyNoteRoutingState(),
    timeline: {
      measures: [
        { id: asMeasureId("m1"), order: 0, implicit: false },
        { id: asMeasureId("m2"), order: 1, implicit: false },
      ],
    },
    ...overrides,
  };
}

describe("Phase 4.8 — Pitched and unpitched percussion mapping", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    resetFullScoreTopologyRegistryForTests();
    setCurrentPartPilotEditRevision(0);
    adapter = createInMemoryEditHistoryAdapter();
  });

  function runCommand(input: {
    state: CommandBusHistoryState;
    type: string;
    payload: unknown;
  }) {
    const revision = asEditRevision(Number(input.state.editRevision));
    const idFactory = createSequentialEditingIdFactory({
      prefix: "p48",
      start: 1,
    });
    const topology = input.state.scoreTopology ?? percussionTopology();
    const context = createEditCommandContext({
      surface: "headless",
      currentRevision: revision,
      readOnly: false,
      idFactory,
      scoreDocument: {
        instruments: topology.instruments,
        staves: topology.staves,
        groups: topology.groups,
        staffTrackMappings: topology.staffTrackMappings,
        percussionMaps: topology.percussionMaps,
        instrumentDoublings: topology.instrumentDoublings,
        instrumentChanges: topology.instrumentChanges,
      },
    });
    const command = createEditCommandEnvelope({
      id: idFactory.nextCommandId(),
      type: input.type,
      version: 1,
      source: "system",
      payload: input.payload,
      expectedRevision: revision,
    });
    return executeEditTransactionWithHistory({
      currentState: input.state,
      transaction: createEditTransaction({
        id: idFactory.nextTransactionId(),
        commands: [command],
      }),
      context,
      registry: createAddRemoveInstrumentRegistry(),
      historyAdapter: adapter,
    });
  }

  function createMap(
    state: CommandBusHistoryState,
    payload: CreatePercussionMapPayloadV1
  ) {
    return runCommand({
      state,
      type: CREATE_PERCUSSION_MAP_V1,
      payload,
    });
  }

  it("1. Snare on single-line staff", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare Drum",
      shortName: "S.D.",
      notehead: "normal",
    });
    expect(map.staffLineCount).toBe(1);
    expect(map.sounds[0]!.pitched).toBe(false);
    expect(map.sounds[0]!.display.staffLine).toBe(0);
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: map.staffLineCount,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    const stored = listPercussionMaps(created.state.scoreTopology!)[0]!;
    expect(stored.staffLineCount).toBe(1);
    expect(stored.sounds[0]!.name).toBe("Snare Drum");
  });

  it("2. Bass drum", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-bd",
      name: "Bass Drum",
      shortName: "B.D.",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    const sound = listPercussionMaps(created.state.scoreTopology!)[0]!.sounds[0]!;
    expect(sound.name).toBe("Bass Drum");
    expect(sound.pitched).toBe(false);
  });

  it("3. Cymbal x-notehead", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-cym",
      name: "Cymbal",
      shortName: "Cym.",
      notehead: "x",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    expect(
      listPercussionMaps(created.state.scoreTopology!)[0]!.sounds[0]!.display
        .notehead
    ).toBe("x");
  });

  it("4. Triangle", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-tri",
      name: "Triangle",
      shortName: "Tri.",
      notehead: "triangle",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    const proj = resolvePercussionNotationProjection({
      note: {
        pitch: "perc:tri",
        percussionSoundId: map.sounds[0]!.id,
      },
      map,
    })!;
    expect(proj.notehead).toBe("triangle");
    expect(proj.pitched).toBe(false);
    expect(proj.canonicalPitch).toBeNull();
  });

  it("5. Timpani as pitched percussion", () => {
    const map = buildDefaultPitchedPercussionMap({
      instrumentId: "inst-timp",
      name: "Timpani",
      shortName: "Timp.",
    });
    expect(map.staffLineCount).toBe(5);
    expect(map.sounds[0]!.pitched).toBe(true);
    expect(map.sounds[0]!.display.staffLine).toBeUndefined();
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: map.staffLineCount,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    const proj = resolvePercussionNotationProjection({
      note: {
        pitch: "C3",
        percussionSoundId: map.sounds[0]!.id,
      },
      map,
    })!;
    expect(proj.pitched).toBe(true);
    expect(proj.canonicalPitch).toBe("C3");
    expect(proj.staffLine).toBeNull();
  });

  it("6. Glockenspiel as pitched percussion", () => {
    const map = buildDefaultPitchedPercussionMap({
      instrumentId: "inst-glock",
      name: "Glockenspiel",
      shortName: "Glock.",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 5,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    const proj = resolvePercussionNotationProjection({
      note: {
        pitch: "E5",
        percussionSoundId: map.sounds[0]!.id,
      },
      map,
    })!;
    expect(proj.pitched).toBe(true);
    expect(proj.canonicalPitch).toBe("E5");
    expect(proj.noMidiMapping).toBe(true);
  });

  it("7. Multi-line percussion map", () => {
    const map = buildMultiLinePercussionMap({
      instrumentId: "inst-perc",
      staffLineCount: 5,
      sounds: [
        { name: "Bass Drum", shortName: "BD", staffLine: 0 },
        { name: "Snare", shortName: "SD", staffLine: 2 },
        { name: "Cymbal", shortName: "Cym", staffLine: 4, notehead: "x" },
      ],
    });
    expect(map.staffLineCount).toBe(5);
    expect(map.sounds).toHaveLength(3);
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: map.staffLineCount,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    expect(listPercussionMaps(created.state.scoreTopology!)[0]!.sounds).toHaveLength(
      3
    );
  });

  it("8. Multiple sounds on one staff", () => {
    const map = buildMultiLinePercussionMap({
      instrumentId: "inst-perc",
      staffLineCount: 5,
      sounds: [
        { id: "ps:perc:bd", name: "Bass Drum", staffLine: 0 },
        { id: "ps:perc:sd", name: "Snare", staffLine: 2 },
      ],
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 5,
      sounds: map.sounds,
    });
    const withSounds = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-multi-1"],
        percussionSoundId: asPercussionSoundId("ps:perc:bd"),
        percussionMapId: map.id,
      },
    });
    const second = runCommand({
      state: withSounds.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-multi-2"],
        percussionSoundId: asPercussionSoundId("ps:perc:sd"),
        percussionMapId: map.id,
      },
    });
    expect(second.status).toBe("applied");
    const n1 = second.state.tracks.percussion.find((n) => n.id === "n-multi-1")!;
    const n2 = second.state.tracks.percussion.find((n) => n.id === "n-multi-2")!;
    expect(String(n1.percussionSoundId)).toBe("ps:perc:bd");
    expect(String(n2.percussionSoundId)).toBe("ps:perc:sd");
    const p1 = resolvePercussionNotationProjection({ note: n1, map })!;
    const p2 = resolvePercussionNotationProjection({ note: n2, map })!;
    expect(p1.staffLine).toBe(0);
    expect(p2.staffLine).toBe(2);
  });

  it("9. Sound selection command", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    const set = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-snare-1"],
        percussionSoundId: map.sounds[0]!.id,
        percussionMapId: map.id,
      },
    });
    expect(set.status).toBe("applied");
    expect(
      String(
        set.state.tracks.percussion.find((n) => n.id === "n-snare-1")!
          .percussionSoundId
      )
    ).toBe(String(map.sounds[0]!.id));
  });

  it("10. Notehead override", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
      notehead: "normal",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    const withSound = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-snare-1"],
        percussionSoundId: map.sounds[0]!.id,
        percussionMapId: map.id,
      },
    });
    const override = runCommand({
      state: withSound.state,
      type: SET_PERCUSSION_NOTEHEAD_V1,
      payload: {
        noteIds: ["n-snare-1"],
        notehead: "x",
      },
    });
    expect(override.status).toBe("applied");
    const note = override.state.tracks.percussion.find(
      (n) => n.id === "n-snare-1"
    )!;
    expect(note.percussionNotehead).toBe("x");
    const proj = resolvePercussionNotationProjection({ note, map })!;
    expect(proj.notehead).toBe("x");
  });

  it("11. Invalid staff line rejection", () => {
    const rejected = createMap(makeState(), {
      id: asPercussionMapId("pm:bad-line"),
      instrumentId: asInstrumentId("inst-snare"),
      staffLineCount: 1,
      sounds: [
        {
          id: asPercussionSoundId("ps:bad"),
          instrumentId: asInstrumentId("inst-snare"),
          name: "Bad",
          pitched: false,
          display: { staffLine: 5, notehead: "normal" },
        },
      ],
    });
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_STAFF_LINE_INVALID
      )
    ).toBe(true);
  });

  it("12. Duplicate sound ID rejection", () => {
    const sound = {
      id: asPercussionSoundId("ps:dup"),
      instrumentId: asInstrumentId("inst-snare"),
      name: "A",
      pitched: false as const,
      display: { staffLine: 0, notehead: "normal" as const },
    };
    const rejected = createMap(makeState(), {
      id: asPercussionMapId("pm:dup"),
      instrumentId: asInstrumentId("inst-snare"),
      staffLineCount: 1,
      sounds: [sound, { ...sound, name: "B" }],
    });
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PERCUSSION_DUPLICATE_SOUND
      )
    ).toBe(true);
  });

  it("13. Removed sound cleanup", () => {
    const map = buildMultiLinePercussionMap({
      instrumentId: "inst-perc",
      staffLineCount: 5,
      sounds: [
        { id: "ps:perc:keep", name: "Keep", staffLine: 0 },
        { id: "ps:perc:drop", name: "Drop", staffLine: 2 },
      ],
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 5,
      sounds: map.sounds,
    });
    const withSound = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-multi-1"],
        percussionSoundId: asPercussionSoundId("ps:perc:drop"),
        percussionMapId: map.id,
      },
    });
    const updated = runCommand({
      state: withSound.state,
      type: UPDATE_PERCUSSION_MAP_V1,
      payload: {
        percussionMapId: map.id,
        sounds: [map.sounds[0]!],
        soundRemovalPolicy: "clearReferences",
      },
    });
    expect(updated.status).toBe("applied");
    expect(
      updated.state.tracks.percussion.find((n) => n.id === "n-multi-1")!
        .percussionSoundId
    ).toBeUndefined();
    expect(
      listPercussionMaps(updated.state.scoreTopology!)[0]!.sounds
    ).toHaveLength(1);
  });

  it("14. Instrument change between percussion sounds", () => {
    const snareMap = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare Drum",
      shortName: "S.D.",
    });
    const triMap = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-tri",
      name: "Triangle",
      shortName: "Tri.",
      notehead: "triangle",
    });
    let state = createMap(makeState(), {
      id: snareMap.id,
      instrumentId: snareMap.instrumentId,
      staffLineCount: 1,
      sounds: snareMap.sounds,
    }).state;
    state = createMap(state, {
      id: triMap.id,
      instrumentId: triMap.instrumentId,
      staffLineCount: 1,
      sounds: triMap.sounds,
    }).state;

    const doubled = runCommand({
      state,
      type: SET_INSTRUMENT_DOUBLING_V1,
      payload: {
        instrumentId: asInstrumentId("inst-snare"),
        availableRegistryInstrumentIds: [
          asCanonicalInstrumentId("snare"),
          asCanonicalInstrumentId("triangle"),
        ],
        primaryRegistryInstrumentId: asCanonicalInstrumentId("snare"),
      },
    });
    expect(doubled.status).toBe("applied");

    const changeText = resolvePercussionInstrumentChangeText({
      toSound: triMap.sounds[0]!,
      fromSound: snareMap.sounds[0]!,
    });
    expect(changeText).toBe("S.D. to Tri.");

    const changed = runCommand({
      state: doubled.state,
      type: ADD_INSTRUMENT_CHANGE_V1,
      payload: {
        instrumentId: asInstrumentId("inst-snare"),
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
        toRegistryInstrumentId: asCanonicalInstrumentId("triangle"),
        displayText: changeText!,
        displayPolicy: { label: changeText! },
      },
    });
    expect(changed.status).toBe("applied");
    const ev = changed.state.scoreTopology!.instrumentChanges![0]!;
    expect(ev.displayText).toBe("S.D. to Tri.");
    expect(ev.displayPolicy?.label).toBe("S.D. to Tri.");
  });

  it("15. No rendered y persistence", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    const proj = resolvePercussionNotationProjection({
      note: {
        pitch: "perc:snare",
        percussionSoundId: map.sounds[0]!.id,
      },
      map,
    })!;
    expect(proj.noRenderedY).toBe(true);
    expect(assertNoForbiddenPercussionPersistence(created.state.scoreTopology)).toBe(
      true
    );
    expect(assertNoForbiddenPercussionPersistence(proj)).toBe(true);
    const json = JSON.stringify(created.state.scoreTopology!.percussionMaps);
    expect(json).not.toMatch(/renderedY|yCoordinate|glyphId|svgPath/i);
  });

  it("16. No MIDI behavior", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    const proj = resolvePercussionNotationProjection({
      note: {
        pitch: "perc:snare",
        percussionSoundId: map.sounds[0]!.id,
      },
      map,
    })!;
    expect(proj.noMidiMapping).toBe(true);
    const json = JSON.stringify({
      maps: created.state.scoreTopology!.percussionMaps,
      note: created.state.tracks.percussion[0],
      proj,
    });
    expect(json).not.toMatch(/midiNote|midiNumber|sampleName/i);
    const root = join(process.cwd(), "src/lib/instrumentTopology");
    for (const file of [
      "percussionMapTypes.ts",
      "resolvePercussionMap.ts",
      "planPercussionMap.ts",
      "percussionMapCommands.ts",
    ]) {
      const src = readFileSync(join(root, file), "utf8");
      expect(src).not.toMatch(/General MIDI|GM drum|sample library|Tone\.js/i);
    }
  });

  it("17. One transaction/history/revision", () => {
    const state = makeState();
    const beforeRev = Number(state.editRevision);
    const beforeEntries = adapter.getEntries().length;
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const created = createMap(state, {
      id: asPercussionMapId("pm:tx"),
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    expect(created.status).toBe("applied");
    expect(Number(created.state.editRevision)).toBe(beforeRev + 1);
    expect(adapter.getEntries().length - beforeEntries).toBe(1);
  });

  it("18. Undo/Redo exact IDs", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      mapId: "pm:undo-snare",
      soundId: "ps:undo-snare",
      name: "Snare",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    expect(String(listPercussionMaps(created.state.scoreTopology!)[0]!.id)).toBe(
      "pm:undo-snare"
    );
    const undone = adapter.undo(created.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(listPercussionMaps(undone.state.scoreTopology ?? {})).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(String(listPercussionMaps(redone.state.scoreTopology!)[0]!.id)).toBe(
      "pm:undo-snare"
    );
    expect(
      String(listPercussionMaps(redone.state.scoreTopology!)[0]!.sounds[0]!.id)
    ).toBe("ps:undo-snare");
  });

  it("19. Full Score/Current Part synchronization", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    const set = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-snare-1"],
        percussionSoundId: map.sounds[0]!.id,
        percussionMapId: map.id,
      },
    });
    // Same canonical tracks + topology — Full Score and Current Part share them.
    const note = set.state.tracks.percussion.find((n) => n.id === "n-snare-1")!;
    expect(String(note.percussionSoundId)).toBe(String(map.sounds[0]!.id));
    expect(listPercussionMaps(set.state.scoreTopology!)).toHaveLength(1);
    expect(note.id).toBe("n-snare-1");
  });

  it("20. Save/load", () => {
    const map = buildMultiLinePercussionMap({
      instrumentId: "inst-perc",
      mapId: "pm:persist",
      staffLineCount: 5,
      sounds: [
        { id: "ps:persist:a", name: "A", staffLine: 0 },
        { id: "ps:persist:b", name: "B", staffLine: 3, notehead: "x" },
      ],
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 5,
      sounds: map.sounds,
    });
    const serialized = JSON.stringify({
      percussionMaps: created.state.scoreTopology!.percussionMaps,
    });
    const loaded = JSON.parse(serialized) as { percussionMaps: PercussionMap[] };
    expect(String(loaded.percussionMaps[0]!.id)).toBe("pm:persist");
    expect(loaded.percussionMaps[0]!.sounds).toHaveLength(2);
    expect(assertNoForbiddenPercussionPersistence(loaded)).toBe(true);
  });

  it("21. Migration idempotence", () => {
    const once = migrateTopology({ percussionMaps: undefined } as never);
    const twice = migrateTopology(once);
    expect(twice.percussionMaps).toEqual([]);
    expect(twice.percussionMaps).toEqual(once.percussionMaps);
  });

  it("allowlist length is 36", () => {
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toHaveLength(36);
    expect(TOPOLOGY_COMMAND_TYPES).toHaveLength(36);
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toContain(
      CREATE_PERCUSSION_MAP_V1
    );
    expect(FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST).toContain(
      SET_PERCUSSION_NOTEHEAD_V1
    );
  });

  it("REMOVE_PERCUSSION_MAP clears note refs", () => {
    const map = buildDefaultUnpitchedPercussionMap({
      instrumentId: "inst-snare",
      name: "Snare",
    });
    const created = createMap(makeState(), {
      id: map.id,
      instrumentId: map.instrumentId,
      staffLineCount: 1,
      sounds: map.sounds,
    });
    const withSound = runCommand({
      state: created.state,
      type: SET_PERCUSSION_SOUND_V1,
      payload: {
        noteIds: ["n-snare-1"],
        percussionSoundId: map.sounds[0]!.id,
        percussionMapId: map.id,
      },
    });
    const removed = runCommand({
      state: withSound.state,
      type: REMOVE_PERCUSSION_MAP_V1,
      payload: {
        percussionMapId: map.id,
        soundRemovalPolicy: "clearReferences",
      },
    });
    expect(removed.status).toBe("applied");
    expect(listPercussionMaps(removed.state.scoreTopology!)).toHaveLength(0);
    expect(
      removed.state.tracks.percussion.find((n) => n.id === "n-snare-1")!
        .percussionSoundId
    ).toBeUndefined();
  });
});
