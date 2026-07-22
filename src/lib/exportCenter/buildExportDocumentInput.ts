/**
 * Phase 7.9 — Build frozen export document input from score state.
 */

import type { ExportDocumentInput } from "@/lib/export/types";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";

export type ExportDocumentSource = {
  readonly document: OrchestralScoreDocument;
  readonly tracks: Tracks;
  readonly scoreEvents: ScoreEventsState;
  readonly scoreRevision: number;
  readonly timeSignature: string;
  readonly globalTempo: number;
  readonly globalKey: string;
};

export function buildExportDocumentInput(
  source: ExportDocumentSource
): ExportDocumentInput {
  return Object.freeze({
    document: source.document,
    tracks: source.tracks,
    scoreEvents: source.scoreEvents,
    scoreRevision: source.scoreRevision,
    timeSignature: source.timeSignature,
    globalTempo: source.globalTempo,
    globalKey: source.globalKey,
  });
}
