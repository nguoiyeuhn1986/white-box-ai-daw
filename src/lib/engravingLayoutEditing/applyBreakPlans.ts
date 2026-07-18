/**
 * Phase 3J.2 — Apply break / keep-together plans to command-bus history state.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { EngravingDirective, LayoutProfile } from "./types";

export function applyEngravingDirectiveMutation(
  state: CommandBusHistoryState,
  input: {
    directives: readonly EngravingDirective[];
    layoutProfiles?: readonly LayoutProfile[];
  }
): CommandBusHistoryState {
  return {
    ...state,
    engravingDirectives: Object.freeze([...input.directives]),
    ...(input.layoutProfiles
      ? { layoutProfiles: Object.freeze([...input.layoutProfiles]) }
      : state.layoutProfiles
        ? { layoutProfiles: state.layoutProfiles }
        : {}),
  };
}
