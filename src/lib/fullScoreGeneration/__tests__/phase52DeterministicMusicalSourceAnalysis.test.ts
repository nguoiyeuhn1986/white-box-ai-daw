/**
 * Phase 5.2 — Deterministic musical source analysis gate.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase52DeterministicMusicalSourceAnalysis.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  asGenerationAnalysisId,
  asGenerationRequestId,
  computeGenerationSourceFingerprint,
  analyzeGenerationSource,
  buildAnalysisTopology,
  resolveAnalysisConstraints,
  serializeGenerationAnalysis,
  GENERATION_DIAGNOSTIC_CODES,
  type GenerationSourceAnalysis,
  type GenerationSourceNoteProjection,
  type SerializableGenerationAnalysisInput,
} from "@/lib/fullScoreGeneration";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asVoiceId,
} from "@/types/orchestralScore";
import type { TimelineDurationTopology } from "@/lib/structuralEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const M3 = asMeasureId("m3");
const STAFF_A = asStaffId("staff-a");
const STAFF_B = asStaffId("staff-b");
const INST_A = asInstrumentId("inst-a");
const INST_B = asInstrumentId("inst-b");
const V1 = asVoiceId("v1");
const V2 = asVoiceId("v2");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function note(
  id: string,
  opts: Partial<GenerationSourceNoteProjection> & {
    spelling: string;
    measureId?: typeof M1;
    position?: ReturnType<typeof r>;
    duration?: ReturnType<typeof r>;
  }
): GenerationSourceNoteProjection {
  return {
    noteId: asNoteId(id),
    instrumentId: opts.instrumentId ?? INST_A,
    staffId: opts.staffId ?? STAFF_A,
    voiceId: opts.voiceId,
    trackId: opts.trackId,
    measureId: opts.measureId ?? M1,
    position: opts.position ?? r(0, 1),
    duration: opts.duration ?? r(1, 4),
    spelling: opts.spelling,
  };
}

function baseConstraints() {
  return {
    allowedInstrumentIds: [INST_A, INST_B],
    requiredInstrumentIds: [INST_A],
    preserveSourceRhythm: true,
    preserveSourcePitchClasses: true,
    preserveSourceMelody: true,
    allowOctaveDisplacement: false,
    allowDivisi: false,
    allowInstrumentChanges: false,
    allowUnpitchedPercussion: false,
    registerPolicy: "idiomatic" as const,
    playabilityPolicy: "strict" as const,
  };
}

function analyzeInput(
  overrides: Partial<SerializableGenerationAnalysisInput> & {
    notes: readonly GenerationSourceNoteProjection[];
    topology?: TimelineDurationTopology;
  }
) {
  const source = overrides.source ?? {
    type: "selectedNotes" as const,
    noteIds: overrides.notes.map((n) => n.noteId),
  };
  const seed = overrides.seed ?? "seed-52";
  const documentId = overrides.documentId ?? "doc-52";
  const expectedRevision = overrides.expectedRevision ?? 1;
  const sourceFingerprint =
    overrides.sourceFingerprint ??
    computeGenerationSourceFingerprint(source, {
      documentId,
      expectedRevision,
      seed,
    });
  const measureOrder = overrides.measureOrder ?? [M1, M2, M3];
  const topology =
    overrides.topology ??
    buildAnalysisTopology({
      measureOrder,
      meters: {
        [String(M1)]: { numerator: 4, denominator: 4 },
        [String(M2)]: { numerator: 3, denominator: 4 },
        [String(M3)]: { numerator: 6, denominator: 8 },
      },
      pickupDurations: { [String(M1)]: r(1, 4) },
    })!;

  const input: SerializableGenerationAnalysisInput = {
    requestId: asGenerationRequestId("req-52"),
    documentId,
    expectedRevision,
    sourceFingerprint,
    seed,
    source,
    constraints: overrides.constraints ?? baseConstraints(),
    measureOrder,
    notes: overrides.notes,
    cadenceMarkers: overrides.cadenceMarkers,
    scoreKey: overrides.scoreKey ?? "C",
  };

  const result = analyzeGenerationSource({
    input,
    topology,
    analysisId: asGenerationAnalysisId("analysis-52"),
  });
  return { result, input, topology };
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function assertProvenance(analysis: GenerationSourceAnalysis) {
  const collections = [
    ...analysis.phraseSegments,
    ...analysis.melodicLines,
    ...analysis.harmonicSlices,
    ...analysis.bassCandidates,
    ...analysis.melodyCandidates,
    ...analysis.innerVoiceCandidates,
    ...analysis.noteInventory,
  ];
  for (const item of collections) {
    expect(item.sourceNoteIds.length).toBeGreaterThan(0);
  }
}

describe("Phase 5.2 — Deterministic musical source analysis", () => {
  it("1. Monophonic melody analysis", () => {
    const { result } = analyzeInput({
      notes: [
        note("n1", { spelling: "C5", position: r(0, 1) }),
        note("n2", { spelling: "D5", position: r(1, 4) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.textureProfile.kind).toBe("monophonic");
    expect(result.analysis.melodyCandidates.length).toBe(2);
  });

  it("2. Bass-line identification", () => {
    const { result } = analyzeInput({
      notes: [
        note("bass", { spelling: "C3", position: r(0, 1) }),
        note("top", { spelling: "E5", position: r(0, 1) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    const bass = result.analysis.bassCandidates.find((c) =>
      c.sourceNoteIds.map(String).includes("bass")
    );
    expect(bass).toBeDefined();
    expect(bass!.confidence).toBe("high");
  });

  it("3. Melody plus accompaniment", () => {
    const { result } = analyzeInput({
      notes: [
        note("mel", { spelling: "G5", voiceId: V1 }),
        note("acc", { spelling: "C4", voiceId: V2 }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.textureProfile.kind).toBe("melodyAccompaniment");
    expect(result.analysis.melodicLines.length).toBe(2);
  });

  it("4. Four-part chord texture", () => {
    const { result } = analyzeInput({
      notes: [
        note("n1", { spelling: "C4" }),
        note("n2", { spelling: "E4" }),
        note("n3", { spelling: "G4" }),
        note("n4", { spelling: "B4" }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.harmonicSlices[0]?.sourceNoteIds.length).toBe(4);
    expect(result.analysis.textureProfile.simultaneousPeak).toBe(4);
  });

  it("5. Contrapuntal two-line texture", () => {
    const { result } = analyzeInput({
      notes: [
        note("a1", { spelling: "C5", staffId: STAFF_A, voiceId: V1, position: r(0, 1) }),
        note("b1", { spelling: "E4", staffId: STAFF_B, voiceId: V2, instrumentId: INST_B, position: r(0, 1) }),
        note("a2", { spelling: "D5", staffId: STAFF_A, voiceId: V1, position: r(1, 4) }),
        note("b2", { spelling: "F4", staffId: STAFF_B, voiceId: V2, instrumentId: INST_B, position: r(1, 4) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.textureProfile.kind).toBe("polyphonic");
    expect(result.analysis.melodicLines.length).toBe(2);
  });

  it("6. Sustained-note continuity", () => {
    const { result } = analyzeInput({
      notes: [
        note("s1", { spelling: "A4", position: r(0, 1), duration: r(1, 2), voiceId: V1 }),
        note("s2", { spelling: "A4", position: r(1, 2), duration: r(1, 2), voiceId: V1 }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    const line = result.analysis.melodicLines.find((l) =>
      l.sourceNoteIds.map(String).includes("s1")
    );
    expect(line?.sourceNoteIds.map(String)).toContain("s2");
  });

  it("7. Phrase boundary from silence", () => {
    const { result } = analyzeInput({
      notes: [
        note("p1", { spelling: "C5", position: r(0, 1), duration: r(1, 8) }),
        note("p2", { spelling: "D5", position: r(3, 4), duration: r(1, 8) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(
      result.analysis.phraseSegments.some((p) => p.boundaryKind === "silence")
    ).toBe(true);
  });

  it("8. Phrase boundary from cadence metadata", () => {
    const { result } = analyzeInput({
      notes: [
        note("c1", { spelling: "G4", position: r(0, 1) }),
        note("c2", { spelling: "C5", position: r(1, 2) }),
      ],
      cadenceMarkers: [
        { measureId: M1, position: r(1, 4), kind: "authentic" },
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(
      result.analysis.phraseSegments.some((p) => p.boundaryKind === "cadence")
    ).toBe(true);
  });

  it("9. Mixed meter", () => {
    const topology = buildAnalysisTopology({
      measureOrder: [M1, M2],
      meters: {
        [String(M1)]: { numerator: 4, denominator: 4 },
        [String(M2)]: { numerator: 3, denominator: 4 },
      },
    })!;
    const { result } = analyzeInput({
      notes: [
        note("m1n", { spelling: "C4", measureId: M1 }),
        note("m2n", { spelling: "D4", measureId: M2, position: r(0, 1) }),
      ],
      topology,
      measureOrder: [M1, M2],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.rhythmicProfiles.length).toBe(2);
  });

  it("10. Compound meter", () => {
    const topology = buildAnalysisTopology({
      measureOrder: [M3],
      meters: { [String(M3)]: { numerator: 6, denominator: 8 } },
    })!;
    const { result } = analyzeInput({
      notes: [note("x1", { spelling: "E4", measureId: M3 })],
      topology,
      measureOrder: [M3],
    });
    expect(result.status).toBe("success");
  });

  it("11. Pickup measure", () => {
    const topology = buildAnalysisTopology({
      measureOrder: [M1, M2],
      meters: {
        [String(M1)]: { numerator: 4, denominator: 4 },
        [String(M2)]: { numerator: 4, denominator: 4 },
      },
      pickupDurations: { [String(M1)]: r(1, 4) },
    })!;
    expect(topology.measures[0]?.pickup).toBe(true);
    const { result } = analyzeInput({
      notes: [note("pk", { spelling: "G4", measureId: M1, position: r(0, 1) })],
      topology,
      measureOrder: [M1, M2],
    });
    expect(result.status).toBe("success");
  });

  it("12. Exact Rational timeline", () => {
    const { result } = analyzeInput({
      notes: [
        note("r1", { spelling: "C4", position: r(1, 6), duration: r(1, 3) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.noteInventory[0]?.position).toEqual(r(1, 6));
    expect(result.analysis.noteInventory[0]?.duration).toEqual(r(1, 3));
  });

  it("13. Chord slice grouping", () => {
    const { result } = analyzeInput({
      notes: [
        note("h1", { spelling: "C4", position: r(0, 1) }),
        note("h2", { spelling: "E4", position: r(0, 1) }),
        note("h3", { spelling: "G4", position: r(1, 2) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.harmonicSlices.length).toBe(2);
    expect(result.analysis.harmonicSlices[0]?.sourceNoteIds.length).toBe(2);
  });

  it("14. Density profile", () => {
    const { result } = analyzeInput({
      notes: [
        note("d1", { spelling: "C4" }),
        note("d2", { spelling: "D4", position: r(1, 4) }),
        note("d3", { spelling: "E4", measureId: M2, position: r(0, 1) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.densityProfile.notesPerMeasure[String(M1)]).toBe(2);
    expect(result.analysis.densityProfile.peakSimultaneous).toBeGreaterThan(0);
  });

  it("15. Register profile", () => {
    const { result } = analyzeInput({
      notes: [
        note("lo", { spelling: "C3" }),
        note("hi", { spelling: "C6" }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.registerProfile.minMidi).toBeLessThan(
      result.analysis.registerProfile.maxMidi
    );
  });

  it("16. Multiple melody candidates", () => {
    const { result } = analyzeInput({
      notes: [
        note("m1", { spelling: "C5", position: r(0, 1) }),
        note("m2", { spelling: "C5", position: r(0, 1), voiceId: V2 }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.melodyCandidates.length).toBe(2);
    expect(
      result.analysis.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_MELODY_AMBIGUOUS
      )
    ).toBe(true);
  });

  it("17. Ambiguous bass candidates", () => {
    const { result } = analyzeInput({
      notes: [
        note("b1", { spelling: "C3", position: r(0, 1) }),
        note("b2", { spelling: "C3", position: r(0, 1), voiceId: V2 }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(
      result.analysis.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_BASS_AMBIGUOUS
      )
    ).toBe(true);
  });

  it("18. Source provenance on every result", () => {
    const { result } = analyzeInput({
      notes: [
        note("p1", { spelling: "C4" }),
        note("p2", { spelling: "E4", position: r(1, 4) }),
      ],
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    assertProvenance(result.analysis);
  });

  it("19. Constraint contradiction", () => {
    const resolved = resolveAnalysisConstraints({
      ...baseConstraints(),
      allowedInstrumentIds: [INST_A],
      requiredInstrumentIds: [INST_B],
      forbiddenInstrumentIds: [INST_B],
    });
    expect(resolved.ok).toBe(false);
    expect(
      resolved.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_CONSTRAINT_UNSATISFIABLE
      )
    ).toBe(true);
  });

  it("20. Maximum-parts normalization", () => {
    const resolved = resolveAnalysisConstraints({
      ...baseConstraints(),
      maximumSimultaneousParts: 1,
      requiredInstrumentIds: [INST_A, INST_B],
    });
    expect(resolved.ok).toBe(false);
  });

  it("21. Required-instrument resolution", () => {
    const { result } = analyzeInput({
      notes: [note("r1", { spelling: "C4", instrumentId: INST_A })],
      constraints: {
        ...baseConstraints(),
        requiredInstrumentIds: [INST_A],
      },
    });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(
      result.analysis.constraints.requiredInstrumentIds?.map(String)
    ).toContain("inst-a");
  });

  it("22. Source fingerprint validation", () => {
    const notes = [note("f1", { spelling: "C4" })];
    const { result } = analyzeInput({
      notes,
      sourceFingerprint: "gfp_deadbeef",
    });
    expect(result.status).toBe("rejected");
    if (result.status !== "rejected") return;
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_SOURCE_STALE
      )
    ).toBe(true);
  });

  it("23. Deterministic ordering", () => {
    const notes = [
      note("z", { spelling: "G4", position: r(1, 2) }),
      note("a", { spelling: "C4", position: r(0, 1) }),
    ];
    const a = analyzeInput({ notes });
    const b = analyzeInput({ notes: [...notes].reverse() });
    expect(a.result.status).toBe("success");
    expect(b.result.status).toBe("success");
    if (a.result.status !== "success" || b.result.status !== "success") return;
    expect(serializeGenerationAnalysis(a.result.analysis)).toBe(
      serializeGenerationAnalysis(b.result.analysis)
    );
  });

  it("24. Input immutability", () => {
    const notes = [note("i1", { spelling: "C4" })];
    const input = freezeDeep(
      analyzeInput({ notes }).input
    );
    const before = JSON.stringify(input);
    analyzeInput({ notes: input.notes, source: input.source });
    expect(JSON.stringify(input)).toBe(before);
  });

  it("25. No store/render dependencies", () => {
    const forbidden =
      /\b(react|zustand|document\.|window\.|HTMLElement|SVG|VexFlow|vexflow|useMusicStore|localStorage|Tone\.)\b/i;
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });

  it("26. No generated notes", () => {
    const { result } = analyzeInput({ notes: [note("g1", { spelling: "C4" })] });
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    const json = serializeGenerationAnalysis(result.analysis);
    expect(json).not.toContain("proposedEvents");
    expect(json).not.toContain("gen-local-");
  });

  it("27. No score mutation", () => {
    const forbidden =
      /\b(dispatchEditTransaction|executeEditTransactionWithHistory|setScoreState|createNote\s*\(|applyAiSuggestion)\b/;
    // Phase 5.8 apply entrypoints are the sole mutation path (command bus).
    const applyAllowlist = new Set([
      "applyFullScoreGenerationPlan.ts",
      "applyFullScoreGenerationPlanCommand.ts",
    ]);
    for (const file of readModuleSources()) {
      if (applyAllowlist.has(file.split(/[/\\]/).pop()!)) continue;
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });
});
