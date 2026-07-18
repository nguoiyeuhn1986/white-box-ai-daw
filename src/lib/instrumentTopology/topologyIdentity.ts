/**
 * Phase 3H.2 — Deterministic instrument/staff ID minting via EditingIdFactory.
 * Never uses crypto, Date.now, Math.random, or mutable globals.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  asInstrumentId,
  asStaffId,
  type InstrumentId,
  type StaffId,
} from "@/types/orchestralScore";
import { asDivisiStructureId, type DivisiStructureId } from "./divisiTypes";
import {
  asInstrumentChangeEventId,
  asInstrumentDoublingId,
  type InstrumentChangeEventId,
  type InstrumentDoublingId,
} from "./doublingChangeTypes";

export type TopologyIdFactory = {
  nextInstrumentId(): InstrumentId;
  nextStaffId(): StaffId;
  nextDivisiStructureId(): DivisiStructureId;
  nextInstrumentDoublingId(): InstrumentDoublingId;
  nextInstrumentChangeEventId(): InstrumentChangeEventId;
};

/**
 * Derive opaque InstrumentIds / StaffIds from the command-bus EditingIdFactory sequence.
 */
export function createTopologyIdFactory(
  idFactory: EditingIdFactory,
  options?: {
    instrumentPrefix?: string;
    staffPrefix?: string;
    divisiPrefix?: string;
    doublingPrefix?: string;
    changePrefix?: string;
  }
): TopologyIdFactory {
  const instrumentPrefix = options?.instrumentPrefix ?? "inst-topo";
  const staffPrefix = options?.staffPrefix ?? "staff-topo";
  const divisiPrefix = options?.divisiPrefix ?? "divisi-topo";
  const doublingPrefix = options?.doublingPrefix ?? "doubling-topo";
  const changePrefix = options?.changePrefix ?? "change-topo";
  return {
    nextInstrumentId() {
      const cmd = String(idFactory.nextCommandId());
      return asInstrumentId(`${instrumentPrefix}-${cmd}`);
    },
    nextStaffId() {
      const cmd = String(idFactory.nextCommandId());
      return asStaffId(`${staffPrefix}-${cmd}`);
    },
    nextDivisiStructureId() {
      const cmd = String(idFactory.nextCommandId());
      return asDivisiStructureId(`${divisiPrefix}-${cmd}`);
    },
    nextInstrumentDoublingId() {
      const cmd = String(idFactory.nextCommandId());
      return asInstrumentDoublingId(`${doublingPrefix}-${cmd}`);
    },
    nextInstrumentChangeEventId() {
      const cmd = String(idFactory.nextCommandId());
      return asInstrumentChangeEventId(`${changePrefix}-${cmd}`);
    },
  };
}
