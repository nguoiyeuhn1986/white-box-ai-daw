/**
 * Phase 3H.2 — Document-shaped topology snapshot carried on history state.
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

export type ScoreTopologySnapshot = {
  instruments: InstrumentDefinition[];
  staves: StaffDefinition[];
  groups: ScoreGroup[];
  staffTrackMappings: StaffTrackMapping[];
  /** Phase 3H.5 — explicit divisi structures (optional on older snapshots). */
  divisiStructures?: DivisiStructure[];
};

export function cloneScoreTopologySnapshot(
  topology: Readonly<ScoreTopologySnapshot>
): ScoreTopologySnapshot {
  const cloned = JSON.parse(JSON.stringify(topology)) as ScoreTopologySnapshot;
  if (topology.divisiStructures) {
    cloned.divisiStructures = topology.divisiStructures.map(cloneDivisiStructure);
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
