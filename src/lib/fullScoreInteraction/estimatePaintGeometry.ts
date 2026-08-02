/**
 * Phase 3B.3 — Layout-estimated paint geometry for Full Score hit indexes.
 *
 * Built from engraved plan + notes (not VexFlow instances). Used after system
 * paint to populate system-local hit indexes without mutating engraving cache.
 */

import type { Note } from "@/types/music";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import {
  computePageViewGeometry,
  computeSystemVerticalLayout,
  ORCHESTRAL_SINGLE_STAFF_HEIGHT,
  type PageMargins,
} from "@/lib/engraving/pageViewLayout";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asSystemId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import { groupNotesIntoFullScoreChords } from "./chordIdentity";
import type { FullScorePaintGeometryRecord, Rect } from "./hitTestTypes";

const NOTE_HIT_W = 18;
const NOTE_HIT_H = 14;
const REST_HIT_W = 20;
const REST_HIT_H = 18;

function pitchToOffset(pitch: string): number {
  const match = /^([A-G])([#b]?)(-?\d+)$/.exec(pitch);
  if (!match) return 0;
  const names = ["C", "D", "E", "F", "G", "A", "B"];
  const name = match[1]!;
  const octave = Number(match[3]);
  const idx = names.indexOf(name);
  const steps = (Number.isFinite(octave) ? octave : 4) * 7 + (idx >= 0 ? idx : 0);
  return (4 * 7 + 6 - steps) * 3.5;
}

export function estimateFullScorePaintGeometry(input: {
  engraved: EngravedSystemPlan;
  notesByStaff: Map<StaffId, Note[]>;
  layoutWidth: number;
  height: number;
  measureBeats: number;
  pageMargins?: Partial<PageMargins>;
  /** Content-space origin (system slot top-left). */
  offsetX?: number;
  offsetY?: number;
  voiceIdByNoteId?: Readonly<Record<string, string>>;
}): FullScorePaintGeometryRecord[] {
  const offsetX = input.offsetX ?? 0;
  const offsetY = input.offsetY ?? 0;
  const systemId = asSystemId(input.engraved.systemId);
  const geometry = computePageViewGeometry({
    pageWidth: input.layoutWidth,
    pageHeight: input.height,
    margins: input.pageMargins,
    measuresInSystem: input.engraved.measureIndices.length,
  });
  const vertical = computeSystemVerticalLayout(input.engraved.staffLayout.staves, 0);
  const records: FullScorePaintGeometryRecord[] = [];

  const systemBounds: Rect = {
    x: offsetX,
    y: offsetY,
    width: input.layoutWidth,
    height: Math.max(1, input.height),
  };
  records.push({
    entityType: "system",
    entityId: String(systemId),
    systemId,
    bounds: systemBounds,
  });

  for (let i = 0; i < input.engraved.staffLayout.staves.length; i++) {
    const staff = input.engraved.staffLayout.staves[i]!;
    const y = vertical.staffYs[i] ?? 0;
    records.push({
      entityType: "staff",
      entityId: String(staff.staffId),
      instrumentId: staff.instrumentId,
      staffId: staff.staffId,
      systemId,
      bounds: {
        x: offsetX + geometry.staffStartX,
        y: offsetY + y,
        width: geometry.availableStaffWidth,
        height: ORCHESTRAL_SINGLE_STAFF_HEIGHT,
      },
    });
  }

  for (let col = 0; col < input.engraved.measureIndices.length; col++) {
    const measureIndex = input.engraved.measureIndices[col]!;
    const measureId =
      input.engraved.measureIds[col] ?? asMeasureId(`m${measureIndex}`);
    const x = offsetX + geometry.staffStartX + col * geometry.measureWidth;
    records.push({
      entityType: "measure",
      entityId: String(measureId),
      measureId,
      systemId,
      bounds: {
        x,
        y: offsetY,
        width: geometry.measureWidth,
        height: systemBounds.height,
      },
    });
  }

  const chordNotes: {
    noteId: ReturnType<typeof asNoteId>;
    instrumentId: ReturnType<typeof asInstrumentId>;
    staffId: StaffId;
    measureId: ReturnType<typeof asMeasureId>;
    systemId: ReturnType<typeof asSystemId>;
    onset: number;
  }[] = [];

  for (const staff of input.engraved.staffLayout.staves) {
    const staffIndex = staff.systemStaffIndex;
    const staffY = vertical.staffYs[staffIndex] ?? 0;
    const notes = input.notesByStaff.get(staff.staffId) ?? [];
    const occupiedMeasures = new Set<number>();
    for (const note of notes) {
      const measureIndex = Math.floor(note.time / input.measureBeats);
      const col = input.engraved.measureIndices.indexOf(measureIndex);
      if (col < 0) continue;
      occupiedMeasures.add(measureIndex);
      const measureId =
        input.engraved.measureIds[col] ?? asMeasureId(`m${measureIndex}`);
      const onset = note.time - measureIndex * input.measureBeats;
      const frac = Math.min(1, Math.max(0, onset / input.measureBeats));
      const x =
        offsetX +
        geometry.staffStartX +
        col * geometry.measureWidth +
        frac * geometry.measureWidth -
        NOTE_HIT_W / 2;
      const y =
        offsetY +
        staffY +
        ORCHESTRAL_SINGLE_STAFF_HEIGHT / 2 +
        pitchToOffset(note.pitch) -
        NOTE_HIT_H / 2;
      const noteId = asNoteId(note.id);
      const position = {
        numerator: Math.round(onset * 1000),
        denominator: Math.max(1, Math.round(input.measureBeats * 1000)),
      };
      const voiceId = input.voiceIdByNoteId?.[note.id] as VoiceId | undefined;
      const isRest = note.velocity <= 0;
      records.push({
        entityType: isRest ? "rest" : "note",
        entityId: String(noteId),
        eventId: `${isRest ? "rest" : "note"}:${String(noteId)}`,
        noteIds: [noteId],
        instrumentId: staff.instrumentId,
        staffId: staff.staffId,
        measureId,
        systemId,
        position,
        ...(voiceId !== undefined ? { voiceId } : {}),
        bounds: {
          x,
          y: isRest
            ? offsetY + staffY + ORCHESTRAL_SINGLE_STAFF_HEIGHT / 2 - REST_HIT_H / 2
            : y,
          width: isRest ? REST_HIT_W : NOTE_HIT_W,
          height: isRest ? REST_HIT_H : NOTE_HIT_H,
        },
      });
      if (!isRest) chordNotes.push({
        noteId,
        instrumentId: staff.instrumentId,
        staffId: staff.staffId,
        measureId,
        systemId,
        onset,
      });
    }

    for (let col = 0; col < input.engraved.measureIndices.length; col++) {
      const measureIndex = input.engraved.measureIndices[col]!;
      if (occupiedMeasures.has(measureIndex)) continue;
      const measureId =
        input.engraved.measureIds[col] ?? asMeasureId(`m${measureIndex}`);
      const position = { numerator: 0, denominator: 1 } as const;
      const eventId = `rest:${String(staff.staffId)}:${String(measureId)}:0/1`;
      records.push({
        entityType: "rest",
        entityId: eventId,
        eventId,
        instrumentId: staff.instrumentId,
        staffId: staff.staffId,
        measureId,
        systemId,
        position,
        bounds: {
          x:
            offsetX + geometry.staffStartX + col * geometry.measureWidth +
            geometry.measureWidth / 2 - REST_HIT_W / 2,
          y:
            offsetY + staffY + ORCHESTRAL_SINGLE_STAFF_HEIGHT / 2 -
            REST_HIT_H / 2,
          width: REST_HIT_W,
          height: REST_HIT_H,
        },
      });
    }
  }

  const chords = groupNotesIntoFullScoreChords(chordNotes);
  for (const chord of chords) {
    const memberBoxes = records.filter(
      (record) =>
        record.entityType === "note" &&
        chord.noteIds.includes(asNoteId(record.entityId))
    );
    if (memberBoxes.length < 2) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const box of memberBoxes) {
      minX = Math.min(minX, box.bounds.x);
      minY = Math.min(minY, box.bounds.y);
      maxX = Math.max(maxX, box.bounds.x + box.bounds.width);
      maxY = Math.max(maxY, box.bounds.y + box.bounds.height);
    }
    records.push({
      entityType: "chord",
      entityId: `chord:${chord.noteIds.join("+")}`,
      noteIds: chord.noteIds,
      instrumentId: chord.instrumentId,
      staffId: chord.staffId,
      measureId: chord.measureId,
      systemId: chord.systemId,
      bounds: {
        x: minX - 2,
        y: minY - 2,
        width: maxX - minX + 4,
        height: maxY - minY + 4,
      },
    });
  }

  return records;
}
