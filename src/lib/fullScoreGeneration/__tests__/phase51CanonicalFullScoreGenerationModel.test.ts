/**
 * Phase 5.1 — Canonical Full Score generation request / plan / result model.
 *
 * Contracts and pure helpers only. No analysis, note generation, UI, or Phase 5.2.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase51CanonicalFullScoreGenerationModel.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createSequentialEditingIdFactory } from "@/lib/editing/commandBus";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asTrackId,
  asVoiceId,
} from "@/types/orchestralScore";
import {
  GENERATION_DIAGNOSTIC_CODES,
  asGenerationLocalId,
  asGenerationPlanId,
  asGenerationRequestId,
  computeGenerationSourceFingerprint,
  createGenerationIdFactory,
  generationDiagnostic,
  normalizeGenerationConstraints,
  normalizeGenerationPlan,
  normalizeGenerationRequest,
  normalizeUntrustedProviderProposal,
  serializeGenerationPlan,
  serializeGenerationRequest,
  serializeRational,
  sortGenerationDiagnostics,
  validateGenerationDestination,
  validateGenerationPlanShape,
  validateGenerationRequest,
  type FullScoreGenerationPlan,
  type FullScoreGenerationRequest,
  type SerializableGenerationContext,
} from "@/lib/fullScoreGeneration";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");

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

function baseConstraints() {
  return {
    allowedInstrumentIds: [
      asInstrumentId("inst-fl"),
      asInstrumentId("inst-ob"),
      asInstrumentId("inst-cl"),
    ],
    forbiddenInstrumentIds: [asInstrumentId("inst-tba")],
    requiredInstrumentIds: [asInstrumentId("inst-fl")],
    preserveSourceRhythm: true,
    preserveSourcePitchClasses: true,
    preserveSourceMelody: true,
    allowOctaveDisplacement: true,
    allowDivisi: false,
    allowInstrumentChanges: false,
    allowUnpitchedPercussion: false,
    registerPolicy: "idiomatic" as const,
    playabilityPolicy: "strict" as const,
  };
}

function baseContext(
  overrides?: Partial<SerializableGenerationContext>
): SerializableGenerationContext {
  return {
    documentId: "doc-1",
    currentRevision: 7,
    noteIds: [asNoteId("n1"), asNoteId("n2"), asNoteId("n3")],
    instrumentIds: [
      asInstrumentId("inst-fl"),
      asInstrumentId("inst-ob"),
      asInstrumentId("inst-cl"),
      asInstrumentId("inst-tba"),
    ],
    measureIds: [
      asMeasureId("m1"),
      asMeasureId("m2"),
      asMeasureId("m3"),
    ],
    trackIds: [asTrackId("tr-fl"), asTrackId("tr-ob")],
    occupiedSlots: [],
    ...overrides,
  };
}

function baseRequest(
  overrides?: Partial<FullScoreGenerationRequest>
): FullScoreGenerationRequest {
  return {
    id: asGenerationRequestId("gen-req-1"),
    documentId: "doc-1",
    expectedRevision: 7,
    source: {
      type: "selectedNotes",
      noteIds: [asNoteId("n2"), asNoteId("n1")],
    },
    destination: {
      instrumentIds: [asInstrumentId("inst-ob"), asInstrumentId("inst-fl")],
      start: {
        measureId: asMeasureId("m1"),
        position: { numerator: 0, denominator: 1 },
      },
      end: {
        measureId: asMeasureId("m2"),
        position: { numerator: 0, denominator: 1 },
      },
      existingContentPolicy: "requireEmpty",
    },
    objective: "orchestratePianoReduction",
    constraints: baseConstraints(),
    strategy: {
      styleProfileId: "style-ref-only",
      textureProfile: "balanced",
      determinism: "strict",
    },
    seed: "seed-alpha",
    options: {
      allowRepairProposals: false,
      previewOnly: true,
    },
    ...overrides,
  };
}

function samplePlan(
  overrides?: Partial<FullScoreGenerationPlan>
): FullScoreGenerationPlan {
  return {
    id: asGenerationPlanId("gen-plan-1"),
    requestId: asGenerationRequestId("gen-req-1"),
    sourceRevision: 7,
    sourceFingerprint: "gfp_placeholder",
    seed: "seed-alpha",
    segments: [],
    proposedEvents: [
      {
        localId: asGenerationLocalId("gen-local-event-1"),
        sourceRefs: [{ noteId: asNoteId("n1") }],
        destination: {
          instrumentId: asInstrumentId("inst-fl"),
          trackId: asTrackId("tr-fl"),
          staffId: asStaffId("staff-fl"),
          voiceId: asVoiceId("v1"),
          measureId: asMeasureId("m1"),
          position: { numerator: 0, denominator: 4 },
        },
        pitch: { domain: "concert", step: "C", octave: 5, alter: 0 },
        duration: { numerator: 1, denominator: 4 },
        role: "primaryMelody",
      },
    ],
    proposedMarks: [],
    trace: [],
    diagnostics: [],
    status: "planned",
    ...overrides,
  };
}

describe("Phase 5.1 — Canonical Full Score generation model", () => {
  it("1. Request serialization is stable JSON", () => {
    const a = normalizeGenerationRequest(baseRequest()).request!;
    const b = normalizeGenerationRequest(
      baseRequest({
        source: {
          type: "selectedNotes",
          noteIds: [asNoteId("n1"), asNoteId("n2")],
        },
      })
    ).request!;
    expect(serializeGenerationRequest(a)).toBe(serializeGenerationRequest(b));
  });

  it("2. Plan serialization is stable JSON", () => {
    const plan = normalizeGenerationPlan(samplePlan()).plan!;
    const again = normalizeGenerationPlan(samplePlan()).plan!;
    expect(serializeGenerationPlan(plan)).toBe(serializeGenerationPlan(again));
  });

  it("3. Stable branded generation IDs from EditingIdFactory", () => {
    const ids = createGenerationIdFactory(
      createSequentialEditingIdFactory({ prefix: "p51", start: 1 })
    );
    const a = ids.nextRequestId();
    const b = ids.nextPlanId();
    const c = ids.nextLocalId("event");
    expect(String(a)).toContain("gen-req-");
    expect(String(b)).toContain("gen-plan-");
    expect(String(c)).toContain("gen-local-event-");
    expect(String(c)).not.toContain("note-");
    expect(a).not.toBe(b);
  });

  it("4. Rational serialization is canonical reduced form", () => {
    expect(serializeRational({ numerator: 2, denominator: 4 })).toBe("1/2");
    expect(serializeRational({ numerator: 0, denominator: 8 })).toBe("0/1");
  });

  it("5. Source-note scope normalization sorts unique noteIds", () => {
    const result = normalizeGenerationRequest(
      baseRequest({
        source: {
          type: "selectedNotes",
          noteIds: [asNoteId("n2"), asNoteId("n1"), asNoteId("n2")],
        },
      })
    );
    expect(result.ok).toBe(true);
    expect(result.request!.source).toEqual({
      type: "selectedNotes",
      noteIds: [asNoteId("n1"), asNoteId("n2")],
    });
  });

  it("6. Measure-range normalization sorts instrument filter", () => {
    const result = normalizeGenerationRequest(
      baseRequest({
        source: {
          type: "measureRange",
          startMeasureId: asMeasureId("m1"),
          endMeasureId: asMeasureId("m2"),
          instrumentIds: [
            asInstrumentId("inst-ob"),
            asInstrumentId("inst-fl"),
            asInstrumentId("inst-fl"),
          ],
        },
      })
    );
    expect(result.ok).toBe(true);
    expect(result.request!.source).toMatchObject({
      type: "measureRange",
      instrumentIds: [asInstrumentId("inst-fl"), asInstrumentId("inst-ob")],
    });
  });

  it("7. Track-range normalization sorts trackIds and rationals", () => {
    const result = normalizeGenerationRequest(
      baseRequest({
        source: {
          type: "trackRange",
          trackIds: [asTrackId("tr-ob"), asTrackId("tr-fl")],
          start: {
            measureId: asMeasureId("m1"),
            position: { numerator: 2, denominator: 4 },
          },
          end: {
            measureId: asMeasureId("m2"),
            position: { numerator: 0, denominator: 1 },
          },
        },
      })
    );
    expect(result.ok).toBe(true);
    const source = result.request!.source;
    expect(source.type).toBe("trackRange");
    if (source.type === "trackRange") {
      expect(source.trackIds).toEqual([
        asTrackId("tr-fl"),
        asTrackId("tr-ob"),
      ]);
      expect(source.start.position).toEqual({ numerator: 1, denominator: 2 });
    }
  });

  it("8. Empty source rejection", () => {
    const emptyNotes = validateGenerationRequest(
      baseRequest({
        source: { type: "selectedNotes", noteIds: [] },
      }),
      baseContext()
    );
    expect(emptyNotes.ok).toBe(false);
    expect(
      emptyNotes.diagnostics.some(
        (d) => d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY
      )
    ).toBe(true);

    const emptyTracks = validateGenerationRequest(
      baseRequest({
        source: {
          type: "trackRange",
          trackIds: [],
          start: {
            measureId: asMeasureId("m1"),
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            measureId: asMeasureId("m2"),
            position: { numerator: 0, denominator: 1 },
          },
        },
      }),
      baseContext()
    );
    expect(emptyTracks.ok).toBe(false);
    expect(
      emptyTracks.diagnostics.some(
        (d) => d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY
      )
    ).toBe(true);
  });

  it("9. Missing destination rejection", () => {
    const result = validateGenerationRequest(
      baseRequest({
        destination: {
          instrumentIds: [],
          start: {
            measureId: asMeasureId("m1"),
            position: { numerator: 0, denominator: 1 },
          },
          end: {
            measureId: asMeasureId("m2"),
            position: { numerator: 0, denominator: 1 },
          },
          existingContentPolicy: "requireEmpty",
        },
        constraints: {
          ...baseConstraints(),
          requiredInstrumentIds: undefined,
        },
      }),
      baseContext()
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID
      )
    ).toBe(true);
  });

  it("10. Existing-content requireEmpty rejection", () => {
    const result = validateGenerationDestination(
      baseRequest().destination,
      baseContext({
        occupiedSlots: [
          {
            instrumentId: asInstrumentId("inst-fl"),
            measureId: asMeasureId("m1"),
            position: { numerator: 0, denominator: 1 },
          },
        ],
      })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_NOT_EMPTY
      )
    ).toBe(true);
  });

  it("11. Allowed/forbidden instrument conflict", () => {
    const result = normalizeGenerationConstraints({
      ...baseConstraints(),
      allowedInstrumentIds: [
        asInstrumentId("inst-fl"),
        asInstrumentId("inst-tba"),
      ],
      forbiddenInstrumentIds: [asInstrumentId("inst-tba")],
      requiredInstrumentIds: [asInstrumentId("inst-fl")],
    });
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT
      )
    ).toBe(true);
  });

  it("12. Required instrument validation", () => {
    const missingFromAllowed = normalizeGenerationConstraints({
      ...baseConstraints(),
      allowedInstrumentIds: [asInstrumentId("inst-fl")],
      requiredInstrumentIds: [asInstrumentId("inst-ob")],
      forbiddenInstrumentIds: undefined,
    });
    expect(missingFromAllowed.ok).toBe(false);

    const missingFromDestination = validateGenerationRequest(
      baseRequest({
        destination: {
          ...baseRequest().destination,
          instrumentIds: [asInstrumentId("inst-fl")],
        },
        constraints: {
          ...baseConstraints(),
          requiredInstrumentIds: [
            asInstrumentId("inst-fl"),
            asInstrumentId("inst-ob"),
          ],
        },
      }),
      baseContext()
    );
    expect(missingFromDestination.ok).toBe(false);
    expect(
      missingFromDestination.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT
      )
    ).toBe(true);
  });

  it("13. Duplicate local plan ID rejection", () => {
    const result = normalizeGenerationPlan(
      samplePlan({
        proposedEvents: [
          samplePlan().proposedEvents[0]!,
          {
            ...samplePlan().proposedEvents[0]!,
            localId: asGenerationLocalId("gen-local-event-1"),
            role: "harmonicSupport",
          },
        ],
      })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAN_LOCAL_ID_DUPLICATE
      )
    ).toBe(true);
  });

  it("14. Source revision mismatch", () => {
    const result = validateGenerationRequest(
      baseRequest({ expectedRevision: 3 }),
      baseContext({ currentRevision: 7 })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_REVISION_CONFLICT
      )
    ).toBe(true);
  });

  it("15. Stable source fingerprint", () => {
    const req = normalizeGenerationRequest(baseRequest()).request!;
    const a = computeGenerationSourceFingerprint(req.source, {
      documentId: req.documentId,
      expectedRevision: req.expectedRevision,
      seed: req.seed,
    });
    const b = computeGenerationSourceFingerprint(
      {
        type: "selectedNotes",
        noteIds: [asNoteId("n1"), asNoteId("n2")],
      },
      {
        documentId: "doc-1",
        expectedRevision: 7,
        seed: "seed-alpha",
      }
    );
    expect(a).toBe(b);
    expect(a.startsWith("gfp_")).toBe(true);
  });

  it("16. Same request/seed produces same normalized output", () => {
    const first = normalizeGenerationRequest(baseRequest()).request!;
    const second = normalizeGenerationRequest(
      freezeDeep(
        structuredClone(
          baseRequest({
            source: {
              type: "selectedNotes",
              noteIds: [asNoteId("n1"), asNoteId("n2")],
            },
          })
        )
      )
    ).request!;
    expect(serializeGenerationRequest(first)).toBe(
      serializeGenerationRequest(second)
    );
    const fp1 = computeGenerationSourceFingerprint(first.source, {
      documentId: first.documentId,
      expectedRevision: first.expectedRevision,
      seed: first.seed,
    });
    const fp2 = computeGenerationSourceFingerprint(second.source, {
      documentId: second.documentId,
      expectedRevision: second.expectedRevision,
      seed: second.seed,
    });
    expect(fp1).toBe(fp2);
  });

  it("17. Different seed is represented explicitly", () => {
    const a = normalizeGenerationRequest(baseRequest({ seed: "seed-a" }))
      .request!;
    const b = normalizeGenerationRequest(baseRequest({ seed: "seed-b" }))
      .request!;
    expect(a.seed).not.toBe(b.seed);
    expect(serializeGenerationRequest(a)).not.toBe(
      serializeGenerationRequest(b)
    );
    const fpA = computeGenerationSourceFingerprint(a.source, {
      documentId: a.documentId,
      expectedRevision: a.expectedRevision,
      seed: a.seed,
    });
    const fpB = computeGenerationSourceFingerprint(b.source, {
      documentId: b.documentId,
      expectedRevision: b.expectedRevision,
      seed: b.seed,
    });
    expect(fpA).not.toBe(fpB);
  });

  it("18. No canonical NoteId created in plan", () => {
    const plan = normalizeGenerationPlan(samplePlan()).plan!;
    for (const event of plan.proposedEvents) {
      expect(String(event.localId).startsWith("gen-local-")).toBe(true);
      expect(String(event.localId)).not.toBe(String(asNoteId("n1")));
    }
    const json = serializeGenerationPlan(plan);
    expect(json).not.toMatch(/"createdNoteId"/);
    expect(json).not.toMatch(/"canonicalNoteId"/);
  });

  it("19. No score document copied into result", () => {
    const plan = normalizeGenerationPlan(samplePlan()).plan!;
    const json = serializeGenerationPlan(plan);
    expect(json).not.toContain('"tracks"');
    expect(json).not.toContain("OrchestralScoreDocument");
    expect(json).not.toContain("scoreTopology");
  });

  it("20. Provider proposal treated as untrusted", () => {
    const request = normalizeGenerationRequest(baseRequest()).request!;
    const fp = computeGenerationSourceFingerprint(request.source, {
      documentId: request.documentId,
      expectedRevision: request.expectedRevision,
      seed: request.seed,
    });
    const bad = normalizeUntrustedProviderProposal({
      request,
      planId: "gen-plan-x",
      sourceFingerprint: fp,
      proposal: {
        seed: "wrong-seed",
        proposedEvents: samplePlan().proposedEvents,
        tracks: { woodwinds: [] },
      } as Parameters<typeof normalizeUntrustedProviderProposal>[0]["proposal"] & {
        tracks: { woodwinds: unknown[] };
      },
    });
    expect(bad.ok).toBe(false);
    expect(
      bad.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PROVIDER_OUTPUT_INVALID
      )
    ).toBe(true);

    const good = normalizeUntrustedProviderProposal({
      request,
      planId: "gen-plan-y",
      sourceFingerprint: fp,
      proposal: {
        seed: request.seed,
        proposedEvents: samplePlan().proposedEvents,
      },
    });
    expect(good.ok).toBe(true);
    expect(good.plan).not.toBeNull();
  });

  it("21. Input immutability", () => {
    const input = freezeDeep(baseRequest());
    const before = serializeGenerationRequest(input);
    const result = normalizeGenerationRequest(input);
    expect(result.ok).toBe(true);
    expect(serializeGenerationRequest(input)).toBe(before);
    expect(() => {
      (input as { seed: string }).seed = "mutated";
    }).toThrow();
  });

  it("22. Diagnostic ordering determinism", () => {
    const unordered = [
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
        "error",
        "b",
        ["z"]
      ),
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID,
        "error",
        "a",
        ["a"]
      ),
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_INVALID,
        "warning",
        "a",
        ["a"]
      ),
    ];
    const sorted = sortGenerationDiagnostics(unordered);
    expect(sorted.map((d) => `${d.code}:${d.severity}:${d.message}`)).toEqual([
      "GENERATION_DESTINATION_INVALID:error:a",
      "GENERATION_DESTINATION_INVALID:warning:a",
      "GENERATION_SOURCE_EMPTY:error:b",
    ]);
  });

  it("23. No DOM/store/VexFlow dependencies", () => {
    const forbidden =
      /\b(react|zustand|document\.|window\.|HTMLElement|SVG|VexFlow|vexflow|useMusicStore|localStorage)\b/i;
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });

  it("24. No direct mutation APIs", () => {
    const forbidden =
      /\b(dispatchEditTransaction|executeEditTransactionWithHistory|setScoreState|applyAiSuggestion|createNote\s*\()\b/;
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
    const shape = validateGenerationPlanShape(samplePlan(), {
      requestId: "gen-req-1",
      sourceRevision: 7,
      seed: "seed-alpha",
    });
    expect(shape.ok).toBe(true);
  });

  it("Architectural: valid happy-path request against context", () => {
    const result = validateGenerationRequest(baseRequest(), baseContext());
    expect(result.ok).toBe(true);
  });

  it("Architectural: fingerprint mismatch on plan shape", () => {
    const req = normalizeGenerationRequest(baseRequest()).request!;
    const fp = computeGenerationSourceFingerprint(req.source, {
      documentId: req.documentId,
      expectedRevision: req.expectedRevision,
      seed: req.seed,
    });
    const result = validateGenerationPlanShape(
      samplePlan({ sourceFingerprint: "gfp_wrong" }),
      { sourceFingerprint: fp }
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_FINGERPRINT_MISMATCH
      )
    ).toBe(true);
  });
});
