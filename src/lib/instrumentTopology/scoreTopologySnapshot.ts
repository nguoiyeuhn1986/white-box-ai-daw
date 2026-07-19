/**
 * Phase 3H.7 — Document-shaped topology snapshot carried on history state.
 * (Extends 3H.2–3H.6 snapshot with transposition / clef / staff-type policies.)
 */

import type {
  InstrumentDefinition,
  ScoreGroup,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import {
  cloneDivisiStructure,
  type DivisiStructure,
} from "./divisiTypes";
import {
  cloneInstrumentChangeEvent,
  cloneInstrumentDoublingDefinition,
  type InstrumentChangeEvent,
  type InstrumentDoublingDefinition,
} from "./doublingChangeTypes";
import {
  cloneCueDirective,
  type CueDirective,
} from "./cueDirectiveTypes";
import {
  clonePartDefinition,
  type PartDefinition,
} from "./partDefinitionTypes";
import {
  cloneCondensingGroup,
  type CondensingGroup,
} from "./condensingTypes";
import {
  clonePercussionMap,
  type PercussionMap,
} from "./percussionMapTypes";
import {
  cloneInstrumentTranspositionPolicyRecord,
  cloneStaffClefPolicyRecord,
  cloneStaffTypePolicyRecord,
  type InstrumentTranspositionPolicyRecord,
  type StaffClefPolicyRecord,
  type StaffTypePolicyRecord,
} from "./staffPolicyTypes";

export type ScoreTopologySnapshot = {
  instruments: InstrumentDefinition[];
  staves: StaffDefinition[];
  groups: ScoreGroup[];
  staffTrackMappings: StaffTrackMapping[];
  /** Phase 3H.5 — explicit divisi structures (optional on older snapshots). */
  divisiStructures?: DivisiStructure[];
  /** Phase 3H.6 — doubling definitions (optional on older snapshots). */
  instrumentDoublings?: InstrumentDoublingDefinition[];
  /** Phase 3H.6 — timed instrument-change events (optional on older snapshots). */
  instrumentChanges?: InstrumentChangeEvent[];
  /** Phase 4.5 — cue directives (references only; optional on older snapshots). */
  cueDirectives?: CueDirective[];
  /** Phase 4.6 — part definitions (projections only; optional on older snapshots). */
  partDefinitions?: PartDefinition[];
  /** Phase 4.7 — condensing groups (definitions only; optional on older snapshots). */
  condensingGroups?: CondensingGroup[];
  /** Phase 4.8 — percussion notation maps (optional on older snapshots). */
  percussionMaps?: PercussionMap[];
  /** Phase 3H.7 — transposition display policies. */
  instrumentTranspositionPolicies?: InstrumentTranspositionPolicyRecord[];
  /** Phase 3H.7 — staff default clef policies. */
  staffClefPolicies?: StaffClefPolicyRecord[];
  /** Phase 3H.7 — staff engraving type policies. */
  staffTypePolicies?: StaffTypePolicyRecord[];
};

export function cloneScoreTopologySnapshot(
  topology: Readonly<ScoreTopologySnapshot>
): ScoreTopologySnapshot {
  const cloned = JSON.parse(JSON.stringify(topology)) as ScoreTopologySnapshot;
  if (topology.divisiStructures) {
    cloned.divisiStructures = topology.divisiStructures.map(cloneDivisiStructure);
  }
  if (topology.instrumentDoublings) {
    cloned.instrumentDoublings = topology.instrumentDoublings.map(
      cloneInstrumentDoublingDefinition
    );
  }
  if (topology.instrumentChanges) {
    cloned.instrumentChanges = topology.instrumentChanges.map(
      cloneInstrumentChangeEvent
    );
  }
  if (topology.cueDirectives) {
    cloned.cueDirectives = topology.cueDirectives.map(cloneCueDirective);
  }
  if (topology.partDefinitions) {
    cloned.partDefinitions = topology.partDefinitions.map(clonePartDefinition);
  }
  if (topology.condensingGroups) {
    cloned.condensingGroups = topology.condensingGroups.map(cloneCondensingGroup);
  }
  if (topology.percussionMaps) {
    cloned.percussionMaps = topology.percussionMaps.map(clonePercussionMap);
  }
  if (topology.instrumentTranspositionPolicies) {
    cloned.instrumentTranspositionPolicies =
      topology.instrumentTranspositionPolicies.map(
        cloneInstrumentTranspositionPolicyRecord
      );
  }
  if (topology.staffClefPolicies) {
    cloned.staffClefPolicies = topology.staffClefPolicies.map(
      cloneStaffClefPolicyRecord
    );
  }
  if (topology.staffTypePolicies) {
    cloned.staffTypePolicies = topology.staffTypePolicies.map(
      cloneStaffTypePolicyRecord
    );
  }
  return cloned;
}

export function emptyScoreTopologySnapshot(): ScoreTopologySnapshot {
  return {
    instruments: [],
    staves: [],
    groups: [],
    staffTrackMappings: [],
    divisiStructures: [],
    instrumentDoublings: [],
    instrumentChanges: [],
    cueDirectives: [],
    partDefinitions: [],
    condensingGroups: [],
    percussionMaps: [],
    instrumentTranspositionPolicies: [],
    staffClefPolicies: [],
    staffTypePolicies: [],
  };
}

export function orderedInstruments(
  topology: Readonly<ScoreTopologySnapshot>
): InstrumentDefinition[] {
  return [...topology.instruments].sort((a, b) => {
    if (a.scoreOrder !== b.scoreOrder) return a.scoreOrder - b.scoreOrder;
    return String(a.id).localeCompare(String(b.id));
  });
}

export function reindexInstrumentScoreOrders(
  instruments: readonly InstrumentDefinition[]
): InstrumentDefinition[] {
  return instruments.map((instrument, index) => ({
    ...instrument,
    scoreOrder: (index + 1) * 10,
  }));
}

export function listDivisiStructures(
  topology: Readonly<ScoreTopologySnapshot>
): DivisiStructure[] {
  return [...(topology.divisiStructures ?? [])];
}

export function listInstrumentDoublings(
  topology: Readonly<ScoreTopologySnapshot>
): InstrumentDoublingDefinition[] {
  return [...(topology.instrumentDoublings ?? [])];
}

export function listInstrumentChanges(
  topology: Readonly<ScoreTopologySnapshot>
): InstrumentChangeEvent[] {
  return [...(topology.instrumentChanges ?? [])];
}

export function listCueDirectives(
  topology: Readonly<ScoreTopologySnapshot>
): CueDirective[] {
  return [...(topology.cueDirectives ?? [])];
}

export function listPartDefinitions(
  topology: Readonly<ScoreTopologySnapshot>
): PartDefinition[] {
  return [...(topology.partDefinitions ?? [])].map(clonePartDefinition);
}

export function listCondensingGroups(
  topology: Readonly<ScoreTopologySnapshot>
): CondensingGroup[] {
  return [...(topology.condensingGroups ?? [])].map(cloneCondensingGroup);
}

export function listPercussionMapsFromSnapshot(
  topology: Readonly<ScoreTopologySnapshot>
): PercussionMap[] {
  return [...(topology.percussionMaps ?? [])].map(clonePercussionMap);
}

export function listInstrumentTranspositionPolicies(
  topology: Readonly<ScoreTopologySnapshot>
): InstrumentTranspositionPolicyRecord[] {
  return [...(topology.instrumentTranspositionPolicies ?? [])];
}

export function listStaffClefPolicies(
  topology: Readonly<ScoreTopologySnapshot>
): StaffClefPolicyRecord[] {
  return [...(topology.staffClefPolicies ?? [])];
}

export function listStaffTypePolicies(
  topology: Readonly<ScoreTopologySnapshot>
): StaffTypePolicyRecord[] {
  return [...(topology.staffTypePolicies ?? [])];
}
