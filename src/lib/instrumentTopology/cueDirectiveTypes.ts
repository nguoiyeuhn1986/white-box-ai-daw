/**
 * Phase 4.5 — Canonical cue directives (source references only).
 * Never persist copied cue notes into tracks.
 */

import type {
  InstrumentId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import {
  asCueDirectiveId,
  type CueDirectiveId,
  type PartDefinitionId,
} from "@/lib/orchestralSemantics/types";
import {
  cloneScorePositionAnchor,
  compareScorePositionAnchors,
  type ScorePositionAnchor,
} from "./divisiTypes";

export type { CueDirectiveId };
export { asCueDirectiveId };

export type CueLabelPolicy =
  | "instrumentShortName"
  | "instrumentLongName"
  | "custom";

export type CueStemPolicy = "derived" | "up" | "down";

export type CueRange = {
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
};

export type CueDirective = {
  id: CueDirectiveId;
  destinationPartId?: PartDefinitionId;
  destinationInstrumentId: InstrumentId;
  destinationStaffId: StaffId;
  destinationRange: CueRange;
  source: {
    instrumentId: InstrumentId;
    staffId?: StaffId;
    voiceId?: VoiceId;
    sourceRange: CueRange;
  };
  display: {
    labelPolicy: CueLabelPolicy;
    customLabel?: string;
    size: "cue";
    stemPolicy: CueStemPolicy;
    transposeToDestinationWrittenPitch: boolean;
  };
  /**
   * Explicit dependency policy when source content disappears.
   * `invalidate` — keep directive, mark projection invalid.
   * `remove` — drop directive on cleanup.
   */
  sourceDeletionPolicy?: "invalidate" | "remove";
};

export function cloneCueRange(range: CueRange): CueRange {
  return {
    start: cloneScorePositionAnchor(range.start),
    end: cloneScorePositionAnchor(range.end),
  };
}

export function cloneCueDirective(directive: CueDirective): CueDirective {
  return {
    id: directive.id,
    destinationPartId: directive.destinationPartId,
    destinationInstrumentId: directive.destinationInstrumentId,
    destinationStaffId: directive.destinationStaffId,
    destinationRange: cloneCueRange(directive.destinationRange),
    source: {
      instrumentId: directive.source.instrumentId,
      staffId: directive.source.staffId,
      voiceId: directive.source.voiceId,
      sourceRange: cloneCueRange(directive.source.sourceRange),
    },
    display: {
      labelPolicy: directive.display.labelPolicy,
      customLabel: directive.display.customLabel,
      size: "cue",
      stemPolicy: directive.display.stemPolicy,
      transposeToDestinationWrittenPitch:
        directive.display.transposeToDestinationWrittenPitch,
    },
    sourceDeletionPolicy: directive.sourceDeletionPolicy,
  };
}

export function cueRangeIsOrdered(
  range: CueRange,
  measureOrder?: ReadonlyMap<string, number>
): boolean {
  return (
    compareScorePositionAnchors(range.start, range.end, measureOrder) < 0
  );
}

export function anchorsEqual(
  a: ScorePositionAnchor,
  b: ScorePositionAnchor
): boolean {
  return (
    String(a.measureId) === String(b.measureId) &&
    a.position.numerator === b.position.numerator &&
    a.position.denominator === b.position.denominator
  );
}
