/**
 * Phase 4.1 — Opaque identity helpers for orchestral semantics placeholders.
 * Reuses EditingIdFactory; never mints IDs from display names or indices.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import {
  asCondensingGroupId,
  asCueDirectiveId,
  asPercussionMapId,
  asPercussionSoundId,
  type CondensingGroupId,
  type CueDirectiveId,
  type PercussionMapId,
  type PercussionSoundId,
} from "./types";

export type OrchestralSemanticsIdFactory = {
  nextCueDirectiveId(): CueDirectiveId;
  nextCondensingGroupId(): CondensingGroupId;
  nextPercussionMapId(): PercussionMapId;
  nextPercussionSoundId(): PercussionSoundId;
};

export function createOrchestralSemanticsIdFactory(
  idFactory: EditingIdFactory
): OrchestralSemanticsIdFactory {
  return {
    nextCueDirectiveId() {
      return asCueDirectiveId(`cue-directive-${idFactory.nextCommandId()}`);
    },
    nextCondensingGroupId() {
      return asCondensingGroupId(`condensing-group-${idFactory.nextCommandId()}`);
    },
    nextPercussionMapId() {
      return asPercussionMapId(`percussion-map-${idFactory.nextCommandId()}`);
    },
    nextPercussionSoundId() {
      return asPercussionSoundId(`percussion-sound-${idFactory.nextCommandId()}`);
    },
  };
}
