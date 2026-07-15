/**
 * Phase 3C.5 — Full Score input grid and caret advancement tests.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
  asVoiceId,
} from "@/types/orchestralScore";
import type { TimeSignature } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { EffectiveMeterMap } from "@/lib/orchestralScore/position/measureDuration";
import { METER_WHOLE_NOTE_DURATIONS } from "@/lib/engraving/canonicalMeter";
import { createVisibleFullScoreCaret } from "@/lib/fullScoreInteraction/caretNavigation";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import { asEditRevision } from "@/lib/editing/commandBus";
import {
  FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES,
  advanceFullScoreCaretAfterInput,
  coordinateFullScorePostInput,
  createFullScoreEditSession,
  deriveFullScoreInputGridFromDuration,
  fullScoreDurationToWholeNoteOffset,
  isExactMeasureEndAdvance,
  normalizeFullScoreInputPosition,
  resolveNextInputMeasurePosition,
  snapFullScoreInputPosition,
  type FullScoreMeasureCatalogEntry,
} from "@/lib/fullScoreInput";

const PIANO = asInstrumentId("piano");
const STAFF = asStaffId("staff-u");
const VOICE = asVoiceId("voice-1");
const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");

function timelineFrom(
  specs: readonly {
    id: string;
    order: number;
    ts: TimeSignature;
  }[]
): ScoreTimeline {
  return {
    measures: specs.map((spec) => ({
      id: asMeasureId(spec.id),
      order: spec.order,
      implicit: false,
      timeSignature: spec.ts,
    })),
  };
}

function meterMapFor(timeline: ScoreTimeline): EffectiveMeterMap {
  const map: EffectiveMeterMap = new Map();
  for (const measure of timeline.measures) {
    map.set(
      measure.id,
      measure.timeSignature ?? { numerator: 4, denominator: 4 }
    );
  }
  return map;
}

function catalogFrom(
  specs: readonly { id: string; order: number; systemId?: string }[]
): FullScoreMeasureCatalogEntry[] {
  return specs.map((spec) => ({
    id: asMeasureId(spec.id),
    order: spec.order,
    systemId: asSystemId(spec.systemId ?? "sys-a"),
  }));
}

function caretAt(measureId: string, position: { numerator: number; denominator: number }) {
  return createVisibleFullScoreCaret({
    instrumentId: PIANO,
    staffId: STAFF,
    measureId: asMeasureId(measureId),
    systemId: SYS_A,
    position,
  });
}

function sessionAt(measureId: string, position: { numerator: number; denominator: number }) {
  return createFullScoreEditSession({
    caret: caretAt(measureId, position),
    voiceId: VOICE,
    duration: { base: "quarter", dots: 0 },
    grid: { subdivision: { numerator: 1, denominator: 4 }, snapMode: "nearest" },
  });
}

describe("Phase 3C.5 Full Score input grid and caret advancement", () => {
  const timeline44 = timelineFrom([
    { id: "m0", order: 0, ts: { numerator: 4, denominator: 4 } },
    { id: "m1", order: 1, ts: { numerator: 4, denominator: 4 } },
  ]);
  const meter44 = meterMapFor(timeline44);
  const measures44 = catalogFrom([
    { id: "m0", order: 0, systemId: "sys-a" },
    { id: "m1", order: 1, systemId: "sys-b" },
  ]);

  it("1. Quarter-grid snapping", () => {
    const result = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 1, denominator: 4 },
      grid: { subdivision: { numerator: 1, denominator: 4 }, snapMode: "strict" },
      timeline: timeline44,
      meterMap: meter44,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.position).toEqual({ numerator: 1, denominator: 4 });
    expect(result.snapped).toBe(false);
  });

  it("2. Eighth-grid snapping", () => {
    const result = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 3, denominator: 8 },
      grid: { subdivision: { numerator: 1, denominator: 8 }, snapMode: "strict" },
      timeline: timeline44,
      meterMap: meter44,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.position).toEqual({ numerator: 3, denominator: 8 });
  });

  it("3. Dotted duration advancement", () => {
    const offset = fullScoreDurationToWholeNoteOffset({
      base: "quarter",
      dots: 1,
    });
    expect(offset).toEqual({ numerator: 3, denominator: 8 });
    const next = resolveNextInputMeasurePosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 1, denominator: 8 },
      duration: { base: "quarter", dots: 1 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
    });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.position).toEqual({ numerator: 1, denominator: 2 });
    expect(next.crossedMeasure).toBe(false);
  });

  it("4. Strict off-grid rejection", () => {
    const result = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 1, denominator: 6 },
      grid: { subdivision: { numerator: 1, denominator: 4 }, snapMode: "strict" },
      timeline: timeline44,
      meterMap: meter44,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_GRID_POSITION_OFF_GRID
      )
    ).toBe(true);
  });

  it("5. Nearest-grid snap", () => {
    const result = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 3, denominator: 16 },
      grid: { subdivision: { numerator: 1, denominator: 8 }, snapMode: "nearest" },
      timeline: timeline44,
      meterMap: meter44,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.position).toEqual({ numerator: 1, denominator: 8 });
    expect(result.snapped).toBe(true);
  });

  it("6. Deterministic tie-breaking", () => {
    const midpoint = { numerator: 1, denominator: 8 };
    const result = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: midpoint,
      grid: { subdivision: { numerator: 1, denominator: 4 }, snapMode: "nearest" },
      timeline: timeline44,
      meterMap: meter44,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.position).toEqual({ numerator: 0, denominator: 1 });
  });

  it("7. 3/4 measure", () => {
    const timeline = timelineFrom([{ id: "m0", order: 0, ts: { numerator: 3, denominator: 4 } }]);
    const meter = meterMapFor(timeline);
    expect(METER_WHOLE_NOTE_DURATIONS["3/4"]).toEqual({ numerator: 3, denominator: 4 });
    const normalized = normalizeFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 2, denominator: 4 },
      timeline,
      meterMap: meter,
    });
    expect(normalized.ok).toBe(true);
  });

  it("8. 6/8 measure", () => {
    const timeline = timelineFrom([{ id: "m0", order: 0, ts: { numerator: 6, denominator: 8 } }]);
    const meter = meterMapFor(timeline);
    expect(METER_WHOLE_NOTE_DURATIONS["6/8"]).toEqual({ numerator: 3, denominator: 4 });
    const snap = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 1, denominator: 8 },
      grid: { subdivision: { numerator: 1, denominator: 8 }, snapMode: "strict" },
      timeline,
      meterMap: meter,
    });
    expect(snap.ok).toBe(true);
  });

  it("9. 2/2 measure", () => {
    const timeline = timelineFrom([{ id: "m0", order: 0, ts: { numerator: 2, denominator: 2 } }]);
    const meter = meterMapFor(timeline);
    const snap = snapFullScoreInputPosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 1, denominator: 2 },
      grid: { subdivision: { numerator: 1, denominator: 2 }, snapMode: "strict" },
      timeline,
      meterMap: meter,
    });
    expect(snap.ok).toBe(true);
    if (!snap.ok) return;
    expect(snap.position).toEqual({ numerator: 1, denominator: 2 });
  });

  it("10. Pickup measure", () => {
    const timeline = timelineFrom([
      { id: "pickup", order: 0, ts: { numerator: 1, denominator: 4 } },
      { id: "m1", order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const meter = meterMapFor(timeline);
    const ok = normalizeFullScoreInputPosition({
      measureId: asMeasureId("pickup"),
      position: { numerator: 0, denominator: 1 },
      timeline,
      meterMap: meter,
    });
    expect(ok.ok).toBe(true);
    const over = normalizeFullScoreInputPosition({
      measureId: asMeasureId("pickup"),
      position: { numerator: 1, denominator: 4 },
      timeline,
      meterMap: meter,
    });
    expect(over.ok).toBe(false);
  });

  it("11. Exact measure-end advancement", () => {
    expect(
      isExactMeasureEndAdvance({
        measureId: asMeasureId("m0"),
        position: { numerator: 3, denominator: 4 },
        duration: { base: "quarter", dots: 0 },
        meterMap: meter44,
      })
    ).toBe(true);
  });

  it("12. Next-measure transition", () => {
    const next = resolveNextInputMeasurePosition({
      measureId: asMeasureId("m0"),
      position: { numerator: 3, denominator: 4 },
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
    });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(String(next.measureId)).toBe("m1");
    expect(next.position).toEqual({ numerator: 0, denominator: 1 });
    expect(next.systemId).toBe(SYS_B);
    expect(next.crossedMeasure).toBe(true);
  });

  it("13. Piano staff identity retained", () => {
    const caret = caretAt("m0", { numerator: 0, denominator: 1 });
    const session = sessionAt("m0", { numerator: 0, denominator: 1 });
    const advanced = advanceFullScoreCaretAfterInput({
      caret,
      session,
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
      insertApplied: true,
    });
    expect(advanced.status).toBe("advanced");
    expect(advanced.caret.staffId).toBe(STAFF);
    expect(advanced.caret.instrumentId).toBe(PIANO);
    expect(advanced.session.staffId).toBe(STAFF);
  });

  it("14. Voice identity retained", () => {
    const caret = caretAt("m0", { numerator: 0, denominator: 1 });
    const session = sessionAt("m0", { numerator: 0, denominator: 1 });
    const advanced = advanceFullScoreCaretAfterInput({
      caret,
      session,
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
      insertApplied: true,
    });
    expect(advanced.session.voiceId).toBe(VOICE);
  });

  it("15. Chord advances once", () => {
    const caret = caretAt("m0", { numerator: 0, denominator: 1 });
    const session = sessionAt("m0", { numerator: 0, denominator: 1 });
    const noteAdvance = advanceFullScoreCaretAfterInput({
      caret,
      session,
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
      insertApplied: true,
    });
    const chordCoord = coordinateFullScorePostInput({
      insertApplied: true,
      selection: createEmptyFullScoreSelection(),
      caret,
      session,
      insertedEntity: {
        type: "chord",
        noteIds: [asNoteId("a"), asNoteId("b")],
        instrumentId: PIANO,
        staffId: STAFF,
        measureId: asMeasureId("m0"),
        systemId: SYS_A,
      },
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
    });
    expect(noteAdvance.caret.position).toEqual(chordCoord.caret.position);
    expect(chordCoord.selection.mode).toBe("chord");
  });

  it("16. Rejected insertion does not advance", () => {
    const caret = caretAt("m0", { numerator: 0, denominator: 1 });
    const session = sessionAt("m0", { numerator: 0, denominator: 1 });
    const result = advanceFullScoreCaretAfterInput({
      caret,
      session,
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
      insertApplied: false,
    });
    expect(result.status).toBe("unchanged");
    expect(result.caret).toBe(caret);
    expect(result.session).toBe(session);
  });

  it("17. Score-end policy", () => {
    const single = timelineFrom([{ id: "m0", order: 0, ts: { numerator: 4, denominator: 4 } }]);
    const meter = meterMapFor(single);
    const measures = catalogFrom([{ id: "m0", order: 0 }]);
    const caret = caretAt("m0", { numerator: 3, denominator: 4 });
    const session = sessionAt("m0", { numerator: 3, denominator: 4 });
    const result = advanceFullScoreCaretAfterInput({
      caret,
      session,
      duration: { base: "quarter", dots: 0 },
      timeline: single,
      meterMap: meter,
      measures,
      insertApplied: true,
    });
    expect(result.status).toBe("scoreEnd");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES.INPUT_CARET_SCORE_END_REACHED
      )
    ).toBe(true);
    expect(String(result.caret.measureId)).toBe("m0");
  });

  it("18. Rational arithmetic only", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/inputGrid.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/Math\.random|parseFloat|Number\.parseFloat/);
    expect(src).not.toMatch(/beatInMeasure\s*\*|measureBeats\s*\*/);
  });

  it("19. Selection update does not affect EditRevision", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/postInputCoordination.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/EditRevision|nextEditRevision|pushHistory/);
    const result = coordinateFullScorePostInput({
      insertApplied: true,
      selection: createEmptyFullScoreSelection(),
      caret: caretAt("m0", { numerator: 0, denominator: 1 }),
      session: sessionAt("m0", { numerator: 0, denominator: 1 }),
      insertedEntity: {
        type: "note",
        noteId: asNoteId("n1"),
        instrumentId: PIANO,
        staffId: STAFF,
        measureId: asMeasureId("m0"),
        systemId: SYS_A,
      },
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
    });
    expect(result.selection.revision).toBe(1);
    void asEditRevision;
  });

  it("20. No cache invalidation from caret movement", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/fullScoreInput/inputGrid.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/SystemRenderCache|buildSystemRenderCacheKey/);
    const key = buildSystemRenderCacheKey({
      systemId: SYS_A,
      contentHash: "abc",
      layoutHash: "layout",
      scoreEventState: "events",
      width: 1100,
      pitchMode: "concert",
    });
    advanceFullScoreCaretAfterInput({
      caret: caretAt("m0", { numerator: 0, denominator: 1 }),
      session: sessionAt("m0", { numerator: 0, denominator: 1 }),
      duration: { base: "quarter", dots: 0 },
      timeline: timeline44,
      meterMap: meter44,
      measures: measures44,
      insertApplied: true,
    });
    expect(
      buildSystemRenderCacheKey({
        systemId: SYS_A,
        contentHash: "abc",
        layoutHash: "layout",
        scoreEventState: "events",
        width: 1100,
        pitchMode: "concert",
      })
    ).toBe(key);
  });

  it("derives grid from duration", () => {
    const grid = deriveFullScoreInputGridFromDuration({
      base: "eighth",
      dots: 0,
    });
    expect(grid?.subdivision).toEqual({ numerator: 1, denominator: 8 });
  });
});
