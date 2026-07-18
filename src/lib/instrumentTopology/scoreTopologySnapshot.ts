/**
 * Phase 3H.2 — Document-shaped topology snapshot carried on history state.
 */

import type {
  InstrumentDefinition,
  ScoreGroup,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";

export type ScoreTopologySnapshot = {
  instruments: InstrumentDefinition[];
  staves: StaffDefinition[];
  groups: ScoreGroup[];
  staffTrackMappings: StaffTrackMapping[];
};

export function cloneScoreTopologySnapshot(
  topology: Readonly<ScoreTopologySnapshot>
): ScoreTopologySnapshot {
  return JSON.parse(JSON.stringify(topology)) as ScoreTopologySnapshot;
}

export function emptyScoreTopologySnapshot(): ScoreTopologySnapshot {
  return {
    instruments: [],
    staves: [],
    groups: [],
    staffTrackMappings: [],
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
