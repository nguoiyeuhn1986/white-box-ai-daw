/**
 * Phase 3H.2 — Registry for ADD_INSTRUMENT_V1 / REMOVE_INSTRUMENT_V1.
 */

import {
  createEditCommandRegistry,
  type CommandBusHistoryState,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus";
import { registerAddInstrumentHandlers } from "./addInstrumentCommand";
import { registerRemoveInstrumentHandlers } from "./removeInstrumentCommand";

export function registerAddRemoveInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerAddInstrumentHandlers(registry);
  registerRemoveInstrumentHandlers(registry);
}

export function createAddRemoveInstrumentRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerAddRemoveInstrumentHandlers(registry);
  return registry;
}
