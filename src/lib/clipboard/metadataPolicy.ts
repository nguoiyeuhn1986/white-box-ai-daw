/**
 * Phase 3E.6 — Clipboard metadata dependency policy.
 *
 * Classifies supported metadata and controls omit vs reject behavior.
 * Does not invent new notation types.
 */

export type ClipboardMetadataPolicy =
  | "notesOnly"
  | "completeDependencies"
  | "strictComplete";

export type ClipboardMetadataClass =
  | "noteAttached"
  | "noteRelation"
  | "group"
  | "staffTime";

export const NOTE_ATTACHED_KINDS = Object.freeze([
  "articulation",
  "singleTremolo",
] as const);

export const NOTE_RELATION_KINDS = Object.freeze([
  "tie",
  "slur",
  "arpeggio",
  "betweenTremolo",
  "glissando",
] as const);

export const GROUP_METADATA_KINDS = Object.freeze([
  "tuplet",
  "beam",
  "crossStaffBeam",
] as const);

export const STAFF_TIME_KINDS = Object.freeze([
  "dynamic",
  "hairpin",
  "expressionText",
  "pedal",
  "ottava",
] as const);

export function defaultClipboardMetadataPolicy(): ClipboardMetadataPolicy {
  return "completeDependencies";
}

/**
 * Resolve effective policy from legacy includeSupportedMetadata + optional override.
 */
export function resolveClipboardMetadataPolicy(input: {
  includeSupportedMetadata?: boolean;
  metadataPolicy?: ClipboardMetadataPolicy;
}): ClipboardMetadataPolicy {
  if (input.metadataPolicy) return input.metadataPolicy;
  if (input.includeSupportedMetadata === false) return "notesOnly";
  if (input.includeSupportedMetadata === true) {
    return "completeDependencies";
  }
  return defaultClipboardMetadataPolicy();
}

export function classifyClipboardMetadataKind(
  kind: string
): ClipboardMetadataClass | null {
  if ((NOTE_ATTACHED_KINDS as readonly string[]).includes(kind)) {
    return "noteAttached";
  }
  if ((NOTE_RELATION_KINDS as readonly string[]).includes(kind)) {
    return "noteRelation";
  }
  if ((GROUP_METADATA_KINDS as readonly string[]).includes(kind)) {
    return "group";
  }
  if ((STAFF_TIME_KINDS as readonly string[]).includes(kind)) {
    return "staffTime";
  }
  return null;
}
