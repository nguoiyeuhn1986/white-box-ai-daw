/**
 * Phase 3H.2–3H.3 — Registry for instrument topology add/remove/reorder.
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

export function registerAddRemoveInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerAddInstrumentHandlers(registry);
  registerRemoveInstrumentHandlers(registry);
  registerReorderInstrumentHandlers(registry);
  registerReorderFamilyHandlers(registry);
}

export function createAddRemoveInstrumentRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerAddRemoveInstrumentHandlers(registry);
  return registry;
}

/** Alias — full instrument topology mutation registry (3H.2+3H.3). */
export const createTopologyInstrumentRegistry =
  createAddRemoveInstrumentRegistry;
