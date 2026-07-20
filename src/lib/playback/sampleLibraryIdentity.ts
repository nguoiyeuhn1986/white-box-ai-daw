/**
 * Phase 6.5 — Branded sample-library IDs (backend-neutral, serializable).
 */

export type SampleLibraryId = string & { readonly __brand: "SampleLibraryId" };
export type SampleLibraryInstrumentId = string & {
  readonly __brand: "SampleLibraryInstrumentId";
};
export type SampleArticulationMapId = string & {
  readonly __brand: "SampleArticulationMapId";
};
export type SampleArticulationMapEntryId = string & {
  readonly __brand: "SampleArticulationMapEntryId";
};

export function asSampleLibraryId(value: string): SampleLibraryId {
  return value as SampleLibraryId;
}

export function asSampleLibraryInstrumentId(
  value: string
): SampleLibraryInstrumentId {
  return value as SampleLibraryInstrumentId;
}

export function asSampleArticulationMapId(
  value: string
): SampleArticulationMapId {
  return value as SampleArticulationMapId;
}

export function asSampleArticulationMapEntryId(
  value: string
): SampleArticulationMapEntryId {
  return value as SampleArticulationMapEntryId;
}

/** Built-in deterministic mock library id for tests and fallback. */
export const BUILTIN_MOCK_SAMPLE_LIBRARY_ID = asSampleLibraryId(
  "lib-builtin-mock"
);
