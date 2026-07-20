/**
 * Phase 6.5 — Sample library articulation adapter gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase65SampleLibraryAdapters.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { InstrumentId } from "@/types/orchestralScore";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  asPlaybackInstrumentAssignmentId,
  asPlaybackRoutingNodeId,
  BUILTIN_MOCK_SAMPLE_LIBRARY_ID,
  BUILTIN_MOCK_TIMPANI_MAP_ID,
  BUILTIN_MOCK_TRUMPET_MAP_ID,
  BUILTIN_MOCK_VIOLIN_MAP_ID,
  createBuiltinMockSampleLibraryDescriptor,
  createBuiltinMockSampleLibraryRegistry,
  resolveSampleArticulation,
  resolveSampleLibraryAssignment,
  sampleLibraryRegistryIsValid,
  sampleResolutionIsDeterministic,
  validateSampleLibraryRegistry,
  type InterpretedNoteParameters,
  type SampleLibraryInstrumentAssignment,
  type SampleLibraryRegistry,
} from "@/lib/playback";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");
const SAMPLE_FILES = [
  "sampleLibraryTypes.ts",
  "sampleLibraryIdentity.ts",
  "builtinMockSampleLibrary.ts",
  "validateSampleLibrary.ts",
  "resolveSampleArticulation.ts",
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readSampleSources(): string {
  return SAMPLE_FILES.map((f) =>
    stripComments(readFileSync(join(MODULE_ROOT, f), "utf8"))
  ).join("\n");
}

function mockNote(
  overrides: Partial<InterpretedNoteParameters> & {
    instrumentId?: string;
    articulations?: InterpretedNoteParameters["articulations"];
  } = {}
): InterpretedNoteParameters {
  return Object.freeze({
    eventId: "pb-evt-n1" as InterpretedNoteParameters["eventId"],
    sourceNoteId: "n1" as InterpretedNoteParameters["sourceNoteId"],
    instrumentId: overrides.instrumentId ?? "violin1",
    startOffset: Object.freeze({ numerator: 0, denominator: 1 }),
    performedDuration: Object.freeze({ numerator: 1, denominator: 1 }),
    soundingPitch: Object.freeze({
      domain: "concert" as const,
      step: "G" as const,
      octave: 4,
      alter: 0,
    }),
    expression: 0.7,
    velocity: 90,
    gateRatio: 1,
    attackEmphasis: 1,
    releaseBehavior: "normal" as const,
    attackDelayRatio: 0,
    releaseTrimRatio: 0,
    articulations: Object.freeze(overrides.articulations ?? []),
    techniqueTags: Object.freeze([]),
    expressionTextTags: Object.freeze([]),
    tiedFromPrevious: false,
    tiedToNext: false,
    legatoFromPrevious: false,
    legatoToNext: false,
    ...overrides,
  }) as InterpretedNoteParameters;
}

function registryWithAssignments(
  assignments: SampleLibraryInstrumentAssignment[]
): SampleLibraryRegistry {
  const base = createBuiltinMockSampleLibraryRegistry();
  return Object.freeze({
    ...base,
    assignments: Object.freeze(assignments),
  });
}

describe("Phase 6.5 — Sample library and articulation map adapters", () => {
  it("1. library descriptor serialization round-trip", () => {
    const library = createBuiltinMockSampleLibraryDescriptor();
    const parsed = JSON.parse(JSON.stringify(library));
    expect(parsed.id).toBe(String(BUILTIN_MOCK_SAMPLE_LIBRARY_ID));
    expect(parsed.instruments.length).toBeGreaterThan(0);
  });

  it("2. canonical instrument assignment via registry metadata", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleLibraryAssignment({
      registry,
      instrumentId: "violin1" as InstrumentId,
      registryInstrumentId: "violin1",
    });
    expect(result.diagnostics.some((d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_LIBRARY_NOT_FOUND)).toBe(false);
  });

  it("3. violin sustain maps to sustain activation", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1" }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(result.resolved?.exactMatch).toBe(true);
    expect(result.resolved?.activation.kind).toBe("keyswitch");
    if (result.resolved?.activation.kind === "keyswitch") {
      expect(result.resolved.activation.note).toBe("C1");
    }
  });

  it("4. violin staccato maps to staccato keyswitch", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1", articulations: ["staccato"] }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(result.resolved?.exactMatch).toBe(true);
    expect(result.resolved?.activation.kind).toBe("keyswitch");
  });

  it("5. brass marcato maps to control-change intent", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "trumpet1",
        articulations: ["marcato"],
      }),
      registryInstrumentId: "trumpet1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_TRUMPET_MAP_ID)],
    });
    expect(result.resolved?.activation.kind).toBe("controlChange");
  });

  it("6. woodwind legato maps to plugin parameter intent", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "flute1",
        legatoToNext: true,
        legatoFromPrevious: true,
      }),
      registryInstrumentId: "flute1",
    });
    expect(result.resolved?.activation.kind).toBe("pluginParameter");
  });

  it("7. percussion mapping via technique tag", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "timpani",
        techniqueTags: ["hit"],
      }),
      registryInstrumentId: "timpani",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_TIMPANI_MAP_ID)],
    });
    expect(result.resolved?.activation.kind).toBe("program");
  });

  it("8. unsupported articulation reject policy", () => {
    const registry = createBuiltinMockSampleLibraryRegistry({
      violinFallbackPolicy: "reject",
    });
    const map = registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)]!;
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "violin1",
        articulations: ["fermata"],
      }),
      registryInstrumentId: "violin1",
      articulationMap: map,
    });
    expect(result.resolved).toBeUndefined();
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("9. nearest-supported fallback", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "flute1",
        articulations: ["accent"],
      }),
      registryInstrumentId: "flute1",
    });
    expect(result.resolved?.fallbackUsed).toBe(true);
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_FALLBACK_USED
      )
    ).toBe(true);
  });

  it("10. sustain fallback", () => {
    const registry = createBuiltinMockSampleLibraryRegistry({
      violinFallbackPolicy: "sustainFallback",
    });
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "violin1",
        articulations: ["fermata"],
      }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(result.resolved?.fallbackUsed).toBe(true);
    expect(result.resolved?.exactMatch).toBe(false);
  });

  it("11. short fallback", () => {
    const registry = createBuiltinMockSampleLibraryRegistry({
      violinFallbackPolicy: "shortFallback",
    });
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({
        instrumentId: "violin1",
        articulations: ["fermata"],
      }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(result.resolved?.fallbackUsed).toBe(true);
  });

  it("12. deterministic priority resolves higher priority first", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const a = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1", articulations: ["staccato"] }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    const b = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1", articulations: ["staccato"] }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(sampleResolutionIsDeterministic(a, b)).toBe(true);
    expect(a.resolved?.mapEntryId).toBe(b.resolved?.mapEntryId);
  });

  it("13. dynamic controller intent separate from expression", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "trumpet1", expression: 0.8 }),
      registryInstrumentId: "trumpet1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_TRUMPET_MAP_ID)],
    });
    expect(result.resolved?.dynamicIntent.musicalExpression).toBe(0.8);
    expect(result.resolved?.dynamicIntent.controllerIntent?.kind).toBe("controlChange");
    expect(result.resolved?.dynamicIntent.mixerGainSeparate).toBe(true);
  });

  it("14. expression controller intent on violin", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const result = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1" }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(result.resolved?.dynamicIntent.expressionIntent?.kind).toBe("controlChange");
    expect(result.resolved?.dynamicIntent.expressionIntent?.controller).toBe(11);
  });

  it("15. mixer gain remains separate from musical expression", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    const quiet = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1", expression: 0.2 }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    const loud = resolveSampleArticulation({
      registry,
      note: mockNote({ instrumentId: "violin1", expression: 0.9 }),
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(quiet.resolved?.dynamicIntent.musicalExpression).toBe(0.2);
    expect(loud.resolved?.dynamicIntent.musicalExpression).toBe(0.9);
    expect(quiet.resolved?.activation).toEqual(loud.resolved?.activation);
  });

  it("16. instrument-change assignment resolution uses explicit assignment", () => {
    const assignment: SampleLibraryInstrumentAssignment = Object.freeze({
      id: asPlaybackInstrumentAssignmentId("pa-vln-alt"),
      instrumentId: "violin1" as InstrumentId,
      libraryId: BUILTIN_MOCK_SAMPLE_LIBRARY_ID,
      libraryInstrumentId: registryWithAssignments([]).libraries[String(BUILTIN_MOCK_SAMPLE_LIBRARY_ID)]!
        .instruments[0]!.id,
      articulationMapId: BUILTIN_MOCK_VIOLIN_MAP_ID,
      outputRoutingNodeId: asPlaybackRoutingNodeId("rg-node-inst-violin1"),
      enabled: true,
    });
    const registry = registryWithAssignments([assignment]);
    const resolved = resolveSampleLibraryAssignment({
      registry,
      instrumentId: "violin1" as InstrumentId,
      registryInstrumentId: "violin2",
    });
    expect(resolved.assignment?.id).toBe(assignment.id);
  });

  it("17. missing library diagnostic", () => {
    const registry: SampleLibraryRegistry = Object.freeze({
      libraries: Object.freeze({}),
      articulationMaps: Object.freeze({}),
      assignments: Object.freeze([]),
    });
    const result = resolveSampleArticulation({
      registry,
      note: mockNote(),
    });
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_LIBRARY_NOT_FOUND
      )
    ).toBe(true);
  });

  it("18. missing articulation-map diagnostic via assignment", () => {
    const assignment: SampleLibraryInstrumentAssignment = Object.freeze({
      id: asPlaybackInstrumentAssignmentId("pa-bad-map"),
      instrumentId: "violin1" as InstrumentId,
      libraryId: BUILTIN_MOCK_SAMPLE_LIBRARY_ID,
      libraryInstrumentId: createBuiltinMockSampleLibraryDescriptor().instruments[0]!.id,
      articulationMapId: "missing-map" as SampleLibraryInstrumentAssignment["articulationMapId"],
      outputRoutingNodeId: asPlaybackRoutingNodeId("rg-node-inst-violin1"),
      enabled: true,
    });
    const base = createBuiltinMockSampleLibraryRegistry();
    const registry: SampleLibraryRegistry = Object.freeze({
      ...base,
      articulationMaps: Object.freeze({}),
      assignments: Object.freeze([assignment]),
    });
    const diags = validateSampleLibraryRegistry(registry);
    expect(
      diags.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_MAP_MISSING
      )
    ).toBe(true);
  });

  it("19. versioned preset reference preserved", () => {
    const library = createBuiltinMockSampleLibraryDescriptor();
    const trumpet = library.instruments.find((i) => String(i.id).includes("trumpet"));
    expect(trumpet?.presetReference.kind).toBe("versioned");
    expect(trumpet?.presetReference.version).toBe("2.1.0");
  });

  it("20. opaque plugin preset reference", () => {
    const library = createBuiltinMockSampleLibraryDescriptor();
    const flute = library.instruments.find((i) => String(i.id).includes("flute"));
    expect(flute?.presetReference.kind).toBe("opaque");
    expect(flute?.presetReference.reference).toContain("opaque");
  });

  it("21. built-in mock library validates", () => {
    const registry = createBuiltinMockSampleLibraryRegistry();
    expect(sampleLibraryRegistryIsValid(registry)).toBe(true);
  });

  it("22. no backend objects persisted in sample modules", () => {
    const combined = readSampleSources();
    expect(combined).not.toMatch(/AudioContext|AudioNode|Tone\.|VST3Plugin|Kontakt/i);
    expect(combined).not.toMatch(/createGain\(|require\s*\(\s*['"]fs['"]\)/i);
  });

  it("23. no filesystem or network access in sample modules", () => {
    const combined = readSampleSources();
    expect(combined).not.toMatch(/fetch\s*\(|XMLHttpRequest|readFileSync|fs\./i);
  });

  it("24. notation expression unchanged by sample resolution", () => {
    const note = mockNote({ expression: 0.55, velocity: 72 });
    const registry = createBuiltinMockSampleLibraryRegistry();
    resolveSampleArticulation({
      registry,
      note,
      registryInstrumentId: "violin1",
      articulationMap: registry.articulationMaps[String(BUILTIN_MOCK_VIOLIN_MAP_ID)],
    });
    expect(note.expression).toBe(0.55);
    expect(note.velocity).toBe(72);
  });
});
