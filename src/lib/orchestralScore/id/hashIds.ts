/** FNV-1a 32-bit deterministic hash for stable migration IDs */
export function stableHash(...parts: (string | number)[]): string {
  let h = 2166136261;
  const s = parts.join("\0");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `h${(h >>> 0).toString(16).padStart(8, "0")}`;
}

export function migrationMeasureId(
  projectId: string,
  originalOrder: number
): string {
  return stableHash(projectId, "legacy-measure", originalOrder);
}

export function migrationInstrumentId(
  projectId: string,
  templateKey: string,
  instanceIndex: number
): string {
  return stableHash(projectId, templateKey, instanceIndex);
}

export function migrationStaffId(
  projectId: string,
  instrumentId: string,
  staffIndex: number
): string {
  return stableHash(projectId, instrumentId, staffIndex);
}

export function migrationGroupId(projectId: string, groupKey: string): string {
  return stableHash(projectId, "group", groupKey);
}

export function backfillNoteId(
  projectId: string,
  trackFamily: string,
  index: number,
  suffix = ""
): string {
  return stableHash(projectId, trackFamily, index, "note-id-backfill", suffix);
}

export function contentHash(data: unknown): string {
  return stableHash(JSON.stringify(data));
}
