/**
 * Phase 3H.9 — Idempotent topology field migration for persistence.
 * Legacy projects receive empty topology collections; no duplicate minting.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";

/**
 * Normalize optional Phase 3H topology collections on a document.
 * Safe to call repeatedly (idempotent). Preserves unknown compatible fields
 * via object spread. Does not invent instruments or remint IDs.
 */
export function migrateOrchestralTopologyFields(
  document: OrchestralScoreDocument
): OrchestralScoreDocument {
  return {
    ...document,
    divisiStructures: document.divisiStructures ?? [],
    instrumentDoublings: document.instrumentDoublings ?? [],
    instrumentChanges: document.instrumentChanges ?? [],
    cueDirectives: document.cueDirectives ?? [],
    partDefinitions: document.partDefinitions ?? [],
    condensingGroups: document.condensingGroups ?? [],
    percussionMaps: document.percussionMaps ?? [],
    instrumentTranspositionPolicies:
      document.instrumentTranspositionPolicies ?? [],
    staffClefPolicies: document.staffClefPolicies ?? [],
    staffTypePolicies: document.staffTypePolicies ?? [],
  };
}

/**
 * True when a second migrate call is a deep-equal no-op for topology slices.
 */
export function isTopologyMigrationIdempotent(
  document: OrchestralScoreDocument
): boolean {
  const once = migrateOrchestralTopologyFields(document);
  const twice = migrateOrchestralTopologyFields(once);
  return (
    JSON.stringify({
      divisiStructures: once.divisiStructures,
      instrumentDoublings: once.instrumentDoublings,
      instrumentChanges: once.instrumentChanges,
      cueDirectives: once.cueDirectives,
      partDefinitions: once.partDefinitions,
      condensingGroups: once.condensingGroups,
      percussionMaps: once.percussionMaps,
      instrumentTranspositionPolicies: once.instrumentTranspositionPolicies,
      staffClefPolicies: once.staffClefPolicies,
      staffTypePolicies: once.staffTypePolicies,
      instruments: once.instruments.map((i) => i.id),
      staves: once.staves.map((s) => s.id),
    }) ===
    JSON.stringify({
      divisiStructures: twice.divisiStructures,
      instrumentDoublings: twice.instrumentDoublings,
      instrumentChanges: twice.instrumentChanges,
      cueDirectives: twice.cueDirectives,
      partDefinitions: twice.partDefinitions,
      condensingGroups: twice.condensingGroups,
      percussionMaps: twice.percussionMaps,
      instrumentTranspositionPolicies: twice.instrumentTranspositionPolicies,
      staffClefPolicies: twice.staffClefPolicies,
      staffTypePolicies: twice.staffTypePolicies,
      instruments: twice.instruments.map((i) => i.id),
      staves: twice.staves.map((s) => s.id),
    })
  );
}
