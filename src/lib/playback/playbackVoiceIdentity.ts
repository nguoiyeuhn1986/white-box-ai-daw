/**
 * Phase 6.6 — Deterministic voice and schedule-key identity.
 */

import type { NoteId } from "@/types/orchestralScore";
import type { PlaybackEventId } from "./identity";

export function derivedVoiceId(input: {
  eventId: PlaybackEventId;
  sourceNoteId: NoteId;
  schedulingEpoch: number;
  loopEpoch: number;
}): string {
  return `voice-${String(input.eventId)}-${String(input.sourceNoteId)}-e${input.schedulingEpoch}-l${input.loopEpoch}`;
}

export function scheduleCommandKey(input: {
  kind: string;
  eventId: PlaybackEventId;
  sourceNoteId?: NoteId;
  timeSeconds: number;
  schedulingEpoch: number;
  loopEpoch: number;
}): string {
  const note = input.sourceNoteId ? String(input.sourceNoteId) : "*";
  return `${input.kind}:${String(input.eventId)}:${note}:t${input.timeSeconds.toFixed(6)}:e${input.schedulingEpoch}:l${input.loopEpoch}`;
}

export function isScheduleCancelled(
  cancelledIds: readonly string[],
  eventId: PlaybackEventId
): boolean {
  if (cancelledIds.includes("*")) return true;
  return cancelledIds.includes(String(eventId));
}
