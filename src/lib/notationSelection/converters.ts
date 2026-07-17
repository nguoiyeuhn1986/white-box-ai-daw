/**
 * Phase 3G.1 — Convert between canonical and surface-specific selection types.
 */

import { asVoiceId } from "@/types/orchestralScore";
import type { SelectedExpressiveMark } from "@/types/expressiveMarkHit";
import type { SelectedNotationRelation } from "@/types/notationRelationHit";
import type { SelectedPerformanceMark } from "@/types/performanceMarkHit";
import type {
  CanonicalExpressiveMarkSelection,
  CanonicalNotationSelection,
  CanonicalPerformanceMarkSelection,
  CanonicalRelationSelection,
} from "./types";

export function canonicalRelationToPartSelection(
  selection: CanonicalRelationSelection
): SelectedNotationRelation | null {
  if (selection.relationType === "crossStaffBeam") return null;
  if (!selection.voiceId) return null;
  return {
    relationType: selection.relationType,
    relationId: selection.relationId,
    instrumentId: selection.instrumentId,
    voiceId: selection.voiceId,
  };
}

export function partRelationToCanonical(
  selected: SelectedNotationRelation
): CanonicalRelationSelection {
  return {
    type: "relation",
    relationType: selected.relationType,
    relationId: selected.relationId,
    instrumentId: selected.instrumentId,
    voiceId: selected.voiceId,
  };
}

export function partExpressiveMarkToCanonical(
  selected: SelectedExpressiveMark
): CanonicalExpressiveMarkSelection {
  return {
    type: "expressiveMark",
    markType: selected.markType,
    markId: selected.markId,
    instrumentId: selected.instrumentId,
    staffId: selected.staffId,
  };
}

export function canonicalExpressiveMarkToPart(
  selection: CanonicalExpressiveMarkSelection
): SelectedExpressiveMark {
  return {
    markType: selection.markType,
    markId: selection.markId,
    instrumentId: selection.instrumentId,
    staffId: selection.staffId,
  };
}

export function partPerformanceMarkToCanonical(
  selected: SelectedPerformanceMark
): CanonicalPerformanceMarkSelection {
  return {
    type: "performanceMark",
    markType: selected.markType,
    markId: selected.markId,
    instrumentId: selected.instrumentId,
    staffId: selected.staffId,
  };
}

export function canonicalPerformanceMarkToPart(
  selection: CanonicalPerformanceMarkSelection
): SelectedPerformanceMark {
  return {
    markType: selection.markType,
    markId: selection.markId,
    instrumentId: selection.instrumentId,
    staffId: selection.staffId,
  };
}

export function canonicalToPartNotationSelections(
  selection: CanonicalNotationSelection | null
): {
  selectedNotationRelation: SelectedNotationRelation | null;
  selectedExpressiveMark: SelectedExpressiveMark | null;
  selectedPerformanceMark: SelectedPerformanceMark | null;
} {
  if (!selection) {
    return {
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedPerformanceMark: null,
    };
  }
  if (selection.type === "relation") {
    return {
      selectedNotationRelation: canonicalRelationToPartSelection(selection),
      selectedExpressiveMark: null,
      selectedPerformanceMark: null,
    };
  }
  if (selection.type === "expressiveMark") {
    return {
      selectedNotationRelation: null,
      selectedExpressiveMark: canonicalExpressiveMarkToPart(selection),
      selectedPerformanceMark: null,
    };
  }
  if (selection.type === "performanceMark") {
    return {
      selectedNotationRelation: null,
      selectedExpressiveMark: null,
      selectedPerformanceMark: canonicalPerformanceMarkToPart(selection),
    };
  }
  return {
    selectedNotationRelation: null,
    selectedExpressiveMark: null,
    selectedPerformanceMark: null,
  };
}

export function relationHitToCanonical(input: {
  relationType: CanonicalRelationSelection["relationType"];
  relationId: string;
  instrumentId: CanonicalRelationSelection["instrumentId"];
  voiceId?: string;
}): CanonicalRelationSelection {
  return {
    type: "relation",
    relationType: input.relationType,
    relationId: input.relationId,
    instrumentId: input.instrumentId,
    ...(input.voiceId !== undefined
      ? { voiceId: asVoiceId(input.voiceId) }
      : {}),
  };
}

export function canonicalSelectionKey(
  selection: CanonicalNotationSelection
): string {
  switch (selection.type) {
    case "note":
      return `note:${selection.noteId}`;
    case "chord":
      return `chord:${selection.noteIds.join(",")}`;
    case "range":
      return `range:${selection.range.start.measureId}:${selection.range.end.measureId}`;
    case "relation":
      return `relation:${selection.relationType}:${selection.relationId}`;
    case "expressiveMark":
      return `expressive:${selection.markType}:${selection.markId}`;
    case "performanceMark":
      return `performance:${selection.markType}:${selection.markId}`;
    default:
      return "unknown";
  }
}

export function isMarkOrRelationSelection(
  selection: CanonicalNotationSelection
): selection is
  | CanonicalRelationSelection
  | CanonicalExpressiveMarkSelection
  | CanonicalPerformanceMarkSelection {
  return (
    selection.type === "relation" ||
    selection.type === "expressiveMark" ||
    selection.type === "performanceMark"
  );
}
