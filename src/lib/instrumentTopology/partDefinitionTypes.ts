/**
 * Phase 4.6 — Canonical part definitions (projections over score content).
 * Never store copied notes, measures, score events, or rendered geometry.
 */

import type {
  InstrumentId,
  LayoutProfileId,
  StaffId,
} from "@/types/orchestralScore";
import {
  asPartDescriptorId,
  partDescriptorIdForInstrument,
} from "./partDescriptorTypes";
import type { PlayerId, PartDefinitionId } from "@/lib/orchestralSemantics/types";

export type { PartDefinitionId, PlayerId };
export {
  asPartDescriptorId as asPartDefinitionId,
  partDescriptorIdForInstrument,
};

export type PartPitchMode = "written" | "concert";

export type PartStaffSelection =
  | { kind: "allOwned" }
  | { kind: "explicit"; staffIds: StaffId[] };

export type PartCuePolicy = {
  enabled: boolean;
  showLabels?: boolean;
};

export type PartMultimeasureRestPolicy = {
  enabled: boolean;
};

export type PartInstrumentChangePolicy = {
  showLabels: boolean;
  showCautionary?: boolean;
};

/**
 * Stable part catalog entry — view/projection metadata only.
 * Musical content remains on the canonical OrchestralScoreDocument.
 */
export type PartDefinition = {
  id: PartDefinitionId;
  name: string;
  shortName?: string;
  playerId?: PlayerId;
  instrumentIds: InstrumentId[];
  staffSelection: PartStaffSelection;
  pitchMode: PartPitchMode;
  layoutProfileId: LayoutProfileId;
  cuePolicy: PartCuePolicy;
  multimeasureRestPolicy: PartMultimeasureRestPolicy;
  instrumentChangePolicy: PartInstrumentChangePolicy;
  ordering: number;
};

export function clonePartStaffSelection(
  selection: PartStaffSelection
): PartStaffSelection {
  if (selection.kind === "explicit") {
    return { kind: "explicit", staffIds: [...selection.staffIds] };
  }
  return { kind: "allOwned" };
}

export function clonePartDefinition(part: PartDefinition): PartDefinition {
  return {
    id: part.id,
    name: part.name,
    shortName: part.shortName,
    playerId: part.playerId,
    instrumentIds: [...part.instrumentIds],
    staffSelection: clonePartStaffSelection(part.staffSelection),
    pitchMode: part.pitchMode,
    layoutProfileId: part.layoutProfileId,
    cuePolicy: {
      enabled: part.cuePolicy.enabled,
      showLabels: part.cuePolicy.showLabels,
    },
    multimeasureRestPolicy: {
      enabled: part.multimeasureRestPolicy.enabled,
    },
    instrumentChangePolicy: {
      showLabels: part.instrumentChangePolicy.showLabels,
      showCautionary: part.instrumentChangePolicy.showCautionary,
    },
    ordering: part.ordering,
  };
}

export function defaultLayoutProfileIdForPart(
  projectInstrumentId: InstrumentId | string
): LayoutProfileId {
  return `part-layout:${String(projectInstrumentId)}` as LayoutProfileId;
}

export function asPartDefinitionIdFromString(id: string): PartDefinitionId {
  return asPartDescriptorId(id) as unknown as PartDefinitionId;
}

/**
 * Layout profile ownership for part removal.
 * `referenceOnly` (default): removing a part never deletes layout profiles.
 * `ownedByPart`: reserved for future explicit ownership — not auto-applied.
 */
export type PartLayoutProfileOwnership = "referenceOnly" | "ownedByPart";

export const DEFAULT_PART_LAYOUT_PROFILE_OWNERSHIP: PartLayoutProfileOwnership =
  "referenceOnly";
