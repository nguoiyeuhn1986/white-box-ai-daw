/**
 * Phase 2F.3C — Voice geometry hitbox registry for Current Part.
 * Cleared on part switch / full re-render so stale voice targets never linger.
 */

export type PartVoiceHitbox = {
  noteId: string;
  voiceId: string;
  staffId: string;
  staffIndex: number;
  measureIndex: number;
  onsetInMeasure: number;
};

export type PartVoiceHitboxRegistry = {
  instrumentId: string | null;
  byNoteId: Map<string, PartVoiceHitbox>;
};

export function createEmptyVoiceHitboxRegistry(): PartVoiceHitboxRegistry {
  return {
    instrumentId: null,
    byNoteId: new Map(),
  };
}

/** Drop all voice hitboxes (part switch / topology change). */
export function clearVoiceHitboxes(
  registry: PartVoiceHitboxRegistry
): PartVoiceHitboxRegistry {
  registry.byNoteId.clear();
  registry.instrumentId = null;
  return registry;
}

/**
 * Rebuild hitboxes for the active instrument from prepared voice measures.
 * Always clears first so a part switch cannot leave stale entries.
 */
export function rebuildVoiceHitboxesForPart(input: {
  registry: PartVoiceHitboxRegistry;
  instrumentId: string;
  voices: readonly {
    voiceId: string | { toString(): string };
    staffId: string | { toString(): string };
    staffIndex: number;
    measureIndex: number;
    tickables: readonly {
      kind: string;
      noteIds?: readonly string[];
      onsetInMeasure: number;
    }[];
  }[];
}): PartVoiceHitboxRegistry {
  clearVoiceHitboxes(input.registry);
  input.registry.instrumentId = input.instrumentId;

  for (const voice of input.voices) {
    for (const tickable of voice.tickables) {
      if (tickable.kind !== "note" || !tickable.noteIds) continue;
      for (const noteId of tickable.noteIds) {
        input.registry.byNoteId.set(noteId, {
          noteId,
          voiceId: String(voice.voiceId),
          staffId: String(voice.staffId),
          staffIndex: voice.staffIndex,
          measureIndex: voice.measureIndex,
          onsetInMeasure: tickable.onsetInMeasure,
        });
      }
    }
  }

  return input.registry;
}
