/**
 * Phase 3B.3 — Publish estimated hit geometry after system paint.
 */

import type { Note } from "@/types/music";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import type { StaffId } from "@/types/orchestralScore";
import { asSystemId } from "@/types/orchestralScore";
import { estimateFullScorePaintGeometry } from "./estimatePaintGeometry";
import {
  buildLayoutRevisionForSystem,
  publishFullScoreSystemHitIndex,
  removeFullScoreSystemHitIndex,
} from "./fullScoreInteractionStore";
import type { FullScoreViewMode } from "./hitTestTypes";

export function publishEstimatedFullScoreSystemHitIndex(input: {
  engraved: EngravedSystemPlan;
  notesByStaff: Map<StaffId, Note[]>;
  layoutWidth: number;
  height: number;
  measureBeats: number;
  zoom: number;
  viewMode: FullScoreViewMode;
  pageMargins?: Partial<PageMargins>;
  offsetX?: number;
  offsetY?: number;
  contentHash?: string;
  layoutHash?: string;
}): void {
  const records = estimateFullScorePaintGeometry({
    engraved: input.engraved,
    notesByStaff: input.notesByStaff,
    layoutWidth: input.layoutWidth,
    height: input.height,
    measureBeats: input.measureBeats,
    pageMargins: input.pageMargins,
    offsetX: input.offsetX,
    offsetY: input.offsetY,
  });
  const layoutRevision = buildLayoutRevisionForSystem({
    systemId: input.engraved.systemId,
    contentHash: input.contentHash,
    layoutHash: input.layoutHash,
    width: input.layoutWidth,
    zoom: input.zoom,
    viewMode: input.viewMode,
  });
  publishFullScoreSystemHitIndex(
    {
      systemId: asSystemId(input.engraved.systemId),
      layoutRevision,
      records,
    },
    { viewMode: input.viewMode, zoom: input.zoom }
  );
}

export function unpublishFullScoreSystemHitIndex(systemId: string): void {
  removeFullScoreSystemHitIndex(systemId);
}
