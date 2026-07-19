/**
 * Phase 3H.2–3H.5 — Registry for instrument topology mutations.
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
import { registerDivisiStructureHandlers } from "./divisiStructureCommands";
import { registerSectionModeSpanHandlers } from "./sectionModeSpanCommands";
import { registerCueDirectiveHandlers } from "./cueDirectiveCommands";
import { registerPartDefinitionHandlers } from "./partDefinitionCommands";
import { registerCondensingGroupHandlers } from "./condensingGroupCommands";
import { registerPercussionMapHandlers } from "./percussionMapCommands";
import { registerDoublingChangeHandlers } from "./doublingChangeCommands";
import { registerStaffPolicyHandlers } from "./staffPolicyCommands";
import { registerInstrumentVisibilityHandlers } from "./instrumentVisibilityCommand";

export function registerAddRemoveInstrumentHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerAddInstrumentHandlers(registry);
  registerRemoveInstrumentHandlers(registry);
  registerReorderInstrumentHandlers(registry);
  registerReorderFamilyHandlers(registry);
  registerAddAuxiliaryStaffHandlers(registry);
  registerRemoveAuxiliaryStaffHandlers(registry);
  registerDivisiStructureHandlers(registry);
  registerSectionModeSpanHandlers(registry);
  registerCueDirectiveHandlers(registry);
  registerPartDefinitionHandlers(registry);
  registerCondensingGroupHandlers(registry);
  registerPercussionMapHandlers(registry);
  registerDoublingChangeHandlers(registry);
  registerStaffPolicyHandlers(registry);
  registerInstrumentVisibilityHandlers(registry);
}

export function createAddRemoveInstrumentRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerAddRemoveInstrumentHandlers(registry);
  return registry;
}

/** Alias — full instrument topology mutation registry (3H.2–3H.5). */
export const createTopologyInstrumentRegistry =
  createAddRemoveInstrumentRegistry;
