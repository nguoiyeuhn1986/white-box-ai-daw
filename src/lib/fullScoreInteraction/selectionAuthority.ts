import type { Rational } from "@/types/scorePosition";
import type { FullScoreInteractionSnapshot } from "./fullScoreInteractionStore";
import type { FullScoreEntityRef } from "./types";

export type FullScoreSelectionAuthority = {
  kind: "none" | "note" | "rest" | "chord" | "range" | "caret";
  eventId: string | null;
  noteId: string | null;
  staffId: string | null;
  instrumentId: string | null;
  voiceId: string | null;
  measureId: string | null;
  position: Rational | null;
  selectionCount: number;
};

function entityPosition(entity: FullScoreEntityRef): Rational | null {
  return entity.type === "rest"
    ? entity.position
    : entity.type === "note"
      ? entity.position ?? { numerator: 0, denominator: 1 }
      : entity.position ?? { numerator: 0, denominator: 1 };
}

/** ID-only status authority. It never consumes activeInstrument or geometry. */
export function resolveFullScoreSelectionAuthority(
  fullScore: Pick<FullScoreInteractionSnapshot, "selection" | "caret">
): FullScoreSelectionAuthority {
  const selection = fullScore.selection;
  const entities = selection.selectedEntities;
  const focused =
    selection.focus && "type" in selection.focus
      ? selection.focus
      : entities.length === 1
        ? entities[0]
        : entities[entities.length - 1];

  if (focused) {
    const eventId =
      focused.type === "chord"
        ? `chord:${focused.noteIds.map(String).join("+")}`
        : focused.type === "rest"
          ? focused.eventId
          : focused.eventId ?? `note:${String(focused.noteId)}`;
    return Object.freeze({
      kind: focused.type,
      eventId,
      noteId:
        focused.type === "chord"
          ? null
          : focused.noteId !== undefined
            ? String(focused.noteId)
            : null,
      staffId: String(focused.staffId),
      instrumentId: String(focused.instrumentId),
      voiceId:
        "voiceId" in focused && focused.voiceId !== undefined
          ? String(focused.voiceId)
          : null,
      measureId: String(focused.measureId),
      position: entityPosition(focused),
      selectionCount: entities.length,
    });
  }

  if (selection.range) {
    const focus = selection.range.end;
    return Object.freeze({
      kind: "range",
      eventId: null,
      noteId: null,
      staffId: String(focus.staffId),
      instrumentId: String(focus.instrumentId),
      voiceId: null,
      measureId: String(focus.measureId),
      position: focus.position,
      selectionCount: entities.length,
    });
  }

  if (fullScore.caret) {
    return Object.freeze({
      kind: "caret",
      eventId: null,
      noteId: null,
      staffId: String(fullScore.caret.staffId),
      instrumentId: String(fullScore.caret.instrumentId),
      voiceId: null,
      measureId: String(fullScore.caret.measureId),
      position: fullScore.caret.position,
      selectionCount: 0,
    });
  }

  return Object.freeze({
    kind: "none",
    eventId: null,
    noteId: null,
    staffId: null,
    instrumentId: null,
    voiceId: null,
    measureId: null,
    position: null,
    selectionCount: 0,
  });
}

/**
 * Input authority follows the semantic caret after a commit while borrowing a
 * voice only from a selection on the same instrument/staff. It never consults
 * activeInstrument, geometry, DOM order, or renderer objects.
 */
export function resolveFullScoreInputSelectionAuthority(
  fullScore: Pick<FullScoreInteractionSnapshot, "selection" | "caret">
): FullScoreSelectionAuthority {
  const caret = fullScore.caret;
  if (!caret?.visible) return resolveFullScoreSelectionAuthority(fullScore);
  const selected = resolveFullScoreSelectionAuthority(fullScore);
  const voiceId =
    selected.instrumentId === String(caret.instrumentId) &&
    selected.staffId === String(caret.staffId)
      ? selected.voiceId
      : null;
  return Object.freeze({
    kind: "caret",
    eventId: null,
    noteId: null,
    staffId: String(caret.staffId),
    instrumentId: String(caret.instrumentId),
    voiceId,
    measureId: String(caret.measureId),
    position: caret.position,
    selectionCount: fullScore.selection.selectedEntities.length,
  });
}

export function assertFullScoreSelectionAuthority(
  identity: FullScoreSelectionAuthority
): void {
  if (identity.kind === "none") {
    if (identity.instrumentId !== null || identity.staffId !== null) {
      throw new Error("Full Score empty selection must not borrow part identity");
    }
    return;
  }
  if (
    identity.instrumentId === null ||
    identity.staffId === null ||
    identity.measureId === null ||
    identity.position === null
  ) {
    throw new Error("Full Score selection identity is incomplete");
  }
  if (
    (identity.kind === "note" || identity.kind === "rest") &&
    identity.eventId === null
  ) {
    throw new Error("Full Score event selection has no semantic eventId");
  }
}

/** Development/test guard against visible-staff and status identity drift. */
export function assertFullScoreVisibleIdentity(
  identity: FullScoreSelectionAuthority,
  visible: { staffId: string; instrumentId: string }
): void {
  if (
    identity.staffId !== visible.staffId ||
    identity.instrumentId !== visible.instrumentId
  ) {
    throw new Error(
      `Full Score visible identity contradiction: ${visible.staffId}/${visible.instrumentId} != ${identity.staffId}/${identity.instrumentId}`
    );
  }
}
