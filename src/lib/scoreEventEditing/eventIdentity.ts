/**
 * Phase 3I.1 — Deterministic ScoreEventId minting via EditingIdFactory.
 * Never uses crypto, Date.now, Math.random, or mutable globals.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  asScoreEventId,
  type ScoreEventId,
} from "@/types/orchestralScore";

export type ScoreEventIdFactory = {
  nextScoreEventId(prefix?: string): ScoreEventId;
};

export function createScoreEventIdFactory(
  idFactory: EditingIdFactory,
  options?: { prefix?: string }
): ScoreEventIdFactory {
  const defaultPrefix = options?.prefix ?? "score-event";
  return {
    nextScoreEventId(prefix?: string) {
      const cmd = String(idFactory.nextCommandId());
      return asScoreEventId(`${prefix ?? defaultPrefix}-${cmd}`);
    },
  };
}
