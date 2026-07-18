/**
 * Phase 3I.5 — Canonical clef change event editing.
 * No staff-identity mutation. No stored-pitch mutation. No Phase 3I.6.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  isFullScoreSurfaceMutationAllowed,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asScoreEventId,
  asStaffId,
  type ClefType,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  ADD_CLEF_CHANGE_V1,
  REMOVE_CLEF_CHANGE_V1,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  UPDATE_CLEF_CHANGE_V1,
  createClefRegistry,
  effectiveClefForStaffAt,
  planAddClefChange,
  type AddClefChangePayloadV1,
  type UpdateClefChangePayloadV1,
} from "@/lib/scoreEventEditing";
import { resolveStaffDefaultClef } from "@/lib/instrumentTopology/resolveClefPolicy";
import {
  asCanonicalInstrumentId,
  asInstrumentChangeEventId,
} from "@/lib/instrumentTopology";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");
const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function staff(
  id: string,
  instrumentId: string,
  staffIndex: number,
  defaultClef: ClefType
): StaffDefinition {
  return {
    id: asStaffId(id),
    instrumentId: asInstrumentId(instrumentId),
    staffIndex,
    defaultClef,
    visible: true,
    showEmptyStaff: true,
  };
}

function instrument(
  id: string,
  templateKey: string,
  family: InstrumentDefinition["family"],
  scoreOrder: number,
  clefs: ClefType[]
): InstrumentDefinition {
  return {
    id: asInstrumentId(id),
    templateKey,
    displayName: templateKey,
    shortName: templateKey.slice(0, 3),
    family,
    scoreOrder,
    staffTemplates: clefs.map((defaultClef, staffIndex) => ({
      staffIndex,
      defaultClef,
      role: staffIndex === 0 ? "main" : "main",
    })),
    supportsDivisi: false,
    supportsMultipleVoices: true,
    visible: true,
    legacyTrackId: templateKey,
  };
}

function baseTopology() {
  const piano = instrument("inst-piano", "piano", "keyboard", 10, [
    "treble",
    "bass",
  ]);
  const harp = instrument("inst-harp", "harp", "strings", 20, ["treble", "bass"]);
  const viola = instrument("inst-vla", "viola", "strings", 30, ["alto"]);
  const cello = instrument("inst-vc", "cello", "strings", 40, ["bass"]);
  const bassoon = instrument("inst-bn", "bassoon", "woodwinds", 50, ["bass"]);
  const perc = instrument("inst-perc", "percussion", "percussion", 60, [
    "percussion",
  ]);
  const flute = instrument("inst-fl", "flute", "woodwinds", 5, ["treble"]);

  const staves: StaffDefinition[] = [
    staff("staff-pno-upper", "inst-piano", 0, "treble"),
    staff("staff-pno-lower", "inst-piano", 1, "bass"),
    staff("staff-hp-upper", "inst-harp", 0, "treble"),
    staff("staff-hp-lower", "inst-harp", 1, "bass"),
    staff("staff-vla", "inst-vla", 0, "alto"),
    staff("staff-vc", "inst-vc", 0, "bass"),
    staff("staff-bn", "inst-bn", 0, "bass"),
    staff("staff-perc", "inst-perc", 0, "percussion"),
    staff("staff-fl", "inst-fl", 0, "treble"),
    {
      ...staff("staff-fl-ossia", "inst-fl", 1, "treble"),
      // auxiliary/ossia sibling
    },
  ];

  return {
    instruments: [flute, piano, harp, viola, cello, bassoon, perc],
    staves,
    groups: [],
    staffTrackMappings: [],
    instrumentChanges: [] as InstrumentChangeEvent[],
  };
}

function baseTimeline() {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M1,
        order: 1,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M2,
        order: 2,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const tracks = emptyTracks();
  tracks.strings = [
    createNote({
      id: "n0",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "Viola",
    }),
  ];
  return {
    ...empty,
    timeline: baseTimeline(),
    scoreTopology: baseTopology(),
    tracks,
    noteRouting: emptyNoteRoutingState(),
    voiceRouting: emptyVoiceRoutingState(),
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      clefEvents: [],
    },
    ...overrides,
  };
}

function clefPayload(
  partial: Partial<AddClefChangePayloadV1> &
    Pick<AddClefChangePayloadV1, "staffId" | "instrumentId" | "clef">
): AddClefChangePayloadV1 {
  return {
    measureId: M0,
    position: { numerator: 0, denominator: 1 },
    ...partial,
  };
}

function runCommand(
  state: CommandBusHistoryState,
  type: string,
  payload: unknown,
  adapter: EditHistoryAdapter
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i5",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-${type}-${revision}`),
    commands: [command],
  });
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory,
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: tx,
    context,
    registry: createClefRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.5 — Canonical clef change event editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Add treble clef", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "treble",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("treble");
    expect(result.state.scoreEvents.clefEvents[0]!.staffId).toBe("staff-fl");
  });

  it("2. Add bass clef", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vc"),
        staffId: asStaffId("staff-vc"),
        clef: "bass",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("bass");
  });

  it("3. Add alto clef", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vla"),
        staffId: asStaffId("staff-vla"),
        clef: "alto",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("alto");
  });

  it("4. Add tenor clef", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vc"),
        staffId: asStaffId("staff-vc"),
        clef: "tenor",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("tenor");
  });

  it("5. Mid-measure clef", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        measureId: M1,
        position: { numerator: 1, denominator: 4 },
        clef: "bass",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.clefEvents[0]!;
    expect(event.position.measureId).toBe("m1");
    expect(event.position.beat).toBe(1);
  });

  it("6. Update preserving event ID", () => {
    const added = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "treble",
      }),
      adapter
    );
    expect(added.status).toBe("applied");
    const eventId = added.state.scoreEvents.clefEvents[0]!.id;
    const updated = runCommand(
      added.state,
      UPDATE_CLEF_CHANGE_V1,
      {
        eventId: asScoreEventId(eventId),
        clef: "bass",
      } satisfies UpdateClefChangePayloadV1,
      adapter
    );
    expect(updated.status).toBe("applied");
    expect(updated.state.scoreEvents.clefEvents[0]!.id).toBe(eventId);
    expect(updated.state.scoreEvents.clefEvents[0]!.clef).toBe("bass");
  });

  it("7. Remove restores default/previous clef", () => {
    const first = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "treble",
      }),
      adapter
    );
    const second = runCommand(
      first.state,
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        measureId: M1,
        clef: "bass",
      }),
      adapter
    );
    const bassId = second.state.scoreEvents.clefEvents.find(
      (e) => e.clef === "bass"
    )!.id;
    const removed = runCommand(
      second.state,
      REMOVE_CLEF_CHANGE_V1,
      { eventId: asScoreEventId(bassId) },
      adapter
    );
    expect(removed.status).toBe("applied");
    const effective = effectiveClefForStaffAt(
      removed.state.scoreEvents.clefEvents,
      "staff-fl",
      1,
      0,
      "treble"
    );
    expect(effective.clef).toBe("treble");
    expect(effective.fromDefault).toBe(false);
  });

  it("8. Piano upper/lower independence", () => {
    const upper = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-piano"),
        staffId: asStaffId("staff-pno-upper"),
        clef: "bass",
      }),
      adapter
    );
    expect(upper.status).toBe("applied");
    const lower = runCommand(
      upper.state,
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-piano"),
        staffId: asStaffId("staff-pno-lower"),
        clef: "treble",
      }),
      adapter
    );
    expect(lower.status).toBe("applied");
    expect(
      effectiveClefForStaffAt(
        lower.state.scoreEvents.clefEvents,
        "staff-pno-upper",
        0
      ).clef
    ).toBe("bass");
    expect(
      effectiveClefForStaffAt(
        lower.state.scoreEvents.clefEvents,
        "staff-pno-lower",
        0
      ).clef
    ).toBe("treble");
  });

  it("9. Harp upper/lower independence", () => {
    const upper = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-harp"),
        staffId: asStaffId("staff-hp-upper"),
        clef: "bass",
      }),
      adapter
    );
    const lower = runCommand(
      upper.state,
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-harp"),
        staffId: asStaffId("staff-hp-lower"),
        clef: "treble",
      }),
      adapter
    );
    expect(lower.status).toBe("applied");
    expect(
      lower.state.scoreEvents.clefEvents.filter(
        (e) => e.staffId === "staff-hp-upper"
      )
    ).toHaveLength(1);
    expect(
      lower.state.scoreEvents.clefEvents.filter(
        (e) => e.staffId === "staff-hp-lower"
      )
    ).toHaveLength(1);
  });

  it("10. Viola compatibility", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vla"),
        staffId: asStaffId("staff-vla"),
        clef: "alto",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("alto");
  });

  it("11. Cello tenor clef", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vc"),
        staffId: asStaffId("staff-vc"),
        clef: "tenor",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.clefEvents[0]!.clef).toBe("tenor");
  });

  it("12. Percussion incompatibility rejection", () => {
    const pitchedOnPerc = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-perc"),
        staffId: asStaffId("staff-perc"),
        clef: "treble",
      }),
      adapter
    );
    expect(pitchedOnPerc.status).toBe("rejected");
    expect(
      pitchedOnPerc.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CLEF_INCOMPATIBLE
      )
    ).toBe(true);

    const percOnPitched = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "percussion",
      }),
      adapter
    );
    expect(percOnPitched.status).toBe("rejected");
  });

  it("13. Staff ownership rejection", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-vla"),
        clef: "treble",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_SCOPE_INVALID
      )
    ).toBe(true);
  });

  it("14. Note IDs unchanged", () => {
    const state = makeState();
    const ids = state.tracks.strings.map((n) => n.id);
    const result = runCommand(
      state,
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vla"),
        staffId: asStaffId("staff-vla"),
        clef: "treble",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual(ids);
  });

  it("15. Stored pitch unchanged", () => {
    const state = makeState();
    const pitches = state.tracks.strings.map((n) => n.pitch);
    const result = runCommand(
      state,
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-vla"),
        staffId: asStaffId("staff-vla"),
        clef: "treble",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch)).toEqual(pitches);
  });

  it("16. Staff/voice routing unchanged", () => {
    const state = makeState();
    const routing = JSON.stringify(state.noteRouting);
    const voice = JSON.stringify(state.voiceRouting);
    const result = runCommand(
      state,
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "bass",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.noteRouting)).toBe(routing);
    expect(JSON.stringify(result.state.voiceRouting)).toBe(voice);
  });

  it("17. Instrument-change default precedence", () => {
    const topology = baseTopology();
    const flute = topology.instruments.find((i) => i.id === asInstrumentId("inst-fl"))!;
    const flStaff = topology.staves.find((s) => s.id === asStaffId("staff-fl"))!;
    const change: InstrumentChangeEvent = {
      id: asInstrumentChangeEventId("chg-1"),
      projectInstrumentId: flute.id,
      fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
      toRegistryInstrumentId: asCanonicalInstrumentId("bassoon"),
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
    };
    topology.instrumentChanges = [change];

    const defaultAtM1 = resolveStaffDefaultClef({
      staff: flStaff,
      instrument: flute,
      policy: { source: "instrumentChange" },
      changes: [change],
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
    });
    expect(defaultAtM1.source).toBe("instrumentChange");

    const withExplicit = runCommand(
      makeState({ scoreTopology: topology }),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: flute.id,
        staffId: flStaff.id,
        measureId: M1,
        clef: "treble",
      }),
      adapter
    );
    expect(withExplicit.status).toBe("applied");
    // Explicit event wins; no duplicate derived clef persisted for instrument default.
    expect(withExplicit.state.scoreEvents.clefEvents).toHaveLength(1);
    expect(withExplicit.state.scoreEvents.clefEvents[0]!.clef).toBe("treble");
    expect(
      effectiveClefForStaffAt(
        withExplicit.state.scoreEvents.clefEvents,
        "staff-fl",
        1,
        0,
        defaultAtM1.defaultClef
      ).clef
    ).toBe("treble");
  });

  it("18. Courtesy clef remains derived", () => {
    const planned = planAddClefChange({
      state: makeState(),
      payload: clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "bass",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "c", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.courtesyDerivedOnly).toBe(true);
    expect(planned.details!.explicitEventWinsOverInstrumentDefault).toBe(true);
  });

  it("19. One transaction/history/revision", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-bn"),
        staffId: asStaffId("staff-bn"),
        clef: "tenor",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("20. Undo/Redo exact event ID", () => {
    const applied = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        measureId: M1,
        position: { numerator: 1, denominator: 4 },
        clef: "bass",
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.clefEvents[0]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.clefEvents).toHaveLength(0);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.clefEvents[0]!.id).toBe(eventId);
    expect(redone.state.scoreEvents.clefEvents[0]!.clef).toBe("bass");
    expect(redone.state.scoreEvents.clefEvents[0]!.position.beat).toBe(1);
  });

  it("21. Save/load", () => {
    const applied = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-piano"),
        staffId: asStaffId("staff-pno-upper"),
        clef: "bass",
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const serialized = JSON.stringify(applied.state.scoreEvents);
    const loaded = JSON.parse(serialized) as typeof applied.state.scoreEvents;
    expect(loaded.clefEvents[0]?.clef).toBe("bass");
    expect(loaded.clefEvents[0]?.staffId).toBe("staff-pno-upper");
  });

  it("22. Full Score/Current Part synchronization", () => {
    const result = runCommand(
      makeState(),
      ADD_CLEF_CHANGE_V1,
      clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl-ossia"),
        clef: "bass",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    // Single canonical clefEvents array — not a Full Score-only collection.
    expect(result.state.scoreEvents.clefEvents).toHaveLength(1);
    // Phase 3I.9 Full Score surface activation allowlists clef-change commands.
    expect(isFullScoreSurfaceMutationAllowed(ADD_CLEF_CHANGE_V1)).toBe(true);
  });

  it("23. Precise context invalidation", () => {
    const planned = planAddClefChange({
      state: makeState(),
      payload: clefPayload({
        instrumentId: asInstrumentId("inst-piano"),
        staffId: asStaffId("staff-pno-lower"),
        measureId: M1,
        clef: "treble",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "inv", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.changeSet!.spacingLayoutContextChanged).toBe(true);
    expect(planned.changeSet!.effectiveContextChanged).toBe(true);
    expect(planned.changeSet!.affectedStaffIds.map(String)).toEqual([
      "staff-pno-lower",
    ]);
    expect(planned.changeSet!.affectedInstrumentIds.map(String)).toEqual([
      "inst-piano",
    ]);
    expect(planned.changeSet!.affectedMeasureIds.map(String)).toEqual([
      String(M1),
    ]);
    // Sibling staff not listed.
    expect(planned.changeSet!.affectedStaffIds.map(String)).not.toContain(
      "staff-pno-upper"
    );
  });

  it("24. No playback/MIDI changes", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
    }
    const planned = planAddClefChange({
      state: makeState(),
      payload: clefPayload({
        instrumentId: asInstrumentId("inst-fl"),
        staffId: asStaffId("staff-fl"),
        clef: "bass",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pb", start: 1 }),
    });
    expect(planned.details!.noPlaybackScheduling).toBe(true);
    expect(planned.details!.storedPitchUnchanged).toBe(true);
  });
});
