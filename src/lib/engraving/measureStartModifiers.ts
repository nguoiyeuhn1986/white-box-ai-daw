import type { MeasureId, StaffId } from "@/types/orchestralScore";
import type { KeySignaturePolicy } from "@/lib/engraving/systemStartKeySignaturePolicy";

/**
 * Pure policy for which clef/key/time modifiers appear on a measure stave.
 * Shared by Page and Continuous via renderOrchestralSystem.
 */
export type MeasureStartModifiers = {
  showClef: boolean;
  showKeySignature: boolean;
  showTimeSignature: boolean;
};

export type ResolveMeasureStartModifiersInput = {
  /** True for the first measure column of any system. */
  isFirstColumnOfSystem: boolean;
  /** Explicit clef score event begins at this measure (this staff). */
  clefChanged: boolean;
  /** Explicit key signature score event begins at this measure. */
  keyChanged: boolean;
  /** Explicit time signature score event begins at this measure. */
  timeChanged: boolean;
  /** Staff key-signature policy (none suppresses key even at system start). */
  keySignaturePolicy?: KeySignaturePolicy;
};

/**
 * System-start restates clef / key / time.
 * Later columns only show a modifier when an explicit change event starts there.
 */
export function resolveMeasureStartModifiers(
  input: ResolveMeasureStartModifiersInput
): MeasureStartModifiers {
  const suppressKey = input.keySignaturePolicy === "none";

  if (input.isFirstColumnOfSystem) {
    return {
      showClef: true,
      showKeySignature: !suppressKey,
      showTimeSignature: true,
    };
  }

  return {
    showClef: input.clefChanged,
    showKeySignature: !suppressKey && input.keyChanged,
    showTimeSignature: input.timeChanged,
  };
}

/**
 * True when a render score event's effective measure order equals the column.
 */
export function scoreEventStartsAtMeasureOrder(
  effectiveAtMeasureId: MeasureId,
  measureOrderIndex: number,
  documentMeasures: { id: MeasureId; order: number }[]
): boolean {
  const measure = documentMeasures.find((m) => m.id === effectiveAtMeasureId);
  return measure?.order === measureOrderIndex;
}

export type MeasureColumnChangeFlags = {
  clefChanged: boolean;
  keyChanged: boolean;
  timeChanged: boolean;
};

export function resolveMeasureColumnChangeFlags(input: {
  measureOrderIndex: number;
  documentMeasures: { id: MeasureId; order: number }[];
  renderEvents: Array<{
    effectiveAtMeasureId: MeasureId;
    event: { type: string; staffId?: StaffId };
  }>;
  staffId?: StaffId;
}): MeasureColumnChangeFlags {
  let clefChanged = false;
  let keyChanged = false;
  let timeChanged = false;

  for (const entry of input.renderEvents) {
    if (
      !scoreEventStartsAtMeasureOrder(
        entry.effectiveAtMeasureId,
        input.measureOrderIndex,
        input.documentMeasures
      )
    ) {
      continue;
    }
    if (entry.event.type === "keySignature") keyChanged = true;
    if (entry.event.type === "timeSignature") timeChanged = true;
    if (
      entry.event.type === "clef" &&
      (!input.staffId || entry.event.staffId === input.staffId)
    ) {
      clefChanged = true;
    }
  }

  return { clefChanged, keyChanged, timeChanged };
}
