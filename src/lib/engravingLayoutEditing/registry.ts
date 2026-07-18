/**
 * Phase 3J.9 — Unified engraving-layout command registry (all 3J families).
 */

import {
  createEditCommandRegistry,
  type CommandBusHistoryState,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus";
import { registerBreakDirectiveHandlers } from "./breakCommands";
import { registerVisibilityDirectiveHandlers } from "./visibilityCommands";
import { registerSpacingDirectiveHandlers } from "./spacingCommands";
import { registerHorizontalSpacingDirectiveHandlers } from "./horizontalSpacingCommands";
import { registerStaffGroupDirectiveHandlers } from "./staffGroupCommands";
import { registerMultimeasureRestDirectiveHandlers } from "./multimeasureRestCommands";
import { registerPageTemplateDirectiveHandlers } from "./pageTemplateCommands";

export function registerEngravingLayoutEditingHandlers(
  registry: EditCommandRegistry<CommandBusHistoryState>
): void {
  registerBreakDirectiveHandlers(registry);
  registerVisibilityDirectiveHandlers(registry);
  registerSpacingDirectiveHandlers(registry);
  registerHorizontalSpacingDirectiveHandlers(registry);
  registerStaffGroupDirectiveHandlers(registry);
  registerMultimeasureRestDirectiveHandlers(registry);
  registerPageTemplateDirectiveHandlers(registry);
}

export function createEngravingLayoutEditingRegistry(): EditCommandRegistry<CommandBusHistoryState> {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerEngravingLayoutEditingHandlers(registry);
  return registry;
}
