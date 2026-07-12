import type { ScoreEventsState } from "@/types/scoreEvents";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import {
  hashLegacyScoreEvents,
  regenerateDocumentScoreEventsIfNeeded,
} from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import { syncTimelineMetersFromScoreEvents } from "@/lib/engraving/canonicalMeter";

export type DerivedScoreEventSyncInput = {
  orchestralDocument: OrchestralScoreDocument | null;
  scoreEvents: ScoreEventsState;
};

export type DerivedScoreEventSyncResult = {
  orchestralDocument: OrchestralScoreDocument | null;
  refreshed: boolean;
  scoreEventsRevision: string | null;
};

export function refreshDerivedOrchestralScoreEvents(
  input: DerivedScoreEventSyncInput
): DerivedScoreEventSyncResult {
  if (!input.orchestralDocument) {
    return {
      orchestralDocument: null,
      refreshed: false,
      scoreEventsRevision: null,
    };
  }

  const nextRevision = hashLegacyScoreEvents(input.scoreEvents);
  const refreshed =
    input.orchestralDocument.scoreEventsRevision !== nextRevision;

  const regenerated = regenerateDocumentScoreEventsIfNeeded(
    input.orchestralDocument,
    input.scoreEvents,
    input.orchestralDocument.timeline
  );

  const orchestralDocument =
    syncTimelineMetersFromScoreEvents(regenerated, input.scoreEvents) ??
    regenerated;

  return {
    orchestralDocument,
    refreshed,
    scoreEventsRevision: nextRevision,
  };
}

export function applyDerivedScoreEventSync<T extends DerivedScoreEventSyncInput>(
  state: T
): T & Pick<DerivedScoreEventSyncResult, "orchestralDocument"> {
  const sync = refreshDerivedOrchestralScoreEvents(state);
  return {
    ...state,
    orchestralDocument: sync.orchestralDocument,
  };
}
