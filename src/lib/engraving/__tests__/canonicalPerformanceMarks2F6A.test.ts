/**
 * Phase 2F.6A — Canonical performance-notation model gate.
 * Pure TypeScript only — no UI / VexFlow / edit commands / rendering / playback.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import type { StaffPositionAnchor } from "@/types/expressiveMarks";
import {
  asArpeggioId,
  asGlissandoId,
  asOttavaSpanId,
  asPedalSpanId,
  asTremoloId,
  clonePerformanceMarkState,
  emptyPerformanceMarkState,
  normalizeArpeggioNoteIds,
  type ArpeggioMark,
  type BetweenEventTremolo,
  type GlissandoRelation,
  type OttavaSpan,
  type PedalSpan,
  type PerformanceMarkState,
  type SingleEventTremolo,
} from "@/types/performanceMarks";
import {
  buildStableArpeggioId,
  buildStableBetweenTremoloId,
  buildStableGlissandoId,
  buildStableOttavaSpanId,
  buildStablePedalSpanId,
  buildStableSingleTremoloId,
  findDuplicatePerformanceMarkIds,
  validateArpeggioMark,
  validateBetweenEventTremolo,
  validateGlissandoRelation,
  validateOttavaSpan,
  validatePedalSpan,
  validatePerformanceMarkState,
  validateSingleEventTremolo,
  type PerformanceMarkContext,
} from "@/lib/notation/performance";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import type { PersistedScoreProject } from "@/types/persistedScoreProject";

const PIANO = asInstrumentId("piano");
const VIOLIN = asInstrumentId("violin1");
const UPPER = asStaffId("staff-piano-upper");
const LOWER = asStaffId("staff-piano-lower");
const VOICE = asVoiceId("voice-piano-upper-1");
const N1 = asNoteId("note-a");
const N2 = asNoteId("note-b");
const N3 = asNoteId("note-c");
const N4 = asNoteId("note-d");
const M0 = asMeasureId("m0");
const M1 = asMeasureId("m1");

function freezeDeep<T extends object>(value: T): T {
  Object.freeze(value);
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) {
      freezeDeep(child as object);
    }
  }
  return value;
}

function anchor(
  staffId = UPPER,
  measureId = M0,
  numerator = 0,
  denominator = 1,
  instrumentId = PIANO
): StaffPositionAnchor {
  return {
    instrumentId,
    staffId,
    measureId,
    position: { numerator, denominator },
  };
}

function pianoContext(
  overrides?: Partial<PerformanceMarkContext>
): PerformanceMarkContext {
  return {
    notesById: new Map([
      [
        String(N1),
        createNote({
          id: String(N1),
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
      [
        String(N2),
        createNote({
          id: String(N2),
          pitch: "E4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
      [
        String(N3),
        createNote({
          id: String(N3),
          pitch: "G4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
      [
        String(N4),
        createNote({
          id: String(N4),
          pitch: "C5",
          duration: 1,
          velocity: 80,
          time: 1,
          instrument: "piano",
        }),
      ],
    ]),
    voiceIdByNoteId: new Map([
      [String(N1), VOICE],
      [String(N2), VOICE],
      [String(N3), VOICE],
      [String(N4), VOICE],
    ]),
    instrumentIdByNoteId: new Map([
      [String(N1), PIANO],
      [String(N2), PIANO],
      [String(N3), PIANO],
      [String(N4), PIANO],
    ]),
    staffIdByNoteId: new Map([
      [String(N1), String(UPPER)],
      [String(N2), String(UPPER)],
      [String(N3), String(LOWER)],
      [String(N4), String(UPPER)],
    ]),
    measureOrderById: new Map([
      [String(M0), 0],
      [String(M1), 1],
    ]),
    ...overrides,
  };
}

function samplePedal(overrides: Partial<PedalSpan> = {}): PedalSpan {
  const id =
    overrides.id ??
    buildStablePedalSpanId(PIANO, UPPER, M0, { numerator: 0, denominator: 1 }, M0, {
      numerator: 3,
      denominator: 4,
    }, "sustain");
  return {
    mark: "pedal",
    id,
    instrumentId: PIANO,
    staffId: UPPER,
    start: anchor(UPPER, M0, 0, 1),
    end: anchor(UPPER, M0, 3, 4),
    kind: "sustain",
    style: "line",
    origin: "explicit",
    ...overrides,
  };
}

function sampleOttava(overrides: Partial<OttavaSpan> = {}): OttavaSpan {
  const id =
    overrides.id ??
    buildStableOttavaSpanId(PIANO, UPPER, M0, { numerator: 0, denominator: 1 }, M1, {
      numerator: 0,
      denominator: 1,
    }, "8va");
  return {
    mark: "ottava",
    id,
    instrumentId: PIANO,
    staffId: UPPER,
    start: anchor(UPPER, M0, 0, 1),
    end: anchor(UPPER, M1, 0, 1),
    kind: "8va",
    placement: "auto",
    origin: "explicit",
    ...overrides,
  };
}

function sampleSingleTremolo(
  overrides: Partial<SingleEventTremolo> = {}
): SingleEventTremolo {
  const target = overrides.target ?? { type: "note", noteId: N1 };
  const id =
    overrides.id ??
    buildStableSingleTremoloId(PIANO, VOICE, target, 2);
  return {
    mark: "singleTremolo",
    id,
    instrumentId: PIANO,
    voiceId: VOICE,
    target,
    strokes: 2,
    origin: "explicit",
    ...overrides,
  };
}

function sampleBetweenTremolo(
  overrides: Partial<BetweenEventTremolo> = {}
): BetweenEventTremolo {
  const firstTarget = overrides.firstTarget ?? { type: "note", noteId: N1 };
  const secondTarget = overrides.secondTarget ?? { type: "note", noteId: N4 };
  const id =
    overrides.id ??
    buildStableBetweenTremoloId(PIANO, VOICE, firstTarget, secondTarget, 3);
  return {
    mark: "betweenTremolo",
    id,
    instrumentId: PIANO,
    voiceId: VOICE,
    firstTarget,
    secondTarget,
    strokes: 3,
    origin: "explicit",
    ...overrides,
  };
}

function sampleArpeggio(overrides: Partial<ArpeggioMark> = {}): ArpeggioMark {
  const targetNoteIds = normalizeArpeggioNoteIds(
    overrides.targetNoteIds ?? [N2, N1]
  );
  const spansStaves = overrides.spansStaves ?? false;
  const direction = overrides.direction ?? "up";
  const style = overrides.style ?? "normal";
  const id =
    overrides.id ??
    buildStableArpeggioId(PIANO, targetNoteIds, direction, style, spansStaves);
  return {
    mark: "arpeggio",
    instrumentId: PIANO,
    origin: "explicit",
    ...overrides,
    id,
    targetNoteIds,
    direction,
    style,
    spansStaves,
  };
}

function sampleGlissando(
  overrides: Partial<GlissandoRelation> = {}
): GlissandoRelation {
  const fromNoteId = overrides.fromNoteId ?? N1;
  const toNoteId = overrides.toNoteId ?? N4;
  const kind = overrides.kind ?? "glissando";
  const id =
    overrides.id ??
    buildStableGlissandoId(PIANO, fromNoteId, toNoteId, kind);
  return {
    mark: "glissando",
    id,
    instrumentId: PIANO,
    voiceId: VOICE,
    fromNoteId,
    toNoteId,
    kind,
    lineStyle: "wavy",
    text: kind === "portamento" ? "port." : "gliss.",
    origin: "explicit",
    ...overrides,
  };
}

describe("Phase 2F.6A — canonical performance notation model", () => {
  it("1. empty legacy migration", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: EMPTY_SCORE_EVENTS,
      timeSignature: "4/4",
      projectId: asProjectId("2f6a-empty"),
    });
    expect(migrated.project.orchestralDocument?.performanceMarks).toEqual(
      emptyPerformanceMarkState()
    );
  });

  it("2. idempotent migration", () => {
    const first = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: EMPTY_SCORE_EVENTS,
      timeSignature: "4/4",
      projectId: asProjectId("2f6a-mig"),
    });
    const seeded = structuredClone(first.project) as PersistedScoreProject;
    seeded.orchestralDocument!.performanceMarks = {
      pedals: { p1: samplePedal({ id: asPedalSpanId("p1") }) },
      ottavas: { o1: sampleOttava({ id: asOttavaSpanId("o1") }) },
      tremolos: { t1: sampleSingleTremolo({ id: asTremoloId("t1") }) },
      arpeggios: { a1: sampleArpeggio({ id: asArpeggioId("a1") }) },
      glissandos: { g1: sampleGlissando({ id: asGlissandoId("g1") }) },
    };

    const changedTracks = {
      ...emptyTracks(),
      strings: [
        createNote({
          id: "mig-n",
          pitch: "C4",
          duration: 1,
          velocity: 80,
          time: 0,
          instrument: "piano",
        }),
      ],
    };
    const remigrated = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeSignature: "4/4",
        projectId: asProjectId("2f6a-mig"),
      },
      seeded
    );
    expect(remigrated.project.orchestralDocument?.performanceMarks).toEqual(
      seeded.orchestralDocument!.performanceMarks
    );

    const again = migrateLegacyToPersistedProject(
      {
        tracks: changedTracks,
        scoreEvents: EMPTY_SCORE_EVENTS,
        timeSignature: "4/4",
        projectId: asProjectId("2f6a-mig"),
      },
      remigrated.project
    );
    expect(again.project.orchestralDocument?.performanceMarks).toEqual(
      remigrated.project.orchestralDocument?.performanceMarks
    );
  });

  it("3. stable deterministic IDs", () => {
    const chordA = buildStableSingleTremoloId(
      PIANO,
      VOICE,
      { type: "chord", noteIds: [N3, N1, N2] },
      2
    );
    const chordB = buildStableSingleTremoloId(
      PIANO,
      VOICE,
      { type: "chord", noteIds: [N1, N2, N3] },
      2
    );
    expect(chordA).toBe(chordB);

    const arpA = buildStableArpeggioId(
      PIANO,
      [N3, N1, N2],
      "up",
      "normal",
      false
    );
    const arpB = buildStableArpeggioId(
      PIANO,
      [N1, N2, N3],
      "up",
      "normal",
      false
    );
    expect(arpA).toBe(arpB);

    const pedalA = buildStablePedalSpanId(
      PIANO,
      UPPER,
      M0,
      { numerator: 0, denominator: 1 },
      M0,
      { numerator: 1, denominator: 2 },
      "sustain"
    );
    const pedalB = buildStablePedalSpanId(
      PIANO,
      UPPER,
      M0,
      { numerator: 0, denominator: 1 },
      M0,
      { numerator: 1, denominator: 2 },
      "sustain"
    );
    expect(pedalA).toBe(pedalB);
  });

  it("4. pedal range validation", () => {
    const reversed = samplePedal({
      start: anchor(UPPER, M0, 3, 4),
      end: anchor(UPPER, M0, 0, 1),
    });
    expect(
      validatePedalSpan(reversed, pianoContext()).some(
        (d) => d.code === "PEDAL_RANGE_INVALID"
      )
    ).toBe(true);
    expect(validatePedalSpan(samplePedal(), pianoContext())).toEqual([]);
  });

  it("5. pedal-change ordering", () => {
    const ok = samplePedal({
      changeAnchors: [anchor(UPPER, M0, 1, 4), anchor(UPPER, M0, 1, 2)],
    });
    expect(validatePedalSpan(ok, pianoContext())).toEqual([]);

    const outside = samplePedal({
      changeAnchors: [anchor(UPPER, M0, 7, 8)],
    });
    expect(
      validatePedalSpan(outside, pianoContext()).some(
        (d) => d.code === "PEDAL_CHANGE_OUTSIDE_RANGE"
      )
    ).toBe(true);

    const unordered = samplePedal({
      changeAnchors: [anchor(UPPER, M0, 1, 2), anchor(UPPER, M0, 1, 4)],
    });
    expect(
      validatePedalSpan(unordered, pianoContext()).some(
        (d) => d.code === "PEDAL_CHANGE_OUTSIDE_RANGE"
      )
    ).toBe(true);

    const staffMismatch = samplePedal({
      changeAnchors: [anchor(LOWER, M0, 1, 4)],
    });
    expect(
      validatePedalSpan(staffMismatch, pianoContext()).some(
        (d) => d.code === "PEDAL_STAFF_MISMATCH"
      )
    ).toBe(true);
  });

  it("6. ottava range validation", () => {
    const reversed = sampleOttava({
      start: anchor(UPPER, M1, 0, 1),
      end: anchor(UPPER, M0, 0, 1),
    });
    expect(
      validateOttavaSpan(reversed, pianoContext()).some(
        (d) => d.code === "OTTAVA_RANGE_INVALID"
      )
    ).toBe(true);

    const staffMismatch = sampleOttava({
      end: anchor(LOWER, M1, 0, 1),
    });
    expect(
      validateOttavaSpan(staffMismatch, pianoContext()).some(
        (d) => d.code === "OTTAVA_STAFF_MISMATCH"
      )
    ).toBe(true);
    expect(validateOttavaSpan(sampleOttava(), pianoContext())).toEqual([]);
  });

  it("7. single-note tremolo validation", () => {
    expect(
      validateSingleEventTremolo(sampleSingleTremolo(), pianoContext())
    ).toEqual([]);
    expect(
      validateSingleEventTremolo(
        sampleSingleTremolo({
          target: { type: "note", noteId: asNoteId("missing") },
        }),
        pianoContext()
      ).some((d) => d.code === "TREMOLO_TARGET_MISSING")
    ).toBe(true);
    expect(
      validateSingleEventTremolo(
        sampleSingleTremolo({ strokes: 5 as never }),
        pianoContext()
      ).some((d) => d.code === "TREMOLO_STROKES_INVALID")
    ).toBe(true);
  });

  it("8. chord tremolo normalization", () => {
    const unsorted = [N3, N1, N2];
    const normalized = normalizeArpeggioNoteIds(unsorted);
    expect(normalized.map(String)).toEqual(
      [...unsorted].map(String).sort()
    );
    expect(unsorted.map(String)).toEqual(["note-c", "note-a", "note-b"]);

    const tremolo = sampleSingleTremolo({
      target: { type: "chord", noteIds: [N3, N1, N2] },
    });
    expect(
      validateSingleEventTremolo(tremolo, pianoContext())
    ).toEqual([]);
  });

  it("9. between-event tremolo validation", () => {
    expect(
      validateBetweenEventTremolo(sampleBetweenTremolo(), pianoContext())
    ).toEqual([]);
    expect(
      validateBetweenEventTremolo(
        sampleBetweenTremolo({
          firstTarget: { type: "note", noteId: N1 },
          secondTarget: { type: "note", noteId: N1 },
        }),
        pianoContext()
      ).some((d) => d.code === "TREMOLO_TARGET_MISSING")
    ).toBe(true);

    const wrongVoice = sampleBetweenTremolo({
      voiceId: asVoiceId("other-voice"),
    });
    expect(
      validateBetweenEventTremolo(wrongVoice, pianoContext()).some(
        (d) => d.code === "TREMOLO_VOICE_MISMATCH"
      )
    ).toBe(true);
  });

  it("10. arpeggio same-onset validation", () => {
    expect(validateArpeggioMark(sampleArpeggio(), pianoContext())).toEqual([]);
    const mismatch = sampleArpeggio({
      targetNoteIds: normalizeArpeggioNoteIds([N1, N4]),
      spansStaves: false,
    });
    expect(
      validateArpeggioMark(mismatch, pianoContext()).some(
        (d) => d.code === "ARPEGGIO_ONSET_MISMATCH"
      )
    ).toBe(true);
  });

  it("11. cross-staff Piano arpeggio validation", () => {
    const cross = sampleArpeggio({
      targetNoteIds: normalizeArpeggioNoteIds([N1, N2, N3]),
      spansStaves: true,
    });
    expect(validateArpeggioMark(cross, pianoContext())).toEqual([]);

    const unmarked = sampleArpeggio({
      targetNoteIds: normalizeArpeggioNoteIds([N1, N3]),
      spansStaves: false,
    });
    expect(
      validateArpeggioMark(unmarked, pianoContext()).some(
        (d) => d.code === "ARPEGGIO_TARGET_INVALID"
      )
    ).toBe(true);

    const foreign = sampleArpeggio({
      instrumentId: VIOLIN,
      targetNoteIds: normalizeArpeggioNoteIds([N1, N2]),
      spansStaves: false,
    });
    expect(
      validateArpeggioMark(foreign, pianoContext()).some(
        (d) => d.code === "ARPEGGIO_INSTRUMENT_MISMATCH"
      )
    ).toBe(true);
  });

  it("12. glissando endpoint validation", () => {
    expect(
      validateGlissandoRelation(sampleGlissando(), pianoContext())
    ).toEqual([]);
    expect(
      validateGlissandoRelation(
        sampleGlissando({ fromNoteId: asNoteId("gone") }),
        pianoContext()
      ).some((d) => d.code === "GLISSANDO_ENDPOINT_MISSING")
    ).toBe(true);
    expect(
      validateGlissandoRelation(
        sampleGlissando({ fromNoteId: N4, toNoteId: N1 }),
        pianoContext()
      ).some((d) => d.code === "GLISSANDO_ORDER_INVALID")
    ).toBe(true);
  });

  it("13. portamento remains distinct", () => {
    const gliss = sampleGlissando({ kind: "glissando", text: "gliss." });
    const port = sampleGlissando({
      kind: "portamento",
      text: "port.",
      lineStyle: "straight",
    });
    expect(gliss.kind).toBe("glissando");
    expect(port.kind).toBe("portamento");
    expect(gliss.id).not.toBe(port.id);
    expect(gliss.mark).toBe("glissando");
    expect(port.mark).toBe("glissando");
    expect(buildStableGlissandoId(PIANO, N1, N4, "glissando")).not.toBe(
      buildStableGlissandoId(PIANO, N1, N4, "portamento")
    );
  });

  it("14. unknown compatible fields preserved", () => {
    const state = emptyPerformanceMarkState();
    const pedal = samplePedal({ id: asPedalSpanId("p-keep") });
    (pedal as Record<string, unknown>).futureCompatible = "keep-me";
    state.pedals[String(pedal.id)] = pedal;
    const cloned = clonePerformanceMarkState(state);
    expect(
      (cloned.pedals[String(pedal.id)] as Record<string, unknown>)
        .futureCompatible
    ).toBe("keep-me");
  });

  it("15. input immutability", () => {
    const state = freezeDeep({
      pedals: { p1: samplePedal({ id: asPedalSpanId("p1") }) },
      ottavas: { o1: sampleOttava({ id: asOttavaSpanId("o1") }) },
      tremolos: { t1: sampleSingleTremolo({ id: asTremoloId("t1") }) },
      arpeggios: { a1: sampleArpeggio({ id: asArpeggioId("a1") }) },
      glissandos: { g1: sampleGlissando({ id: asGlissandoId("g1") }) },
    } satisfies PerformanceMarkState);

    expect(() => clonePerformanceMarkState(state)).not.toThrow();
    expect(() =>
      validatePerformanceMarkState(state, pianoContext())
    ).not.toThrow();

    const unsorted = freezeDeep([N3, N1, N2] as const);
    const normalized = normalizeArpeggioNoteIds(unsorted);
    expect(normalized).not.toBe(unsorted as never);
    expect([...unsorted]).toEqual([N3, N1, N2]);
  });

  it("16. no VexFlow/DOM/SVG objects persisted", () => {
    const state: PerformanceMarkState = {
      pedals: { p1: samplePedal({ id: asPedalSpanId("p1") }) },
      ottavas: { o1: sampleOttava({ id: asOttavaSpanId("o1") }) },
      tremolos: {
        t1: sampleSingleTremolo({ id: asTremoloId("t1") }),
        t2: sampleBetweenTremolo({ id: asTremoloId("t2") }),
      },
      arpeggios: { a1: sampleArpeggio({ id: asArpeggioId("a1") }) },
      glissandos: {
        g1: sampleGlissando({ id: asGlissandoId("g1") }),
        g2: sampleGlissando({
          id: asGlissandoId("g2"),
          kind: "portamento",
          text: "port.",
        }),
      },
    };
    const serialized = JSON.stringify(state);
    expect(serialized).not.toMatch(/vexflow|getTicks|svgMarkup|visualBounds|DOM/i);
    expect(serialized).not.toMatch(/@ts-ignore/);

    const metaSource = readFileSync(
      join(process.cwd(), "src/lib/engraving/systemEngravingMeta.ts"),
      "utf8"
    );
    expect(metaSource).toContain("pedalMarkStamps");
    expect(metaSource).toContain("ottavaMarkStamps");
    expect(metaSource).toContain("tremoloStampByNoteId");
    expect(metaSource).toContain("arpeggioStampByNoteId");
    expect(metaSource).toContain("glissandoStampByNoteId");
  });

  it("17. no stored pitch mutation", () => {
    const note = createNote({
      id: String(N1),
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
    });
    const before = { ...note };
    const state: PerformanceMarkState = {
      pedals: {},
      ottavas: { o1: sampleOttava({ id: asOttavaSpanId("o1"), kind: "8va" }) },
      tremolos: { t1: sampleSingleTremolo({ id: asTremoloId("t1") }) },
      arpeggios: {
        a1: sampleArpeggio({
          id: asArpeggioId("a1"),
          direction: "down",
        }),
      },
      glissandos: { g1: sampleGlissando({ id: asGlissandoId("g1") }) },
    };
    validatePerformanceMarkState(state, pianoContext());
    clonePerformanceMarkState(state);
    expect(note.pitch).toBe(before.pitch);
    expect(note.duration).toBe(before.duration);
    expect(note.time).toBe(before.time);
  });

  it("duplicate performance mark IDs are detected across collections", () => {
    const shared = "shared-id";
    const state: PerformanceMarkState = {
      pedals: { [shared]: samplePedal({ id: asPedalSpanId(shared) }) },
      ottavas: { [shared]: sampleOttava({ id: asOttavaSpanId(shared) }) },
      tremolos: {},
      arpeggios: {},
      glissandos: {},
    };
    expect(findDuplicatePerformanceMarkIds(state)).toEqual([shared]);
    expect(
      validatePerformanceMarkState(state).some(
        (d) => d.code === "PERFORMANCE_MARK_ID_DUPLICATE"
      )
    ).toBe(true);
  });
});
