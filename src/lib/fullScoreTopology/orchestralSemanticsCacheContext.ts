/**
 * Phase 4.9 — Orchestral semantics cache context (derived; never persists artifacts).
 */

import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import type { PitchDisplayMode } from "@/lib/engraving/systemRenderCacheKey";

export type OrchestralSemanticsCacheContextInput = {
  pitchMode: PitchDisplayMode | "concert" | "written";
  /** Effective instrument-change segment identity (stable IDs / revision). */
  effectiveInstrumentSegment: string;
  partDefinitionId: string | null;
  /** Cue projection revision stamp (directive collection hash / revision). */
  cueProjectionRevision: string;
  /** Divisi / section span semantics stamp. */
  divisiSectionSemantics: string;
  /** Percussion map revision / collection hash. */
  percussionMapRevision: string;
  /** Condensing policy / plan identity (never condensed notes). */
  condensingPolicyPlanIdentity: string;
  layoutProfileId: string | null;
};

/**
 * Deterministic cache context token for written/concert, cue, part, percussion
 * artifacts. Changing any field prevents stale reuse.
 */
export function buildOrchestralSemanticsCacheContextHash(
  input: OrchestralSemanticsCacheContextInput
): string {
  return contentHash(
    JSON.stringify({
      kind: "orchestral-semantics-cache-v1",
      pitchMode: input.pitchMode,
      effectiveInstrumentSegment: input.effectiveInstrumentSegment,
      partDefinitionId: input.partDefinitionId,
      cueProjectionRevision: input.cueProjectionRevision,
      divisiSectionSemantics: input.divisiSectionSemantics,
      percussionMapRevision: input.percussionMapRevision,
      condensingPolicyPlanIdentity: input.condensingPolicyPlanIdentity,
      layoutProfileId: input.layoutProfileId,
    })
  );
}

/** Hash percussion map collection without y / MIDI / samples. */
export function hashPercussionMapsForCache(
  maps: readonly {
    id: string;
    instrumentId: string;
    staffLineCount: number;
    sounds: readonly {
      id: string;
      pitched: boolean;
      display: {
        staffLine?: number;
        notehead: string;
        stemDirection?: string;
        label?: string;
      };
    }[];
  }[]
): string {
  const normalized = maps
    .map((m) => ({
      id: String(m.id),
      instrumentId: String(m.instrumentId),
      staffLineCount: m.staffLineCount,
      sounds: m.sounds.map((s) => ({
        id: String(s.id),
        pitched: s.pitched,
        staffLine: s.display.staffLine ?? null,
        notehead: s.display.notehead,
        stemDirection: s.display.stemDirection ?? "auto",
        label: s.display.label ?? null,
      })),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return contentHash(JSON.stringify(normalized));
}

/** Hash cue directives by stable IDs / ranges — never projected notes. */
export function hashCueDirectivesForCache(
  cues: readonly {
    id: string;
    destinationInstrumentId: string;
    destinationStaffId: string;
    source: { instrumentId: string };
  }[]
): string {
  const normalized = cues
    .map((c) => ({
      id: String(c.id),
      dest: String(c.destinationInstrumentId),
      staff: String(c.destinationStaffId),
      source: String(c.source.instrumentId),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return contentHash(JSON.stringify(normalized));
}

/** Hash part definitions by ID / instrument membership — never copied notes. */
export function hashPartDefinitionsForCache(
  parts: readonly {
    id: string;
    instrumentIds: readonly string[];
    pitchMode?: string;
    layoutProfileId?: string;
  }[]
): string {
  const normalized = parts
    .map((p) => ({
      id: String(p.id),
      instrumentIds: p.instrumentIds.map(String).sort(),
      pitchMode: p.pitchMode ?? null,
      layoutProfileId: p.layoutProfileId ? String(p.layoutProfileId) : null,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return contentHash(JSON.stringify(normalized));
}
