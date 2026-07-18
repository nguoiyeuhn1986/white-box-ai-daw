/**
 * Phase 3J.1 — Deterministic layout-profile / directive ID minting.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  asEngravingDirectiveId,
  asLayoutProfileId,
  asPageTemplateId,
  type EngravingDirectiveId,
  type LayoutProfileId,
  type PageTemplateId,
} from "@/types/orchestralScore";

export type EngravingIdFactory = {
  nextLayoutProfileId(prefix?: string): LayoutProfileId;
  nextEngravingDirectiveId(prefix?: string): EngravingDirectiveId;
  nextPageTemplateId(prefix?: string): PageTemplateId;
};

export function createEngravingIdFactory(
  idFactory: EditingIdFactory,
  options?: {
    profilePrefix?: string;
    directivePrefix?: string;
    pageTemplatePrefix?: string;
  }
): EngravingIdFactory {
  const profilePrefix = options?.profilePrefix ?? "layout-profile";
  const directivePrefix = options?.directivePrefix ?? "engraving-directive";
  const pageTemplatePrefix = options?.pageTemplatePrefix ?? "page-template";
  return {
    nextLayoutProfileId(prefix?: string) {
      const cmd = String(idFactory.nextCommandId());
      return asLayoutProfileId(`${prefix ?? profilePrefix}-${cmd}`);
    },
    nextEngravingDirectiveId(prefix?: string) {
      const cmd = String(idFactory.nextCommandId());
      return asEngravingDirectiveId(`${prefix ?? directivePrefix}-${cmd}`);
    },
    nextPageTemplateId(prefix?: string) {
      const cmd = String(idFactory.nextCommandId());
      return asPageTemplateId(`${prefix ?? pageTemplatePrefix}-${cmd}`);
    },
  };
}
