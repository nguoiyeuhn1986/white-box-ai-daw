/**
 * Phase 3I.9 — Current Part score-event context resolution (read-only sync).
 * Same global meter/tempo; written key derived; no copied event timeline.
 */

import { resolveWrittenKeyForTemplate } from "@/lib/scoreEventEditing";
import { annotationVisibleInCurrentPart } from "@/lib/scoreEventEditing";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { KeySignaturePayload } from "@/types/scoreEventsScoped";

export type CurrentPartScoreEventView = {
  sharesGlobalMeterTempo: true;
  writtenKeyDerivedFromConcert: true;
  noCopiedEventTimeline: true;
  visibleAnnotationIds: readonly string[];
  staffClefEventIds: readonly string[];
};

/**
 * Build Current Part view over the shared canonical score-event timeline.
 * Never clones the timeline into a part-local collection.
 */
export function resolveCurrentPartScoreEventView(input: {
  scoreEvents: ScoreEventsState;
  activeInstrumentId: string;
  ownedStaffIds: ReadonlySet<string>;
  concertKey: KeySignaturePayload;
  instrumentTemplateKey: string;
}): CurrentPartScoreEventView & {
  writtenKey: KeySignaturePayload;
} {
  const writtenKey = resolveWrittenKeyForTemplate(
    input.concertKey,
    input.instrumentTemplateKey
  );

  const visibleAnnotationIds = (input.scoreEvents.annotationEvents ?? [])
    .filter((e) =>
      annotationVisibleInCurrentPart({
        event: e,
        activeInstrumentId: input.activeInstrumentId,
        ownedStaffIds: input.ownedStaffIds,
      })
    )
    .map((e) => e.id);

  const staffClefEventIds = input.scoreEvents.clefEvents
    .filter(
      (e) => e.staffId && input.ownedStaffIds.has(String(e.staffId))
    )
    .map((e) => e.id);

  return {
    sharesGlobalMeterTempo: true,
    writtenKeyDerivedFromConcert: true,
    noCopiedEventTimeline: true,
    visibleAnnotationIds: Object.freeze([...visibleAnnotationIds]),
    staffClefEventIds: Object.freeze([...staffClefEventIds]),
    writtenKey,
  };
}
