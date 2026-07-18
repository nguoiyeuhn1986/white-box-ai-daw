/**
 * Phase 3I.3 — Canonical key signature and tonality editing.
 * No tempo editing. No Phase 3I.4.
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
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asScoreEventId,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { ensureScoreEventsMigrated } from "@/lib/scoreEvents";
import { asCanonicalInstrumentId, asInstrumentChangeEventId } from "@/lib/instrumentTopology";
import {
  REMOVE_KEY_SIGNATURE_V1,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  SET_KEY_SIGNATURE_V1,
  SET_TONALITY_CONTEXT_V1,
  createKeySignatureRegistry,
  planKeySignatureChange,
  resolveActiveInstrumentAt,
  resolveWrittenKeyForTemplate,
  resolveWrittenKeyFromConcert,
  BB_CLARINET_TRANSPOSITION,
  ENGLISH_HORN_TRANSPOSITION,
  HORN_IN_F_TRANSPOSITION,
  PICCOLO_TRANSPOSITION,
  validateCanonicalKey,
  type SetKeySignaturePayloadV1,
  type SetTonalityContextPayloadV1,
} from "@/lib/scoreEventEditing";
import type { InstrumentDefinition } from "@/types/orchestralScore";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology";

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

function baseTimeline() {
  return {
    measures: [
      { id: M0, order: 0, implicit: false, timeSignature: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, implicit: false, timeSignature: { numerator: 4, denominator: 4 } },
      { id: M2, order: 2, implicit: false, timeSignature: { numerator: 4, denominator: 4 } },
    ],
  };
}

function noteAt(time: number, id: string, pitch = "C4"): Note {
  return createNote({
    id,
    pitch,
    duration: 1,
    velocity: 80,
    time,
    instrument: "Violin I",
  });
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const tracks = emptyTracks();
  tracks.strings = [noteAt(0, "n0", "E4"), noteAt(4, "n1", "G4")];
  return {
    ...empty,
    timeline: baseTimeline(),
    tracks,
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      keySignatureEvents: [
        {
          id: "key-init",
          position: { measureId: "m0", beat: 0 },
          key: "C",
          mode: "major",
          fifths: 0,
        },
      ],
      timeSignatureEvents: [
        {
          id: "meter-init",
          position: { measureId: "m0", beat: 0 },
          numerator: 4,
          denominator: 4,
        },
      ],
    },
    ...overrides,
  };
}

function keyPayload(
  partial: Partial<SetKeySignaturePayloadV1> &
    Pick<SetKeySignaturePayloadV1, "key" | "mode">
): SetKeySignaturePayloadV1 {
  return {
    measureId: M0,
    position: { numerator: 0, denominator: 1 },
    scope: { type: "global" },
    ...partial,
  };
}

function runSet(
  state: CommandBusHistoryState,
  payload: SetKeySignaturePayloadV1 | SetTonalityContextPayloadV1,
  adapter: EditHistoryAdapter,
  type: typeof SET_KEY_SIGNATURE_V1 | typeof SET_TONALITY_CONTEXT_V1 = SET_KEY_SIGNATURE_V1
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i3",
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
    id: asEditTransactionId(`tx-${revision}`),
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
    registry: createKeySignatureRegistry(),
    historyAdapter: adapter,
  });
}

function runRemove(
  state: CommandBusHistoryState,
  eventId: string,
  adapter: EditHistoryAdapter
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i3r",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: REMOVE_KEY_SIGNATURE_V1,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "system" as const,
    payload: { eventId: asScoreEventId(eventId) },
    expectedRevision: asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-rm-${revision}`),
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
    registry: createKeySignatureRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.3 canonical key signature and tonality editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Set C major", () => {
    const state = makeState({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        keySignatureEvents: [
          {
            id: "key-init",
            position: { measureId: "m0", beat: 0 },
            key: "G",
            mode: "major",
            fifths: 1,
          },
        ],
      },
    });
    const result = runSet(state, keyPayload({ key: "C", mode: "major" }), adapter);
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.key).toBe("C");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(0);
  });

  it("2. Set G major", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "G", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.key).toBe("G");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(1);
  });

  it("3. Set F major", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "F", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(-1);
  });

  it("4. Set E-flat major", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "Eb", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.key).toBe("Eb");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(-3);
  });

  it("5. Set A minor", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "Am", mode: "minor" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.mode).toBe("minor");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(0);
  });

  it("6. Remove key event", () => {
    const state = makeState({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        keySignatureEvents: [
          {
            id: "key-init",
            position: { measureId: "m0", beat: 0 },
            key: "C",
            mode: "major",
            fifths: 0,
          },
          {
            id: "key-m1",
            position: { measureId: "m1", beat: 0 },
            key: "G",
            mode: "major",
            fifths: 1,
          },
        ],
      },
    });
    const removed = runRemove(state, "key-m1", adapter);
    expect(removed.status).toBe("applied");
    expect(
      removed.state.scoreEvents.keySignatureEvents.some((e) => e.id === "key-m1")
    ).toBe(false);
  });

  it("7. Keyless/atonal", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "keyless", mode: "major", keyless: true }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.keyless).toBe(true);
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(0);
    expect(result.state.scoreEvents.keySignatureEvents[0]?.key).not.toBe("C");
    // Explicit keyless must not be confused with C major
    const coerced = validateCanonicalKey({
      key: "C",
      mode: "major",
      keyless: true,
    });
    expect(coerced.ok).toBe(false);
  });

  it("8. Modal context", () => {
    const tonality: SetTonalityContextPayloadV1 = {
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      key: "D",
      mode: "modal",
      churchMode: "dorian",
      scope: { type: "global" },
    };
    const result = runSet(makeState(), tonality, adapter, SET_TONALITY_CONTEXT_V1);
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.mode).toBe("modal");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.churchMode).toBe(
      "dorian"
    );
  });

  it("9. Enharmonic spelling policy", () => {
    const result = runSet(
      makeState(),
      keyPayload({
        key: "Gb",
        mode: "major",
        spellingPolicy: "preferSharps",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    // Gb (-6) with preferSharps → F# (6)
    expect(result.state.scoreEvents.keySignatureEvents[0]?.fifths).toBe(6);
  });

  it("10. Invalid tonic/mode rejection", () => {
    const bad = validateCanonicalKey({ key: "Am", mode: "major" });
    expect(bad.ok).toBe(false);
    const result = runSet(
      makeState(),
      keyPayload({ key: "Am", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_KEY_INVALID
      )
    ).toBe(true);
  });

  it("11. Same-anchor conflict rejection", () => {
    const result = runSet(
      makeState(),
      keyPayload({
        key: "G",
        mode: "major",
        duplicateAnchorPolicy: "reject",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT
      )
    ).toBe(true);
  });

  it("12. Note pitch unchanged", () => {
    const state = makeState();
    const before = state.tracks.strings.map((n) => n.pitch);
    const result = runSet(
      state,
      keyPayload({ key: "Eb", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch)).toEqual(before);
  });

  it("13. Note timing unchanged", () => {
    const state = makeState();
    const before = state.tracks.strings.map((n) => n.time);
    const result = runSet(
      state,
      keyPayload({ key: "D", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.time)).toEqual(before);
  });

  it("14. Accidental context invalidation", () => {
    const planned = planKeySignatureChange({
      state: makeState(),
      payload: keyPayload({ key: "A", mode: "major" }),
      family: "keySignature",
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "k", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.accidentalContextInvalidated).toBe(true);
    expect(planned.changeSet!.effectiveContextChanged).toBe(true);
  });

  it("15. Bb clarinet written key derivation", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const written = resolveWrittenKeyFromConcert(
      concert,
      BB_CLARINET_TRANSPOSITION
    );
    expect(written.fifths).toBe(2);
    expect(written.key).toBe("D");
  });

  it("16. Horn written key derivation", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const written = resolveWrittenKeyFromConcert(concert, HORN_IN_F_TRANSPOSITION);
    expect(written.fifths).toBe(1);
    expect(written.key).toBe("G");
  });

  it("17. English Horn written key derivation", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const written = resolveWrittenKeyFromConcert(
      concert,
      ENGLISH_HORN_TRANSPOSITION
    );
    expect(written.fifths).toBe(1);
    expect(resolveWrittenKeyForTemplate(concert, "english_horn").fifths).toBe(1);
  });

  it("18. Piccolo does not alter key through octave displacement", () => {
    const concert = { key: "G", fifths: 1, mode: "major" as const };
    const written = resolveWrittenKeyFromConcert(concert, PICCOLO_TRANSPOSITION);
    expect(written.fifths).toBe(1);
    expect(written.key).toBe("G");
    expect(PICCOLO_TRANSPOSITION.keySignatureFifthsOffset).toBe(0);
    expect(PICCOLO_TRANSPOSITION.displayOctaveShift).toBe(1);
  });

  it("19. Instrument change resolves written key before/after anchor", () => {
    const concert = { key: "C", fifths: 0, mode: "major" as const };
    const instrument: InstrumentDefinition = {
      id: asInstrumentId("inst-fl"),
      templateKey: "flute",
      displayName: "Flute",
      shortName: "Fl.",
      family: "woodwinds",
      scoreOrder: 0,
      staffTemplates: [],
      supportsDivisi: false,
      supportsMultipleVoices: true,
      visible: true,
    };
    const changes: InstrumentChangeEvent[] = [
      {
        id: asInstrumentChangeEventId("chg-1"),
        projectInstrumentId: instrument.id,
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        fromRegistryInstrumentId: asCanonicalInstrumentId("flute"),
        toRegistryInstrumentId: asCanonicalInstrumentId("clarinet"),
      },
    ];
    const order = new Map([
      [String(M0), 0],
      [String(M1), 1],
    ]);
    const before = resolveActiveInstrumentAt({
      instrument,
      changes,
      measureId: M0,
      position: { numerator: 0, denominator: 1 },
      measureOrder: order,
    });
    const after = resolveActiveInstrumentAt({
      instrument,
      changes,
      measureId: M1,
      position: { numerator: 0, denominator: 1 },
      measureOrder: order,
    });
    expect(before.value?.registryInstrumentId).toBe("flute");
    expect(after.value?.registryInstrumentId).toBe("clarinet");
    expect(
      resolveWrittenKeyForTemplate(concert, before.value!.registryInstrumentId)
        .fifths
    ).toBe(0);
    expect(
      resolveWrittenKeyForTemplate(concert, after.value!.registryInstrumentId)
        .fifths
    ).toBe(2);
  });

  it("20. No per-part key event persistence", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/perPartKey|partKeySignatureEvents|writtenKeyEvents/);
    }
    const result = runSet(
      makeState(),
      keyPayload({ key: "Bb", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    // Single global key array only
    expect(result.state.scoreEvents.keySignatureEvents).toHaveLength(1);
  });

  it("21. Courtesy signature remains derived", () => {
    const planned = planKeySignatureChange({
      state: makeState(),
      payload: keyPayload({ key: "A", mode: "major" }),
      family: "keySignature",
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "c", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.courtesyDerivedOnly).toBe(true);
    expect(planned.details!.systemStartSignatureChanged).toBe(true);
  });

  it("22. One transaction/history/revision", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "E", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("23. Undo/Redo exact event ID", () => {
    const applied = runSet(
      makeState(),
      keyPayload({ key: "D", mode: "major", eventId: asScoreEventId("key-init") }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.keySignatureEvents[0]!.id;
    expect(eventId).toBe("key-init");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.scoreEvents.keySignatureEvents[0]?.key).toBe("C");
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.scoreEvents.keySignatureEvents[0]?.id).toBe("key-init");
    expect(redone.state.scoreEvents.keySignatureEvents[0]?.key).toBe("D");
  });

  it("24. Save/load", () => {
    const applied = runSet(
      makeState(),
      keyPayload({ key: "Ab", mode: "major" }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const serialized = JSON.stringify(applied.state.scoreEvents);
    const loaded = JSON.parse(serialized) as typeof applied.state.scoreEvents;
    expect(loaded.keySignatureEvents[0]?.key).toBe("Ab");
    expect(loaded.keySignatureEvents[0]?.fifths).toBe(-4);
  });

  it("25. Migration idempotence", () => {
    const events = {
      ...EMPTY_SCORE_EVENTS,
      keySignatureEvents: [
        {
          id: "key-init",
          position: { measureId: "m0", beat: 0 },
          key: "G",
          mode: "major" as const,
          fifths: 1,
        },
      ],
    };
    const once = ensureScoreEventsMigrated(events, {
      tempo: 120,
      key: "G",
      timeSignature: "4/4",
    });
    const twice = ensureScoreEventsMigrated(once, {
      tempo: 120,
      key: "G",
      timeSignature: "4/4",
    });
    expect(twice.keySignatureEvents).toEqual(once.keySignatureEvents);
  });

  it("26. Full Score/Current Part synchronization", () => {
    const result = runSet(
      makeState(),
      keyPayload({ key: "B", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.keySignatureEvents[0]?.key).toBe("B");
    // Phase 3I.9 Full Score surface activation allowlists key-signature commands.
    expect(isFullScoreSurfaceMutationAllowed(SET_KEY_SIGNATURE_V1)).toBe(true);
  });

  it("27. No playback/MIDI changes", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
    }
  });

  it("28. No automatic note respelling", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/respellNote|autoRespell|rewritePitch/);
    }
    const state = makeState();
    const pitches = state.tracks.strings.map((n) => n.pitch);
    const result = runSet(
      state,
      keyPayload({ key: "F#", mode: "major" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.pitch)).toEqual(pitches);
  });
});
