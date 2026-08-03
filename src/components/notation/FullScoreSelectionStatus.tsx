"use client";

import { useSyncExternalStore } from "react";
import {
  formatFullScoreCaretStatus,
  formatFullScoreSelectionStatus,
  deriveFullScoreCommandTarget,
  getFullScoreInteractionServerSnapshot,
  getFullScoreInteractionSnapshot,
  getFullScoreReadOnlyFeedbackServerSnapshot,
  getFullScoreReadOnlyFeedbackSnapshot,
  subscribeFullScoreInteraction,
  subscribeFullScoreReadOnlyFeedback,
} from "@/lib/fullScoreInteraction";
import { formatFullScoreLimitedInputStatus } from "@/lib/fullScoreInput/inputMode";
import { resolveFullScoreSelectionAuthority } from "@/lib/fullScoreInteraction/selectionAuthority";
import {
  getFullScoreInputUiServerSnapshot,
  getFullScoreInputUiSnapshot,
  subscribeFullScoreInputUi,
} from "@/lib/fullScoreInput/inputSessionStore";
import { useMusicStore } from "@/store/useMusicStore";

/**
 * Accessible Full Score selection / caret / limited-input status.
 * Mutation rejections surface a restrained, non-spamming indication here.
 */
export function FullScoreSelectionStatus() {
  const snapshot = useSyncExternalStore(
    subscribeFullScoreInteraction,
    getFullScoreInteractionSnapshot,
    getFullScoreInteractionServerSnapshot
  );
  const feedback = useSyncExternalStore(
    subscribeFullScoreReadOnlyFeedback,
    getFullScoreReadOnlyFeedbackSnapshot,
    getFullScoreReadOnlyFeedbackServerSnapshot
  );
  const inputUi = useSyncExternalStore(
    subscribeFullScoreInputUi,
    getFullScoreInputUiSnapshot,
    getFullScoreInputUiServerSnapshot
  );
  const tracks = useMusicStore((state) => state.tracks);
  const selectionStatus = formatFullScoreSelectionStatus(snapshot.selection);
  const commandTarget = deriveFullScoreCommandTarget(snapshot.selection, snapshot.caret);
  const authority = resolveFullScoreSelectionAuthority(snapshot);
  const canonicalEvent = authority.noteId
    ? [
        ...tracks.strings,
        ...tracks.woodwinds,
        ...tracks.brass,
        ...tracks.percussion,
      ].find((note) => note.id === authority.noteId)
    : undefined;
  const canonicalPitchByNoteId = new Map(
    [
      ...tracks.strings,
      ...tracks.woodwinds,
      ...tracks.brass,
      ...tracks.percussion,
    ].map((note) => [note.id, note.pitch] as const)
  );
  const caretStatus = formatFullScoreCaretStatus(
    snapshot.caret,
    snapshot.rangeUniverse
  );
  const inputStatus = formatFullScoreLimitedInputStatus(inputUi.interactionMode);
  const status =
    feedback.message ??
    inputUi.diagnosticMessage ??
    inputStatus ??
    selectionStatus ??
    caretStatus;
  if (!status) return null;

  return (
    <p
      className="truncate text-[10px] font-medium text-[#5a554c]"
      data-full-score-selection-status="true"
      data-full-score-caret-status={caretStatus ? "true" : undefined}
      data-full-score-readonly-feedback={feedback.message ? "true" : undefined}
      data-full-score-input-status={inputStatus ? "true" : undefined}
      data-selection-kind={authority.kind}
      data-selection-mode={snapshot.selection.mode}
      data-selected-note-ids={commandTarget.noteIds.map(String).join(",")}
      data-selected-canonical-pitches={commandTarget.noteIds
        .map((noteId) => `${String(noteId)}:${canonicalPitchByNoteId.get(String(noteId)) ?? "missing"}`)
        .join(",")}
      data-selected-staff-ids={commandTarget.staffIds.map(String).join(",")}
      data-event-id={authority.eventId ?? undefined}
      data-note-id={authority.noteId ?? undefined}
      data-staff-id={authority.staffId ?? undefined}
      data-instrument-id={authority.instrumentId ?? undefined}
      data-voice-id={authority.voiceId ?? undefined}
      data-measure-id={authority.measureId ?? undefined}
      data-position={authority.position ? `${authority.position.numerator}/${authority.position.denominator}` : undefined}
      data-canonical-event-kind={canonicalEvent ? (canonicalEvent.velocity <= 0 ? "rest" : "note") : undefined}
      data-canonical-pitch={canonicalEvent?.pitch}
      data-input-duration={`${inputUi.session.duration.base}:${inputUi.session.duration.dots}`}
      data-input-session-voice-id={inputUi.session.active ? String(inputUi.session.voiceId) : undefined}
      role="status"
      aria-live="polite"
    >
      {status}
    </p>
  );
}
