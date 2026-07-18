/**
 * Phase 3J.1 — Deterministic layout-profile / directive ID minting.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  asEngravingDirectiveId,
  asLayoutProfileId,
  type EngravingDirectiveId,
  type LayoutProfileId,
} from "@/types/orchestralScore";

export type EngravingIdFactory = {
  nextLayoutProfileId(prefix?: string): LayoutProfileId;
  nextEngravingDirectiveId(prefix?: string): EngravingDirectiveId;
};

export function createEngravingIdFactory(
  idFactory: EditingIdFactory,
  options?: { profilePrefix?: string; directivePrefix?: string }
): EngravingIdFactory {
  const profilePrefix = options?.profilePrefix ?? "layout-profile";
  const directivePrefix = options?.directivePrefix ?? "engraving-directive";
  return {
    nextLayoutProfileId(prefix?: string) {
      const cmd = String(idFactory.nextCommandId());
      return asLayoutProfileId(`${prefix ?? profilePrefix}-${cmd}`);
    },
    nextEngravingDirectiveId(prefix?: string) {
      const cmd = String(idFactory.nextCommandId());
      return asEngravingDirectiveId(`${prefix ?? directivePrefix}-${cmd}`);
    },
  };
}
