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

export type TopologyIdFactory = {
  nextInstrumentId(): InstrumentId;
  nextStaffId(): StaffId;
};

/**
 * Derive opaque InstrumentIds / StaffIds from the command-bus EditingIdFactory sequence.
 */
export function createTopologyIdFactory(
  idFactory: EditingIdFactory,
  options?: { instrumentPrefix?: string; staffPrefix?: string }
): TopologyIdFactory {
  const instrumentPrefix = options?.instrumentPrefix ?? "inst-topo";
  const staffPrefix = options?.staffPrefix ?? "staff-topo";
  return {
    nextInstrumentId() {
      const cmd = String(idFactory.nextCommandId());
      return asInstrumentId(`${instrumentPrefix}-${cmd}`);
    },
    nextStaffId() {
      const cmd = String(idFactory.nextCommandId());
      return asStaffId(`${staffPrefix}-${cmd}`);
    },
  };
}
