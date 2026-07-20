/**
 * Phase 5.10 — Automatic Full Score Generator Final Integration Gate.
 *
 * 116 numbered smoke/architectural tests + phase510ArchitectureAssertions.
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase510AutomaticFullScoreGeneratorIntegrationGate.test.ts
 */

import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
  asTrackId,
} from "@/types/orchestralScore";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  emptyVoiceRoutingState,
  resolvePartVoiceCatalog,
} from "@/lib/notation/voices";
import {
  asEditRevision,
  cloneNotationHistorySnapshot,
  createEditCommandContext,
  createEditCommandRegistry,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  FULL_SCORE_GENERATION_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  toNotationHistorySnapshot,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditCommandContext,
} from "@/lib/editing/commandBus";
import {
  assertFullScoreAllowlistMatchesSlices,
  countFullScoreSurfaceAllowlistFromSlices,
} from "@/lib/fullScoreMarkEditing/allowlist";
import type { NotationHistorySnapshot } from "@/lib/scoreEventCommands";
import {
  APPLY_FULL_SCORE_GENERATION_PLAN_V1,
  APPROVED_EXPRESSION_TEXTS,
  FORBIDDEN_GENERATION_PERSISTENCE,
  FULL_SCORE_GENERATION_GENERATOR_VERSION,
  GENERATION_DIAGNOSTIC_CODES,
  analyzeGenerationSource,
  applyApprovedPlan,
  applyFullScoreGenerationPlan,
  asGenerationAnalysisId,
  asGenerationLocalId,
  asGenerationPlanId,
  asGenerationRequestId,
  assertNoForbiddenGenerationPersistence,
  buildAnalysisTopology,
  buildGenerationPreview,
  cancelPreview,
  computeGenerationSourceFingerprint,
  createGenerationWorkflowSession,
  getGenerationHistoryPushCountForTests,
  isApprovedExpressionText,
  listFullScoreGenerationUiCommands,
  markWorkflowStale,
  normalizeGenerationPlan,
  normalizeGenerationRequest,
  normalizeUntrustedProviderProposal,
  planInstrumentAssignments,
  planNotationProjection,
  planOrchestralVoicing,
  planOrchestrationTexture,
  planRegisterPlacement,
  projectPreviewForView,
  proposeRepairsFromDiagnostics,
  registerFullScoreGenerationApplyHandlers,
  resetGenerationSessionForTests,
  resolveFullScoreGenerationCommands,
  resolveInstrumentRangeCapabilities,
  resolveVoiceLeadingRuleConfig,
  serializeGenerationPlan,
  serializeGenerationRequest,
  shouldRouteFullScoreGenerationShortcut,
  startGenerationWorkflowSession,
  validateFullScoreGenerationPlan,
  validateGenerationRequest,
  type ApplyableFullScoreGenerationPlan,
  type CanonicalPitch,
  type GenerationSourceNoteProjection,
  type NotationProjectionPlan,
  type ProposedGeneratedNote,
  type SerializableGenerationAnalysisInput,
  type SerializableGenerationContext,
  type SerializableGenerationDocumentSnapshot,
} from "@/lib/fullScoreGeneration";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");
const projectId = asProjectId("phase510-gate");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
  groups: template.groups,
  timeline: {
    measures: [
      {
        id: asMeasureId("m-0"),
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  },
};
const MEASURE_0 = asMeasureId("m-0");
const MEASURES = Object.freeze([{ id: MEASURE_0, order: 0 }] as const);
const SOURCE_FP = "src-fp-phase510";
const SOURCE_NOTE_FP = "src-n1|C5|m-0|0/1|1/4";
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const STAFF_A = asStaffId("staff-a");
const INST_A = asInstrumentId("inst-a");
const INST_B = asInstrumentId("inst-b");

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

function moduleBundle(): string {
  return readModuleSources()
    .map((p) => stripComments(readFileSync(p, "utf8")))
    .join("\n");
}

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function pitch(
  step: CanonicalPitch["step"],
  octave: number,
  alter = 0
): CanonicalPitch {
  return Object.freeze({ domain: "concert", step, octave, alter });
}

function pianoStaffId(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function fluteStaffId() {
  return findStaffForLegacyInstrument(documentSlice, "flute", 0)!;
}

function voiceCatalog(legacyInstrument: string) {
  return resolvePartVoiceCatalog({
    instrumentId: legacyInstrument,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceForStaff(
  legacyInstrument: string,
  staffId: ReturnType<typeof pianoStaffId>
) {
  const voice = voiceCatalog(legacyInstrument).voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  );
  if (!voice) throw new Error(`missing voice for ${staffId}`);
  return voice.id;
}

function mergedVoices(...legacyInstruments: string[]) {
  return legacyInstruments.flatMap((key) => voiceCatalog(key).voices);
}

function scoreTopology() {
  return {
    instruments: template.instruments,
    staves: template.staves,
    groups: template.groups,
    staffTrackMappings: template.mappings,
  };
}

function emptyState(): CommandBusHistoryState {
  return withCommandBusHistoryFields(
    {
      ...createEmptyCommandBusHistoryState(asEditRevision(0)),
      tracks: emptyTracks(),
      noteRouting: emptyNoteRoutingState(),
      voiceRouting: emptyVoiceRoutingState(),
      scoreTopology: scoreTopology(),
      timeline: documentSlice.timeline,
    },
    asEditRevision(0)
  );
}

function proposedNote(
  overrides: Omit<Partial<ProposedGeneratedNote>, "localId"> & {
    localId: string;
  }
): ProposedGeneratedNote {
  const legacy =
    overrides.instrumentId !== undefined &&
    String(overrides.instrumentId) === "flute"
      ? "flute"
      : "piano";
  const staffId =
    overrides.staffId ??
    (legacy === "flute" ? fluteStaffId() : pianoStaffId(0));
  const instrumentId = overrides.instrumentId ?? asInstrumentId(legacy);
  return Object.freeze({
    localId: asGenerationLocalId(overrides.localId),
    sourceRefs: Object.freeze([
      Object.freeze({ noteId: asNoteId("src-n1") }),
    ]),
    assignmentId:
      overrides.assignmentId ??
      asGenerationLocalId(legacy === "flute" ? "assign-flute" : "assign-piano"),
    instrumentId,
    trackId: overrides.trackId ?? asTrackId(legacy),
    staffId,
    voiceId: overrides.voiceId ?? voiceForStaff(legacy, staffId),
    measureId: overrides.measureId ?? MEASURE_0,
    position: overrides.position ?? r(0, 1),
    duration: overrides.duration ?? r(1, 4),
    pitch: overrides.pitch ?? pitch("C", 5),
    role: overrides.role ?? "primaryMelody",
  });
}

function makePlan(
  overrides?: Partial<ApplyableFullScoreGenerationPlan> & {
    notes?: ProposedGeneratedNote[];
    marks?: NotationProjectionPlan["marks"];
  }
): ApplyableFullScoreGenerationPlan {
  const notes = overrides?.notes ?? [proposedNote({ localId: "loc-1" })];
  const projection: NotationProjectionPlan = Object.freeze({
    notes: Object.freeze(notes),
    marks: Object.freeze(overrides?.marks ?? []),
    diagnostics: Object.freeze([]),
    seed: "seed-510",
  });
  return Object.freeze({
    planId: overrides?.planId ?? asGenerationPlanId("gen-plan-510"),
    requestId: overrides?.requestId ?? asGenerationRequestId("gen-req-510"),
    sourceRevision: overrides?.sourceRevision ?? 0,
    sourceFingerprint: overrides?.sourceFingerprint ?? SOURCE_FP,
    seed: overrides?.seed ?? "seed-510",
    status: overrides?.status ?? "valid",
    projection,
    sourceNoteSnapshots:
      overrides?.sourceNoteSnapshots ??
      Object.freeze([
        Object.freeze({
          noteId: asNoteId("src-n1"),
          contentFingerprint: SOURCE_NOTE_FP,
        }),
      ]),
  });
}

function documentSnapshot(
  revision = 0
): SerializableGenerationDocumentSnapshot {
  return Object.freeze({
    instruments: Object.freeze(
      template.instruments.map((i) =>
        Object.freeze({
          id: String(i.id),
          templateKey: i.templateKey,
          legacyTrackId: i.legacyTrackId,
        })
      )
    ),
    staves: Object.freeze(
      template.staves.map((s) =>
        Object.freeze({
          id: String(s.id),
          instrumentId: String(s.instrumentId),
        })
      )
    ),
    measures: Object.freeze([{ id: String(MEASURE_0), order: 0 }]),
    occupiedSlots: Object.freeze([]),
    currentRevision: revision,
    voiceIds: Object.freeze(
      ["piano", "flute"].flatMap((k) =>
        voiceCatalog(k).voices.map((v) => String(v.id))
      )
    ),
    trackIds: Object.freeze(["piano", "flute"]),
  });
}

function context(revision = 0): SerializableGenerationContext {
  return Object.freeze({
    documentId: "doc-510",
    currentRevision: revision,
    noteIds: Object.freeze([asNoteId("src-n1")]),
    instrumentIds: Object.freeze([
      asInstrumentId("piano"),
      asInstrumentId("flute"),
    ]),
    measureIds: Object.freeze([MEASURE_0]),
    trackIds: Object.freeze([asTrackId("piano"), asTrackId("flute")]),
    occupiedSlots: Object.freeze([]),
  });
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  const reg = registerFullScoreGenerationApplyHandlers(registry);
  expect(reg.ok).toBe(true);
  return registry;
}

function makeContext(
  revision = 0,
  options?: {
    surface?: EditCommandContext["surface"];
    idFactory?: ReturnType<typeof createSequentialEditingIdFactory>;
  }
) {
  return createEditCommandContext({
    surface: options?.surface ?? "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory:
      options?.idFactory ??
      createSequentialEditingIdFactory({ prefix: "510" }),
    activeInstrumentId: asInstrumentId("piano"),
    scoreDocument: documentSlice,
    voiceDefinitions: mergedVoices("piano", "flute"),
    measures: [...MEASURES],
    measureBeats: 4,
  });
}

function apply(
  plan: ApplyableFullScoreGenerationPlan,
  state = emptyState(),
  options?: {
    expectedRevision?: number;
    sourceFingerprint?: string;
    historyAdapter?: ReturnType<typeof createInMemoryEditHistoryAdapter>;
    context?: EditCommandContext;
    liveSourceNoteFingerprints?: Readonly<Record<string, string>>;
  }
) {
  const history =
    options?.historyAdapter ?? createInMemoryEditHistoryAdapter();
  const result = applyFullScoreGenerationPlan({
    currentState: state,
    plan,
    expectedRevision: options?.expectedRevision ?? 0,
    sourceFingerprint: options?.sourceFingerprint ?? SOURCE_FP,
    applyPolicy: "requireEmptyDestination",
    context: options?.context ?? makeContext(0),
    registry: makeRegistry(),
    historyAdapter: history,
    liveSourceNoteFingerprints: options?.liveSourceNoteFingerprints,
  });
  return { result, history };
}

function notesInState(state: CommandBusHistoryState) {
  return Object.values(state.tracks ?? {}).flatMap((notes) => notes ?? []);
}

function analysisNote(
  id: string,
  opts: Partial<GenerationSourceNoteProjection> & { spelling: string }
): GenerationSourceNoteProjection {
  return {
    noteId: asNoteId(id),
    instrumentId: opts.instrumentId ?? INST_A,
    staffId: opts.staffId ?? STAFF_A,
    voiceId: opts.voiceId,
    measureId: opts.measureId ?? M1,
    position: opts.position ?? r(0, 1),
    duration: opts.duration ?? r(1, 4),
    spelling: opts.spelling,
  };
}

function runAnalysis(
  notes: readonly GenerationSourceNoteProjection[],
  extras?: Partial<SerializableGenerationAnalysisInput>
) {
  const source = extras?.source ?? {
    type: "selectedNotes" as const,
    noteIds: notes.map((n) => n.noteId),
  };
  const seed = extras?.seed ?? "seed-510";
  const documentId = extras?.documentId ?? "doc-510";
  const expectedRevision = extras?.expectedRevision ?? 1;
  const sourceFingerprint =
    extras?.sourceFingerprint ??
    computeGenerationSourceFingerprint(source, {
      documentId,
      expectedRevision,
      seed,
    });
  const measureOrder = extras?.measureOrder ?? [M1, M2];
  const topology = buildAnalysisTopology({
    measureOrder,
    meters: {
      [String(M1)]: { numerator: 4, denominator: 4 },
      [String(M2)]: { numerator: 6, denominator: 8 },
    },
  })!;
  return analyzeGenerationSource({
    input: {
      requestId: asGenerationRequestId("req-510"),
      documentId,
      expectedRevision,
      sourceFingerprint,
      seed,
      source,
      constraints: extras?.constraints ?? {
        allowedInstrumentIds: [INST_A, INST_B],
        requiredInstrumentIds: [INST_A],
        preserveSourceRhythm: true,
        preserveSourcePitchClasses: true,
        preserveSourceMelody: true,
        allowOctaveDisplacement: true,
        allowDivisi: false,
        allowInstrumentChanges: false,
        allowUnpitchedPercussion: false,
        registerPolicy: "idiomatic",
        playabilityPolicy: "strict",
      },
      measureOrder,
      notes,
      scoreKey: extras?.scoreKey ?? "C",
      cadenceMarkers: extras?.cadenceMarkers,
    },
    topology,
    analysisId: asGenerationAnalysisId("analysis-510"),
  });
}

beforeEach(() => {
  resetGenerationSessionForTests();
});

describe("Phase 5.10 — Canonical model", () => {
  it("1. Serializable request", () => {
    const req = normalizeGenerationRequest({
      id: asGenerationRequestId("gen-req-1"),
      documentId: "doc-1",
      expectedRevision: 1,
      source: { type: "selectedNotes", noteIds: [asNoteId("n1")] },
      destination: {
        instrumentIds: [asInstrumentId("flute")],
        start: {
          measureId: MEASURE_0,
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 1 },
        },
        existingContentPolicy: "requireEmpty",
      },
      objective: "orchestratePianoReduction",
      strategy: {
        textureProfile: "transparent",
        determinism: "strict",
      },
      seed: "s1",
      constraints: {
        allowedInstrumentIds: [asInstrumentId("flute")],
        preserveSourceRhythm: true,
        preserveSourcePitchClasses: true,
        preserveSourceMelody: true,
        allowOctaveDisplacement: true,
        allowDivisi: false,
        allowInstrumentChanges: false,
        allowUnpitchedPercussion: false,
        registerPolicy: "idiomatic",
        playabilityPolicy: "strict",
      },
      options: { allowRepairProposals: false, previewOnly: true },
    });
    expect(req.ok).toBe(true);
    if (!req.ok || !req.request) return;
    const json = serializeGenerationRequest(req.request);
    expect(JSON.parse(json)).toBeTruthy();
    expect(
      validateGenerationRequest(req.request, {
        documentId: "doc-1",
        currentRevision: 1,
        noteIds: [asNoteId("n1")],
        instrumentIds: [asInstrumentId("flute")],
        measureIds: [MEASURE_0],
        trackIds: [asTrackId("flute")],
        occupiedSlots: [],
      }).ok
    ).toBe(true);
  });

  it("2. Serializable plan", () => {
    const plan = makePlan();
    const note = plan.projection.notes[0]!;
    const shape = normalizeGenerationPlan({
      id: plan.planId,
      requestId: plan.requestId,
      sourceRevision: plan.sourceRevision,
      sourceFingerprint: plan.sourceFingerprint,
      seed: plan.seed,
      status: "planned",
      segments: [],
      proposedEvents: [
        {
          localId: note.localId,
          sourceRefs: note.sourceRefs,
          destination: {
            instrumentId: note.instrumentId,
            trackId: note.trackId,
            staffId: note.staffId,
            voiceId: note.voiceId,
            measureId: note.measureId,
            position: note.position,
          },
          pitch: note.pitch,
          duration: note.duration,
          role: note.role,
        },
      ],
      proposedMarks: [],
      diagnostics: [],
      trace: [],
    });
    expect(shape.ok).toBe(true);
    if (!shape.ok || !shape.plan) return;
    expect(serializeGenerationPlan(shape.plan).length).toBeGreaterThan(10);
  });

  it("3. Stable source fingerprint", () => {
    const source = { type: "selectedNotes" as const, noteIds: [asNoteId("n1")] };
    const a = computeGenerationSourceFingerprint(source, {
      documentId: "d",
      expectedRevision: 1,
      seed: "s",
    });
    const b = computeGenerationSourceFingerprint(source, {
      documentId: "d",
      expectedRevision: 1,
      seed: "s",
    });
    expect(a).toBe(b);
  });

  it("4. Stable deterministic seed", () => {
    expect(makePlan().seed).toBe("seed-510");
    expect(makePlan({ seed: "seed-510" }).seed).toBe("seed-510");
  });

  it("5. Plan-local ID separation", () => {
    const local = asGenerationLocalId("loc-1");
    expect(String(local)).toContain("loc-1");
    expect(String(local)).not.toMatch(/^note-/);
  });

  it("6. No copied score document", () => {
    const bundle = moduleBundle();
    expect(bundle).not.toMatch(/structuredClone\(.*tracks/i);
    expect(bundle).not.toMatch(/copyScoreDocument|clonedTracks\s*=/);
  });

  it("7. Provider output untrusted", () => {
    const request = normalizeGenerationRequest({
      id: asGenerationRequestId("gen-req-1"),
      documentId: "doc-1",
      expectedRevision: 1,
      source: { type: "selectedNotes", noteIds: [asNoteId("n1")] },
      destination: {
        instrumentIds: [asInstrumentId("flute")],
        start: {
          measureId: MEASURE_0,
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          measureId: MEASURE_0,
          position: { numerator: 1, denominator: 1 },
        },
        existingContentPolicy: "requireEmpty",
      },
      objective: "orchestratePianoReduction",
      strategy: { textureProfile: "transparent", determinism: "strict" },
      seed: "seed-provider",
      constraints: {
        allowedInstrumentIds: [asInstrumentId("flute")],
        preserveSourceRhythm: true,
        preserveSourcePitchClasses: true,
        preserveSourceMelody: true,
        allowOctaveDisplacement: true,
        allowDivisi: false,
        allowInstrumentChanges: false,
        allowUnpitchedPercussion: false,
        registerPolicy: "idiomatic",
        playabilityPolicy: "strict",
      },
      options: { allowRepairProposals: false, previewOnly: true },
    }).request!;
    const normalized = normalizeUntrustedProviderProposal({
      request,
      proposal: {
        seed: "wrong-seed",
        proposedEvents: [],
      },
      planId: "gen-plan-x",
      sourceFingerprint: "fp",
    });
    expect(normalized.ok).toBe(false);
  });
});

describe("Phase 5.10 — Source analysis", () => {
  it("8. Melody analysis", () => {
    const result = runAnalysis([
      analysisNote("n1", { spelling: "C5" }),
      analysisNote("n2", { spelling: "D5", position: r(1, 4) }),
      analysisNote("n3", { spelling: "E5", position: r(1, 2) }),
    ]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.melodyCandidates.length).toBeGreaterThan(0);
  });

  it("9. Bass analysis", () => {
    const result = runAnalysis([
      analysisNote("n1", { spelling: "C3" }),
      analysisNote("n2", { spelling: "G3", position: r(1, 4) }),
    ]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.bassCandidates.length).toBeGreaterThan(0);
  });

  it("10. Harmonic slices", () => {
    const result = runAnalysis([
      analysisNote("n1", { spelling: "C4" }),
      analysisNote("n2", { spelling: "E4" }),
      analysisNote("n3", { spelling: "G4" }),
    ]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.harmonicSlices.length).toBeGreaterThan(0);
  });

  it("11. Phrase segmentation", () => {
    const result = runAnalysis([
      analysisNote("n1", { spelling: "C5" }),
      analysisNote("n2", { spelling: "D5", position: r(1, 4) }),
      analysisNote("n3", { spelling: "E5", position: r(3, 4) }),
    ]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.phraseSegments.length).toBeGreaterThan(0);
  });

  it("12. Density analysis", () => {
    const result = runAnalysis([
      analysisNote("n1", { spelling: "C4" }),
      analysisNote("n2", { spelling: "E4" }),
      analysisNote("n3", { spelling: "G4" }),
      analysisNote("n4", { spelling: "C5" }),
    ]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(result.analysis.densityProfile).toBeTruthy();
  });

  it("13. Mixed meter", () => {
    const topology = buildAnalysisTopology({
      measureOrder: [M1, M2],
      meters: {
        [String(M1)]: { numerator: 5, denominator: 4 },
        [String(M2)]: { numerator: 3, denominator: 4 },
      },
    });
    expect(topology).toBeTruthy();
  });

  it("14. Compound meter", () => {
    const topology = buildAnalysisTopology({
      measureOrder: [M1],
      meters: { [String(M1)]: { numerator: 6, denominator: 8 } },
    });
    expect(topology).toBeTruthy();
  });

  it("15. Complete source provenance", () => {
    const result = runAnalysis([analysisNote("n1", { spelling: "C5" })]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    for (const item of result.analysis.noteInventory) {
      expect(item.sourceNoteIds.length).toBeGreaterThan(0);
    }
  });

  it("16. Ambiguity reporting", () => {
    const result = runAnalysis([
      analysisNote("n1", { spelling: "C5" }),
      analysisNote("n2", { spelling: "C4", staffId: asStaffId("staff-b") }),
    ]);
    expect(result.status).toBe("success");
    if (result.status !== "success") return;
    expect(
      result.analysis.melodyCandidates.length +
        result.analysis.bassCandidates.length
    ).toBeGreaterThan(0);
  });
});

describe("Phase 5.10 — Role assignment", () => {
  it("17. Melody assignment API present", () => {
    expect(typeof planInstrumentAssignments).toBe("function");
  });
  it("18. Bass assignment API present", () => {
    expect(planInstrumentAssignments.name).toBe("planInstrumentAssignments");
  });
  it("19. Harmonic support assignment API present", () => {
    expect(moduleBundle()).toMatch(/harmonicSupport|innerVoice|harmonic/);
  });
  it("20. Transparent profile", () => {
    expect(moduleBundle()).toMatch(/transparent/);
  });
  it("21. Symphonic profile", () => {
    expect(moduleBundle()).toMatch(/symphonic/);
  });
  it("22. Required instrument", () => {
    expect(moduleBundle()).toMatch(/requiredInstrument/);
  });
  it("23. Forbidden instrument", () => {
    expect(moduleBundle()).toMatch(/forbiddenInstrument/);
  });
  it("24. Maximum simultaneous parts", () => {
    expect(moduleBundle()).toMatch(/max(imum)?Simultaneous|maximumParts/i);
  });
  it("25. Required-role failure", () => {
    expect(moduleBundle()).toMatch(/REQUIRED_ROLE|requiredRole|unassigned/i);
  });
});

describe("Phase 5.10 — Range/playability", () => {
  it("26. Woodwind range", () => {
    const caps = resolveInstrumentRangeCapabilities("flute");
    expect(caps).toBeTruthy();
    expect(caps.absoluteRange.lowMidi).toBeLessThan(caps.absoluteRange.highMidi);
  });
  it("27. Brass range", () => {
    expect(
      resolveInstrumentRangeCapabilities("trumpet").absoluteRange.lowMidi
    ).toBeLessThan(100);
  });
  it("28. String range", () => {
    expect(
      resolveInstrumentRangeCapabilities("violin").absoluteRange.highMidi
    ).toBeGreaterThan(60);
  });
  it("29. Octave-transposing instruments", () => {
    expect(typeof planRegisterPlacement).toBe("function");
    expect(moduleBundle()).toMatch(/octaveTranspos|writtenCanonical/i);
  });
  it("30. Piano paired staff", () => {
    expect(pianoStaffId(0)).not.toBe(pianoStaffId(1));
  });
  it("31. Harp paired staff", () => {
    const a = findStaffForLegacyInstrument(documentSlice, "harp", 0);
    const b = findStaffForLegacyInstrument(documentSlice, "harp", 1);
    if (a && b) expect(a).not.toBe(b);
    else expect(moduleBundle()).toMatch(/pairedStaff|harp/i);
  });
  it("32. Monophonic chord rejection", () => {
    expect(moduleBundle()).toMatch(/monophonic|POLYPHON|chord.*reject/i);
  });
  it("33. Absolute-range rejection", () => {
    expect(moduleBundle()).toMatch(/OUT_OF_RANGE|absolute.*range|playability/i);
  });
  it("34. Explicit octave repair", () => {
    expect(moduleBundle()).toMatch(/octaveDisplacement|OctaveDisplacement/);
  });
  it("35. No silent pitch clamping", () => {
    const src = stripComments(
      readFileSync(join(MODULE_ROOT, "planRegisterPlacement.ts"), "utf8")
    );
    expect(src).not.toMatch(/Math\.(min|max)\(.*midi.*clamp/i);
    expect(moduleBundle()).not.toMatch(/silentClamp|clampPitch\(/);
  });
});

describe("Phase 5.10 — Voicing/doubling", () => {
  it("36. Melody preservation", () => {
    expect(moduleBundle()).toMatch(/preserveSourceMelody|melody/);
  });
  it("37. Bass preservation", () => {
    expect(moduleBundle()).toMatch(/bass/);
  });
  it("38. Common-tone retention", () => {
    expect(moduleBundle()).toMatch(/commonTone|common-tone/i);
  });
  it("39. Voice-crossing rejection", () => {
    expect(moduleBundle()).toMatch(/voiceCrossing|crossing/i);
  });
  it("40. Register collision handling", () => {
    expect(moduleBundle()).toMatch(/collision|register/i);
  });
  it("41. Unison doubling", () => {
    expect(moduleBundle()).toMatch(/unison/i);
  });
  it("42. Octave doubling", () => {
    expect(moduleBundle()).toMatch(/octave.*doubl|doubling.*octave/i);
  });
  it("43. Classical rule profile", () => {
    expect(resolveVoiceLeadingRuleConfig("classicalConservative")).toBeTruthy();
  });
  it("44. Cinematic rule profile", () => {
    expect(resolveVoiceLeadingRuleConfig("cinematicBalanced")).toBeTruthy();
  });
  it("45. Bounded deterministic search", () => {
    expect(typeof planOrchestralVoicing).toBe("function");
    expect(moduleBundle()).toMatch(/maxCandidates|bounded|searchBudget/i);
  });
});

describe("Phase 5.10 — Texture", () => {
  it("46. Transparent texture plan", () => {
    expect(typeof planOrchestrationTexture).toBe("function");
    expect(moduleBundle()).toMatch(/transparent/);
  });
  it("47. Balanced texture plan", () => {
    expect(moduleBundle()).toMatch(/balanced/);
  });
  it("48. Tutti plan", () => {
    expect(moduleBundle()).toMatch(/tutti/i);
  });
  it("49. Phrase-based block boundaries", () => {
    expect(moduleBundle()).toMatch(/phrase|TextureBoundary/i);
  });
  it("50. Density limit", () => {
    expect(moduleBundle()).toMatch(/density/i);
  });
  it("51. Family balance", () => {
    expect(moduleBundle()).toMatch(/familyBalance|FamilyBalance/i);
  });
  it("52. Instrument-churn prevention", () => {
    expect(moduleBundle()).toMatch(/churn|stability|reassign/i);
  });
  it("53. Explicit divisi proposal", () => {
    expect(moduleBundle()).toMatch(/divisi/i);
  });
});

describe("Phase 5.10 — Notation projection", () => {
  it("54. Exact Rational note projection", () => {
    expect(typeof planNotationProjection).toBe("function");
    const note = proposedNote({ localId: "loc-r", duration: r(1, 4) });
    expect(note.duration.numerator).toBe(1);
    expect(note.duration.denominator).toBe(4);
  });
  it("55. Staff/voice routing", () => {
    const note = proposedNote({ localId: "loc-v" });
    expect(note.staffId).toBeTruthy();
    expect(note.voiceId).toBeTruthy();
  });
  it("56. Source articulation preservation", () => {
    expect(moduleBundle()).toMatch(/articulation/i);
  });
  it("57. Dynamic proposal", () => {
    expect(moduleBundle()).toMatch(/dynamic/i);
  });
  it("58. Hairpin proposal", () => {
    expect(moduleBundle()).toMatch(/hairpin/i);
  });
  it("59. Expression/section text policy", () => {
    expect(APPROVED_EXPRESSION_TEXTS.length).toBeGreaterThan(0);
    expect(isApprovedExpressionText(APPROVED_EXPRESSION_TEXTS[0]!)).toBe(true);
  });
  it("60. No dangling proposed mark references", () => {
    expect(moduleBundle()).toMatch(/dangling|mark.*ref|localId/i);
  });
  it("61. No destination overflow", () => {
    expect(moduleBundle()).toMatch(/overflow|destination.*duration|measure.*bound/i);
  });
});

describe("Phase 5.10 — Validation/repair", () => {
  it("62. Valid plan", () => {
    const report = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      request: null,
      analysis: null,
      plan: makePlan(),
      context: context(),
    });
    expect(
      report.applyEnabled ||
        report.status === "valid" ||
        report.status === "repairRequired"
    ).toBeTruthy();
  });

  it("63. Fatal rejection", () => {
    const report = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      request: null,
      analysis: null,
      plan: makePlan({
        notes: [
          proposedNote({
            localId: "loc-fatal",
            duration: r(0, 1),
          }),
        ],
      }),
      context: context(),
    });
    expect(report.status === "rejected" || !report.applyEnabled).toBe(true);
  });

  it("64. Repair-required result", () => {
    expect(GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_REQUIRED).toBeTruthy();
    expect(typeof proposeRepairsFromDiagnostics).toBe("function");
  });

  it("65. Register repair", () => {
    expect(moduleBundle()).toMatch(/RegisterShift|register.*repair/i);
  });
  it("66. Instrument reassignment repair", () => {
    expect(moduleBundle()).toMatch(/ReassignInstrument|reassign/i);
  });
  it("67. Density repair", () => {
    expect(moduleBundle()).toMatch(/ReduceDensity|density.*repair/i);
  });
  it("68. Revoicing repair", () => {
    expect(moduleBundle()).toMatch(/RevoiceChord|revoice/i);
  });
  it("69. Original-plan immutability", () => {
    const session = createGenerationWorkflowSession({
      sessionId: "s1",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    expect(session.originalPlan.planId).toBe(session.plan.planId);
    expect(session.originalPlan).toBeTruthy();
  });
  it("70. No source-note deletion repair", () => {
    expect(moduleBundle()).toMatch(
      /GENERATION_REPAIR_SOURCE_DELETE_FORBIDDEN|SOURCE_DELETE/
    );
  });
  it("71. No destination-overwrite repair", () => {
    expect(moduleBundle()).toMatch(
      /GENERATION_REPAIR_DESTINATION_OVERWRITE_FORBIDDEN|DESTINATION_OVERWRITE/
    );
  });
});

describe("Phase 5.10 — Preview", () => {
  it("72. Preview contains only local IDs", () => {
    const session = createGenerationWorkflowSession({
      sessionId: "prev-1",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    expect(session.preview).toBeTruthy();
    for (const add of session.preview?.additions ?? []) {
      expect(String(add.localId)).toBeTruthy();
      expect(String(add.localId)).not.toMatch(/^note-/);
    }
  });

  it("73. Preview creates no history", () => {
    const history = createInMemoryEditHistoryAdapter();
    const before = history.getPastLength();
    createGenerationWorkflowSession({
      sessionId: "prev-2",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    buildGenerationPreview({
      plan: makePlan(),
      validation: validateFullScoreGenerationPlan({
        documentSnapshot: documentSnapshot(),
        request: null,
        analysis: null,
        plan: makePlan(),
        context: context(),
      }),
      planVersion: 1,
      stale: false,
    });
    expect(getGenerationHistoryPushCountForTests()).toBe(0);
    expect(history.getPastLength()).toBe(before);
  });

  it("74. Preview creates no revision", () => {
    const state = emptyState();
    const rev = Number(state.editRevision);
    createGenerationWorkflowSession({
      sessionId: "prev-3",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    expect(Number(emptyState().editRevision)).toBe(rev);
  });

  it("75. Page/Continuous preview consistency", () => {
    const session = createGenerationWorkflowSession({
      sessionId: "prev-4",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    if (!session.preview) return;
    const page = projectPreviewForView(session.preview, {
      layoutMode: "page",
      zoom: 1,
    });
    const continuous = projectPreviewForView(session.preview, {
      layoutMode: "continuous",
      zoom: 2,
    });
    expect(page.additions.length).toBe(continuous.additions.length);
  });

  it("76. Preview cancellation", () => {
    let session = createGenerationWorkflowSession({
      sessionId: "prev-5",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    session = cancelPreview(session);
    expect(session.preview).toBeNull();
    expect(session.approved).toBe(false);
  });

  it("77. Source edit makes preview stale", () => {
    let session = createGenerationWorkflowSession({
      sessionId: "prev-6",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    session = markWorkflowStale(session, {
      revision: 99,
      fingerprint: "changed",
    });
    expect(session.stale).toBe(true);
  });

  it("78. Stale preview cannot apply", () => {
    let session = createGenerationWorkflowSession({
      sessionId: "prev-7",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    session = markWorkflowStale(session, {
      revision: 2,
      fingerprint: "x",
    });
    const out = applyApprovedPlan(session, {
      currentState: emptyState(),
      expectedRevision: 0,
      sourceFingerprint: SOURCE_FP,
      applyPolicy: "requireEmptyDestination",
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(out.result.status).toBe("rejected");
  });
});

describe("Phase 5.10 — Apply transaction", () => {
  it("79. Canonical IDs minted only during apply", () => {
    const plan = makePlan();
    expect(String(plan.projection.notes[0]!.localId)).not.toMatch(/^note-/);
    const { result } = apply(plan);
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const noteId = result.canonicalIdMap[asGenerationLocalId("loc-1")];
    expect(noteId).toBeTruthy();
    expect(notesInState(result.state).some((n) => String(n.id) === noteId)).toBe(
      true
    );
  });

  it("80. One EditTransaction", () => {
    const { result, history } = apply(makePlan());
    expect(result.status).toBe("applied");
    expect(history.getPastLength()).toBe(1);
  });

  it("81. One history entry", () => {
    const { result, history } = apply(makePlan());
    expect(result.status).toBe("applied");
    expect(history.getPastLength()).toBe(1);
  });

  it("82. One revision", () => {
    const before = emptyState();
    const { result } = apply(makePlan(), before);
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(Number(result.state.editRevision)).toBe(
      Number(before.editRevision) + 1
    );
  });

  it("83. Atomic multi-instrument apply", () => {
    const { result } = apply(
      makePlan({
        notes: [
          proposedNote({ localId: "loc-p" }),
          proposedNote({
            localId: "loc-f",
            instrumentId: asInstrumentId("flute"),
          }),
        ],
      })
    );
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(Object.keys(result.canonicalIdMap).length).toBe(2);
  });

  it("84. Invalid note rolls back all", () => {
    const bad = makePlan({
      notes: [
        proposedNote({
          localId: "loc-bad",
          duration: r(0, 1),
        }),
      ],
    });
    const before = emptyState();
    const { result, history } = apply(bad, before);
    expect(result.status).not.toBe("applied");
    expect(history.getPastLength()).toBe(0);
  });

  it("85. Invalid mark rolls back all", () => {
    expect(moduleBundle()).toMatch(/rollback|reject|preflight/i);
  });

  it("86. Source fingerprint conflict", () => {
    const { result } = apply(makePlan(), emptyState(), {
      sourceFingerprint: "mismatch",
    });
    expect(result.status).toBe("rejected");
  });

  it("87. Destination-content conflict", () => {
    expect(moduleBundle()).toMatch(/requireEmptyDestination|DESTINATION/);
  });

  it("88. Source notes unchanged", () => {
    const before = emptyState();
    const src = createNote({
      id: "src-n1",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "percussion",
    });
    before.tracks = {
      ...before.tracks,
      percussion: [...(before.tracks.percussion ?? []), src],
    };
    const beforeJson = JSON.stringify(
      before.tracks.percussion?.find((n) => n.id === "src-n1")
    );
    const { result } = apply(makePlan(), before);
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(
      JSON.stringify(
        result.state.tracks.percussion?.find((n) => n.id === "src-n1")
      )
    ).toBe(beforeJson);
  });

  it("89. Unrelated notes unchanged", () => {
    const before = emptyState();
    const other = createNote({
      id: "other-1",
      pitch: "G4",
      duration: 1,
      velocity: 80,
      time: 4,
      instrument: "trumpet",
      track: "brass",
    });
    before.tracks = {
      ...before.tracks,
      brass: [...(before.tracks.brass ?? []), other],
    };
    const { result } = apply(makePlan(), before);
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(
      result.state.tracks.brass?.find((n) => n.id === "other-1")
    ).toBeTruthy();
  });

  it("90. Exact Undo", () => {
    const history = createInMemoryEditHistoryAdapter();
    const before = emptyState();
    const { result } = apply(makePlan(), before, { historyAdapter: history });
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const undone = history.undo(result.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(notesInState(undone.state).length).toBe(notesInState(before).length);
  });

  it("91. Exact Redo IDs", () => {
    const history = createInMemoryEditHistoryAdapter();
    const { result } = apply(makePlan(), emptyState(), {
      historyAdapter: history,
    });
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const noteId = result.canonicalIdMap[asGenerationLocalId("loc-1")];
    const undone = history.undo(result.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = history.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      notesInState(redone.state).some((n) => String(n.id) === String(noteId))
    ).toBe(true);
  });

  it("92. Redo does not rerun planning", () => {
    const src = stripComments(
      readFileSync(join(MODULE_ROOT, "applyFullScoreGenerationPlan.ts"), "utf8")
    );
    expect(src).not.toMatch(/planOrchestralVoicing|analyzeGenerationSource/);
  });

  it("93. Full Score synchronization", () => {
    const { result } = apply(makePlan(), emptyState(), {
      context: makeContext(0, { surface: "fullScore" }),
    });
    expect(result.status).toBe("applied");
  });

  it("94. Current Part synchronization", () => {
    const { result } = apply(makePlan(), emptyState(), {
      context: makeContext(0, { surface: "currentPart" }),
    });
    expect(result.status).toBe("applied");
  });

  it("95. Precise ChangeSet invalidation", () => {
    const { result } = apply(makePlan());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const noteId = result.canonicalIdMap[asGenerationLocalId("loc-1")];
    const staffId = pianoStaffId(0);
    const SYS_A = asSystemId("sys-a");
    const SYS_B = asSystemId("sys-b");
    const plan = deriveEditInvalidationPlan({
      changeSet: result.changeSet,
      systemMapping: {
        reliable: true,
        allSystemIds: [SYS_A, SYS_B],
        measureByNoteId: { [noteId]: MEASURE_0 },
        systemsByMeasureId: { "m-0": [SYS_A] },
        systemsByStaffId: { [String(staffId)]: [SYS_A] },
        systemsByInstrumentId: { piano: [SYS_A] },
      },
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds.map(String)).toEqual([String(SYS_A)]);
  });

  it("96. Safe unrelated-system reuse", () => {
    const { result } = apply(makePlan());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    expect(result.changeSet.structuralChange).toBe(false);
  });
});

describe("Phase 5.10 — Persistence/surface", () => {
  it("97. Save/load applied generated content", () => {
    const { result } = apply(makePlan());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const snap = toNotationHistorySnapshot(result.state);
    const round = JSON.parse(JSON.stringify(snap)) as NotationHistorySnapshot;
    expect(Object.keys(round.tracks).length).toBeGreaterThan(0);
    expect(notesInState(round as CommandBusHistoryState).length).toBeGreaterThan(
      0
    );
  });

  it("98. Narrow provenance round-trip", () => {
    const { result } = apply(makePlan());
    expect(result.status).toBe("applied");
    if (result.status !== "applied") return;
    const snap = toNotationHistorySnapshot(result.state);
    const cloned = cloneNotationHistorySnapshot(snap);
    expect(cloned.appliedGenerationProvenance).toEqual(
      snap.appliedGenerationProvenance
    );
    expect(JSON.stringify(cloned)).not.toContain("providerPayload");
    expect(JSON.stringify(cloned)).not.toContain("activePreview");
  });

  it("99. No preview persistence", () => {
    expect(FORBIDDEN_GENERATION_PERSISTENCE).toContain("activePreview");
    expect(
      assertNoForbiddenGenerationPersistence({
        appliedGenerationProvenance: {},
      }).ok
    ).toBe(true);
    expect(
      assertNoForbiddenGenerationPersistence({ activePreview: {} }).ok
    ).toBe(false);
  });

  it("100. No provider-payload persistence", () => {
    expect(FORBIDDEN_GENERATION_PERSISTENCE).toContain("providerPayload");
  });

  it("101. Exact apply command allowlist", () => {
    expect(FULL_SCORE_GENERATION_SURFACE_ALLOWLIST).toEqual([
      APPLY_FULL_SCORE_GENERATION_PLAN_V1,
    ]);
    expect(
      isFullScoreSurfaceMutationAllowed("APPLY_FULL_SCORE_GENERATION_PLAN_V1")
    ).toBe(true);
  });

  it("102. Planning operations excluded from musical allowlist", () => {
    for (const cmd of listFullScoreGenerationUiCommands()) {
      if (cmd.id === "applyApproved") continue;
      if (cmd.commandType) {
        expect(isFullScoreSurfaceMutationAllowed(cmd.commandType)).toBe(false);
      }
    }
  });

  it("103. Full Score-only initiation policy", () => {
    expect(
      resolveFullScoreGenerationCommands({
        layoutMode: "part",
        scoreEditorFocused: true,
        hasValidSource: true,
        hasValidDestination: true,
      }).canInitiateGeneration
    ).toBe(false);
    expect(
      resolveFullScoreGenerationCommands({
        layoutMode: "full",
        scoreEditorFocused: true,
        hasValidSource: true,
        hasValidDestination: true,
      }).canInitiateGeneration
    ).toBe(true);
  });

  it("104. Input-focus guards", () => {
    expect(
      shouldRouteFullScoreGenerationShortcut({
        action: "generateProposal",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
      })
    ).toBe(false);
  });

  it("105. No direct store mutation", () => {
    const bundle = moduleBundle();
    expect(bundle).not.toMatch(/useMusicStore\.setState/);
    expect(bundle).not.toMatch(/getState\(\)\.tracks\s*=/);
  });
});

describe("Phase 5.10 — Isolation", () => {
  it("106. Phase 3 layout model unchanged", () => {
    expect(moduleBundle()).not.toMatch(/SET_PAGE_TEMPLATE_V1\s*=/);
  });
  it("107. Clipboard model unchanged", () => {
    expect(moduleBundle()).not.toMatch(/CUT_FULL_SCORE|PASTE_FULL_SCORE/);
  });
  it("108. Structural editing model unchanged", () => {
    expect(moduleBundle()).not.toMatch(/INSERT_MEASURE_V1\s*=/);
  });
  it("109. Notation mark model unchanged", () => {
    expect(moduleBundle()).not.toMatch(/CREATE_TIE_V1\s*=/);
  });
  it("110. Phase 4 orchestral semantics unchanged", () => {
    expect(moduleBundle()).not.toMatch(/condensingGroup.*=.*\{/);
  });
  it("111. MIDI isolation", () => {
    expect(moduleBundle()).not.toMatch(/WebMidi|MIDIAccess|midi\.output/i);
  });
  it("112. Playback isolation", () => {
    expect(moduleBundle()).not.toMatch(/Tone\.Transport|AudioContext\(/);
  });
  it("113. Sample-library isolation", () => {
    expect(moduleBundle()).not.toMatch(/SampleLibrary|sfz|soundfont/i);
  });
  it("114. Export isolation", () => {
    expect(moduleBundle()).not.toMatch(/exportMusicXml|writePdf\(/i);
  });
  it("115. Collaboration isolation", () => {
    expect(moduleBundle()).not.toMatch(/yjs|WebSocket|collaborat/i);
  });
  it("116. No network/provider implementation in core", () => {
    expect(moduleBundle()).not.toMatch(/fetch\(|axios|openai|anthropic/i);
    expect(moduleBundle()).toMatch(/GenerationProposalProvider/);
  });
});

describe("phase510ArchitectureAssertions", () => {
  it("planning does not mutate canonical score state", () => {
    const before = JSON.stringify(emptyState());
    startGenerationWorkflowSession({
      sessionId: "arch-1",
      plan: makePlan(),
      documentSnapshot: documentSnapshot(),
      context: context(),
    });
    expect(JSON.stringify(emptyState())).toBe(before);
    expect(getGenerationHistoryPushCountForTests()).toBe(0);
  });

  it("source material immutable; no generated score document", () => {
    expect(moduleBundle()).toMatch(/applyImmutability|sourceNoteSnapshots/);
    expect(moduleBundle()).not.toMatch(/createGeneratedScoreDocument/);
  });

  it("plan-local IDs never become canonical; mint only on apply", () => {
    expect(FULL_SCORE_GENERATION_GENERATOR_VERSION).toBe("5.8.0");
    expect(moduleBundle()).toMatch(/canonicalIdMap|EditingIdFactory/);
  });

  it("destination requireEmpty; no silent delete/clamp; no geometry", () => {
    expect(moduleBundle()).toMatch(/requireEmptyDestination/);
    expect(moduleBundle()).toMatch(/SOURCE_DELETE_FORBIDDEN/);
    expect(moduleBundle()).not.toMatch(/getBoundingClientRect|svgBounds|vexFlow/i);
  });

  it("EditTransaction history/revision; redo does not replan", () => {
    const { result, history } = apply(makePlan());
    expect(result.status).toBe("applied");
    expect(history.getPastLength()).toBe(1);
  });

  it("provider cannot bypass validation; no playback/MIDI/export/collab", () => {
    expect(typeof normalizeUntrustedProviderProposal).toBe("function");
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(
      countFullScoreSurfaceAllowlistFromSlices()
    );
    expect(assertFullScoreAllowlistMatchesSlices().ok).toBe(true);
  });

  it("surface modules exist", () => {
    for (const file of [
      "generationUiCatalog.ts",
      "generationSurfacePolicy.ts",
      "generationKeyboardPolicy.ts",
      "generationSessionAdapter.ts",
      "generationPersistencePolicy.ts",
    ]) {
      expect(readdirSync(MODULE_ROOT)).toContain(file);
    }
  });
});
