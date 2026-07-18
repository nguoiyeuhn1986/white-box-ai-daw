/**
 * Phase 3H.2–3H.4 — Registry for instrument topology add/remove/reorder/auxiliary staff.
 */

import {
  createEditCommandRegistry,
  type CommandBusHistoryState,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus";
import { registerAddInstrumentHandlers } from "./addInstrumentCommand";
import { registerRemoveInstrumentHandlers } from "./removeInstrumentCommand";
import { registerReorderInstrumentHandlers } from "./reorderInstrumentCommand";
import { registerReorderFamilyHandlers } from "./reorderFamilyCommand";
import { registerAddAuxiliaryStaffHandlers } from "./addAuxiliaryStaffCommand";
import { registerRemoveAuxiliaryStaffHandlers } from "./removeAuxiliaryStaffCommand";

export function registerAddRemoveInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerAddInstrumentHandlers(registry);
  registerRemoveInstrumentHandlers(registry);
  registerReorderInstrumentHandlers(registry);
  registerReorderFamilyHandlers(registry);
  registerAddAuxiliaryStaffHandlers(registry);
  registerRemoveAuxiliaryStaffHandlers(registry);
}

export function createAddRemoveInstrumentRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerAddRemoveInstrumentHandlers(registry);
  return registry;
}

/** Alias — full instrument topology mutation registry (3H.2–3H.4). */
export const createTopologyInstrumentRegistry =
  createAddRemoveInstrumentRegistry;
