/**
 * Phase 7.9 — Export job identity helpers.
 */

export type ExportJobId = string & { readonly __brand: "ExportJobId" };

export function asExportJobId(id: string): ExportJobId {
  return id as ExportJobId;
}

let exportJobSequence = 0;

export function createExportJobId(prefix = "export-job"): ExportJobId {
  exportJobSequence += 1;
  return asExportJobId(`${prefix}:${exportJobSequence}`);
}

export function resetExportJobIdSequenceForTests(): void {
  exportJobSequence = 0;
}
