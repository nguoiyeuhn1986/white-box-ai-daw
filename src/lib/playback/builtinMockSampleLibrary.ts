/**
 * Phase 6.5 — Deterministic built-in mock sample library for tests and fallback.
 *
 * No installed content, VST3, Kontakt, audio device, or filesystem paths.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  asSampleArticulationMapEntryId,
  asSampleArticulationMapId,
  asSampleLibraryInstrumentId,
  BUILTIN_MOCK_SAMPLE_LIBRARY_ID,
} from "./sampleLibraryIdentity";
import type {
  SampleArticulationMap,
  SampleLibraryDescriptor,
  SampleLibraryInstrumentDescriptor,
  SampleLibraryRegistry,
} from "./sampleLibraryTypes";
import type { ArticulationCategory } from "./interpretationTypes";

function categories(
  ...items: ArticulationCategory[]
): readonly ArticulationCategory[] {
  return items;
}

export const BUILTIN_MOCK_VIOLIN_INSTRUMENT_ID = asSampleLibraryInstrumentId(
  "mock-violin"
);
export const BUILTIN_MOCK_TRUMPET_INSTRUMENT_ID = asSampleLibraryInstrumentId(
  "mock-trumpet"
);
export const BUILTIN_MOCK_FLUTE_INSTRUMENT_ID = asSampleLibraryInstrumentId(
  "mock-flute"
);
export const BUILTIN_MOCK_TIMPANI_INSTRUMENT_ID = asSampleLibraryInstrumentId(
  "mock-timpani"
);

export const BUILTIN_MOCK_VIOLIN_MAP_ID = asSampleArticulationMapId(
  "map-mock-violin"
);
export const BUILTIN_MOCK_TRUMPET_MAP_ID = asSampleArticulationMapId(
  "map-mock-trumpet"
);
export const BUILTIN_MOCK_FLUTE_MAP_ID = asSampleArticulationMapId(
  "map-mock-flute"
);
export const BUILTIN_MOCK_TIMPANI_MAP_ID = asSampleArticulationMapId(
  "map-mock-timpani"
);

function violinMap(
  fallbackPolicy: SampleArticulationMap["fallbackPolicy"]
): SampleArticulationMap {
  return Object.freeze({
    id: BUILTIN_MOCK_VIOLIN_MAP_ID,
    sampleLibraryInstrumentId: BUILTIN_MOCK_VIOLIN_INSTRUMENT_ID,
    fallbackPolicy,
    entries: Object.freeze([
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-vln-sustain"),
        semanticState: Object.freeze({
          category: "normal" as const,
          preferredCapability: "sustain",
        }),
        activation: Object.freeze({
          kind: "keyswitch" as const,
          note: "C1",
        }),
        priority: 10,
      }),
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-vln-staccato"),
        semanticState: Object.freeze({
          articulations: Object.freeze(["staccato" as const]),
          category: "staccato" as const,
          preferredCapability: "detached",
        }),
        activation: Object.freeze({
          kind: "keyswitch" as const,
          note: "C#1",
        }),
        priority: 50,
      }),
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-vln-legato"),
        semanticState: Object.freeze({
          legatoToNext: true,
          preferredCapability: "sustain",
        }),
        activation: Object.freeze({
          kind: "dedicatedChannel" as const,
          channel: 2,
        }),
        priority: 40,
      }),
    ]),
  });
}

function trumpetMap(): SampleArticulationMap {
  return Object.freeze({
    id: BUILTIN_MOCK_TRUMPET_MAP_ID,
    sampleLibraryInstrumentId: BUILTIN_MOCK_TRUMPET_INSTRUMENT_ID,
    fallbackPolicy: "sustainFallback" as const,
    entries: Object.freeze([
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-tpt-sustain"),
        semanticState: Object.freeze({
          category: "normal" as const,
          preferredCapability: "sustain",
        }),
        activation: Object.freeze({
          kind: "program" as const,
          program: 0,
        }),
        priority: 10,
      }),
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-tpt-marcato"),
        semanticState: Object.freeze({
          articulations: Object.freeze(["marcato" as const]),
          category: "marcato" as const,
          preferredCapability: "marcato",
        }),
        activation: Object.freeze({
          kind: "controlChange" as const,
          controller: 1,
          value: 127,
        }),
        priority: 60,
      }),
    ]),
  });
}

function fluteMap(): SampleArticulationMap {
  return Object.freeze({
    id: BUILTIN_MOCK_FLUTE_MAP_ID,
    sampleLibraryInstrumentId: BUILTIN_MOCK_FLUTE_INSTRUMENT_ID,
    fallbackPolicy: "nearestSupported" as const,
    entries: Object.freeze([
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-flt-sustain"),
        semanticState: Object.freeze({
          category: "normal" as const,
        }),
        activation: Object.freeze({
          kind: "keyswitch" as const,
          note: "D1",
        }),
        priority: 10,
      }),
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-flt-legato"),
        semanticState: Object.freeze({
          legatoToNext: true,
          legatoFromPrevious: true,
          preferredCapability: "sustain",
        }),
        activation: Object.freeze({
          kind: "pluginParameter" as const,
          parameterId: "legato-mode",
          value: 1,
        }),
        priority: 45,
      }),
    ]),
  });
}

function timpaniMap(): SampleArticulationMap {
  return Object.freeze({
    id: BUILTIN_MOCK_TIMPANI_MAP_ID,
    sampleLibraryInstrumentId: BUILTIN_MOCK_TIMPANI_INSTRUMENT_ID,
    fallbackPolicy: "reject" as const,
    entries: Object.freeze([
      Object.freeze({
        id: asSampleArticulationMapEntryId("mock-timp-hit"),
        semanticState: Object.freeze({
          category: "normal" as const,
          techniqueTags: Object.freeze(["hit"]),
        }),
        activation: Object.freeze({
          kind: "program" as const,
          program: 48,
        }),
        priority: 10,
      }),
    ]),
  });
}

export function createBuiltinMockSampleLibraryDescriptor(): SampleLibraryDescriptor {
  return Object.freeze({
    id: BUILTIN_MOCK_SAMPLE_LIBRARY_ID,
    vendor: "WhiteBox",
    name: "Built-in Mock Orchestra",
    version: "1.0.0",
    engineType: "builtinSampler",
    instruments: Object.freeze([
      Object.freeze({
        id: BUILTIN_MOCK_VIOLIN_INSTRUMENT_ID,
        canonicalInstrumentCandidates: Object.freeze([
          "violin1" as InstrumentId,
          "violin2" as InstrumentId,
        ]),
        presetReference: Object.freeze({
          kind: "builtin" as const,
          reference: "mock://violin",
        }),
        supportedArticulations: Object.freeze([
          Object.freeze({
            id: "sustain",
            label: "Sustain",
            categories: categories("normal"),
            preferredCapabilities: Object.freeze(["sustain"]),
          }),
          Object.freeze({
            id: "staccato",
            label: "Staccato",
            categories: categories("staccato"),
            preferredCapabilities: Object.freeze(["detached"]),
          }),
        ]),
        dynamicControl: Object.freeze({
          kind: "velocity" as const,
          curve: "linear" as const,
        }),
        expressionControl: Object.freeze({
          kind: "controlChange" as const,
          controller: 11,
        }),
        legatoCapability: Object.freeze({
          supported: true,
          overlapPolicy: "standard" as const,
        }),
      }),
      Object.freeze({
        id: BUILTIN_MOCK_TRUMPET_INSTRUMENT_ID,
        canonicalInstrumentCandidates: Object.freeze([
          "trumpet1" as InstrumentId,
        ]),
        presetReference: Object.freeze({
          kind: "versioned" as const,
          reference: "mock://trumpet",
          version: "2.1.0",
        }),
        supportedArticulations: Object.freeze([
          Object.freeze({
            id: "marcato",
            label: "Marcato",
            categories: categories("marcato"),
            preferredCapabilities: Object.freeze(["marcato"]),
          }),
        ]),
        dynamicControl: Object.freeze({
          kind: "controlChange" as const,
          controller: 1,
          curve: "logarithmic" as const,
        }),
      }),
      Object.freeze({
        id: BUILTIN_MOCK_FLUTE_INSTRUMENT_ID,
        canonicalInstrumentCandidates: Object.freeze([
          "flute1" as InstrumentId,
        ]),
        presetReference: Object.freeze({
          kind: "opaque" as const,
          reference: "vendor:opaque-flute-preset-ref",
        }),
        supportedArticulations: Object.freeze([
          Object.freeze({
            id: "legato",
            label: "Legato",
            categories: categories("normal"),
            preferredCapabilities: Object.freeze(["sustain"]),
          }),
        ]),
        dynamicControl: Object.freeze({
          kind: "velocity" as const,
          curve: "linear" as const,
        }),
        legatoCapability: Object.freeze({
          supported: true,
          overlapPolicy: "extended" as const,
        }),
      }),
      Object.freeze({
        id: BUILTIN_MOCK_TIMPANI_INSTRUMENT_ID,
        canonicalInstrumentCandidates: Object.freeze([
          "timpani" as InstrumentId,
        ]),
        presetReference: Object.freeze({
          kind: "builtin" as const,
          reference: "mock://timpani",
        }),
        supportedArticulations: Object.freeze([
          Object.freeze({
            id: "hit",
            label: "Hit",
            categories: categories("normal"),
            preferredCapabilities: Object.freeze([]),
          }),
        ]),
        dynamicControl: Object.freeze({
          kind: "velocity" as const,
          curve: "linear" as const,
        }),
      }),
    ] as SampleLibraryInstrumentDescriptor[]),
  });
}

export function createBuiltinMockSampleLibraryRegistry(options?: {
  violinFallbackPolicy?: SampleArticulationMap["fallbackPolicy"];
}): SampleLibraryRegistry {
  const library = createBuiltinMockSampleLibraryDescriptor();
  const violin = violinMap(options?.violinFallbackPolicy ?? "sustainFallback");
  const maps: Record<string, SampleArticulationMap> = {
    [String(violin.id)]: violin,
    [String(trumpetMap().id)]: trumpetMap(),
    [String(fluteMap().id)]: fluteMap(),
    [String(timpaniMap().id)]: timpaniMap(),
  };
  return Object.freeze({
    libraries: Object.freeze({
      [String(library.id)]: library,
    }),
    articulationMaps: Object.freeze(maps),
    assignments: Object.freeze([]),
  });
}

export function findLibraryInstrumentForCanonicalId(
  library: SampleLibraryDescriptor,
  registryInstrumentId: string,
  projectInstrumentId?: string
): SampleLibraryInstrumentDescriptor | undefined {
  const candidates = [projectInstrumentId, registryInstrumentId].filter(Boolean);
  for (const instrument of library.instruments) {
    for (const candidate of candidates) {
      if (
        instrument.canonicalInstrumentCandidates.some(
          (id) => String(id) === String(candidate)
        )
      ) {
        return instrument;
      }
    }
  }
  return undefined;
}
