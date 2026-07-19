/**
 * Phase 4.4 — Section-playing / divisi views over DivisiStructure.
 *
 * Extends Phase 3H.5 without inventing a second collection.
 * DivisiAssignmentId ≡ DivisiStructureId (Phase 4.1 alias).
 */

import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { DivisiAssignmentId } from "@/lib/orchestralSemantics/types";
import {
  normalizeSectionPlayingMode,
  staffIdsForDivisiStructure,
  type DivisiAssignment,
  type DivisiStructure,
  type SectionLabelPolicy,
  type SectionPlayingMode,
} from "./divisiTypes";

export type SectionModeSpan = {
  id: DivisiAssignmentId;
  instrumentId: InstrumentId;
  staffIds: StaffId[];
  start: GlobalRationalPosition;
  end?: GlobalRationalPosition;
  mode: SectionPlayingMode;
  assignment?: DivisiAssignment;
  labelPolicy?: SectionLabelPolicy;
  /** True when created via Phase 4.4 semantics-only commands. */
  semanticsOnly: boolean;
};

export function toSectionModeSpan(structure: DivisiStructure): SectionModeSpan {
  return {
    id: structure.id as unknown as DivisiAssignmentId,
    instrumentId: structure.instrumentId,
    staffIds: staffIdsForDivisiStructure(structure),
    start: {
      measureId: structure.start.measureId,
      position: {
        numerator: structure.start.position.numerator,
        denominator: structure.start.position.denominator,
      },
    },
    end: structure.end
      ? {
          measureId: structure.end.measureId,
          position: {
            numerator: structure.end.position.numerator,
            denominator: structure.end.position.denominator,
          },
        }
      : undefined,
    mode: normalizeSectionPlayingMode(structure.mode),
    assignment: structure.assignment
      ? {
          lanes: structure.assignment.lanes.map((lane) => ({
            laneId: lane.laneId,
            staffId: lane.staffId,
            voiceIds: lane.voiceIds ? [...lane.voiceIds] : undefined,
            label: lane.label,
          })),
        }
      : undefined,
    labelPolicy: structure.labelPolicy
      ? { ...structure.labelPolicy }
      : undefined,
    semanticsOnly: structure.semanticsOnly === true,
  };
}
