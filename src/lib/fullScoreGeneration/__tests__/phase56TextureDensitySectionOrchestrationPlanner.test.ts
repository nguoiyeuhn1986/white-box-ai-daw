/**
 * Phase 5.6 — Texture, density, and section orchestration planner gate.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase56TextureDensitySectionOrchestrationPlanner.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
  asTrackId,
  asVoiceId,
  type InstrumentFamily,
  type MeasureId,
} from "@/types/orchestralScore";
import type { InstrumentCapabilities } from "@/lib/orchestralSemantics/types";
import {
  GENERATION_DIAGNOSTIC_CODES,
  asGenerationLocalId,
  planOrchestrationTexture,
  resolveTextureDensityPolicy,
  serializeOrchestrationTexturePlan,
  textureAssignmentBudget,
  compareTexturePositions,
  type DestinationInstrumentProjection,
  type InstrumentRoleAssignment,
  type SerializableTexturePlannerInput,
  type TextureAssignmentSeed,
  type TextureBoundaryHint,
  type GenerationTextureProfile,
  type OrchestralGenerationRole,
} from "@/lib/fullScoreGeneration";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const MEASURE_ORDER: MeasureId[] = [M1, M2];

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function pos(measureId: MeasureId, n: number, d: number) {
  return Object.freeze({ measureId, position: r(n, d) });
}

function caps(
  overrides?: Partial<InstrumentCapabilities>
): InstrumentCapabilities {
  return Object.freeze({
    transposing: false,
    octaveTransposing: false,
    supportsInstrumentChange: true,
    supportsDivisi: false,
    supportsCue: true,
    supportsCondensing: false,
    pitched: true,
    unpitched: false,
    pairedStaff: false,
    ...overrides,
  });
}

function dest(
  id: string,
  registry: string,
  family: InstrumentFamily,
  capabilities?: Partial<InstrumentCapabilities>
): DestinationInstrumentProjection {
  return Object.freeze({
    instrumentId: asInstrumentId(id),
    trackId: asTrackId(`tr-${id}`),
    registryInstrumentId: registry,
    family,
    scoreOrder: 1,
    capabilities: caps(capabilities),
    staffIds: Object.freeze([asStaffId(`staff-${id}`)]),
    voiceIds: Object.freeze([asVoiceId("v1")]),
    playerId: asInstrumentId(id),
  });
}

function asg(
  id: string,
  role: OrchestralGenerationRole
): InstrumentRoleAssignment {
  return Object.freeze({
    id: asGenerationLocalId(`assign-${id}`),
    segmentId: asGenerationLocalId("seg-1"),
    role,
    sourceRefs: Object.freeze([
      Object.freeze({
        noteId: "n1" as import("@/types/orchestralScore").NoteId,
      }),
    ]),
    instrumentId: asInstrumentId(id),
    trackId: asTrackId(`tr-${id}`),
    candidateStaffIds: Object.freeze([asStaffId(`staff-${id}`)]),
    candidateVoiceIds: Object.freeze([asVoiceId("v1")]),
    confidence: "high" as const,
    rationale: Object.freeze(["ROLE_COMPATIBLE" as const]),
  });
}

function seed(
  id: string,
  registry: string,
  family: InstrumentFamily,
  role: OrchestralGenerationRole,
  opts?: {
    required?: boolean;
    capabilities?: Partial<InstrumentCapabilities>;
  }
): TextureAssignmentSeed {
  return Object.freeze({
    assignment: asg(id, role),
    instrument: dest(id, registry, family, opts?.capabilities),
    required:
      opts?.required ?? (role === "primaryMelody" || role === "bass"),
    role,
  });
}

function orchestraSeeds(): TextureAssignmentSeed[] {
  return [
    seed("fl", "flute", "woodwinds", "primaryMelody", { required: true }),
    seed("ob", "oboe", "woodwinds", "colorDoubling"),
    seed("cl", "clarinet", "woodwinds", "harmonicSupport"),
    seed("hn", "horn", "brass", "harmonicSupport"),
    seed("tpt", "trumpet", "brass", "colorDoubling"),
    seed("timp", "timpani", "percussion", "punctuation", {
      capabilities: { unpitched: false, pitched: true },
    }),
    seed("pn", "piano", "keyboard", "harmonicSupport", {
      capabilities: { pairedStaff: true },
    }),
    seed("vn", "violin", "strings", "secondaryMelody"),
    seed("va", "viola", "strings", "harmonicSupport", {
      capabilities: { supportsDivisi: true },
    }),
    seed("vc", "cello", "strings", "bass", { required: true }),
  ];
}

function boundary(
  measureId: MeasureId,
  n: number,
  d: number,
  kind: TextureBoundaryHint["kind"]
): TextureBoundaryHint {
  return Object.freeze({
    position: pos(measureId, n, d),
    kind,
    sourceRefs: Object.freeze([
      Object.freeze({
        noteId: "n1" as import("@/types/orchestralScore").NoteId,
      }),
    ]),
  });
}

function plan(
  overrides: Partial<SerializableTexturePlannerInput> & {
    textureProfile: GenerationTextureProfile;
  }
) {
  return planOrchestrationTexture({
    seed: overrides.seed ?? "seed-56",
    textureProfile: overrides.textureProfile,
    allowDivisi: overrides.allowDivisi ?? true,
    maximumSimultaneousParts: overrides.maximumSimultaneousParts,
    maxInstrumentChurnPerTransition:
      overrides.maxInstrumentChurnPerTransition,
    rangeStart: overrides.rangeStart ?? pos(M1, 0, 1),
    rangeEnd: overrides.rangeEnd ?? pos(M2, 1, 1),
    measureOrder: overrides.measureOrder ?? MEASURE_ORDER,
    boundaries: overrides.boundaries ?? [
      boundary(M1, 0, 1, "userRange"),
      boundary(M1, 1, 2, "phrase"),
      boundary(M2, 0, 1, "meterChange"),
      boundary(M2, 1, 1, "userRange"),
    ],
    assignments: overrides.assignments ?? orchestraSeeds(),
    sourceTextureKind: overrides.sourceTextureKind ?? "melodyAccompaniment",
    sourcePeakLines: overrides.sourcePeakLines ?? 4,
    densityRamp: overrides.densityRamp,
    preferAntiphonal: overrides.preferAntiphonal,
    choirSupported: overrides.choirSupported,
    proposeSectionDirectives: overrides.proposeSectionDirectives,
    preferBrassReinforcement: overrides.preferBrassReinforcement,
    preferPercussionPunctuation: overrides.preferPercussionPunctuation,
  });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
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

function activeFamilies(
  result: ReturnType<typeof plan>
): Set<InstrumentFamily> {
  const seeds = orchestraSeeds();
  const fams = new Set<InstrumentFamily>();
  for (const block of result.plan.blocks) {
    for (const id of block.activeAssignments) {
      const s = seeds.find((x) => String(x.assignment.id) === String(id));
      if (s) fams.add(s.instrument.family);
    }
  }
  return fams;
}

describe("Phase 5.6 — Texture, density, and section orchestration planner", () => {
  it("1. Transparent texture", () => {
    const result = plan({ textureProfile: "transparent" });
    expect(result.status).toBe("success");
    expect(result.plan.textureProfile).toBe("transparent");
    const budget = textureAssignmentBudget("transparent");
    for (const b of result.plan.blocks) {
      expect(b.activeAssignments.length).toBeLessThanOrEqual(
        budget.maxInstruments
      );
      expect(b.densityTarget).toBeLessThanOrEqual(2);
    }
  });

  it("2. Chamber texture", () => {
    const result = plan({ textureProfile: "chamber" });
    expect(result.status).toBe("success");
    const policy = resolveTextureDensityPolicy("chamber");
    expect(policy.defaultDensityTarget).toBeLessThanOrEqual(4);
    expect(result.plan.blocks.length).toBeGreaterThan(0);
  });

  it("3. Balanced texture", () => {
    const result = plan({ textureProfile: "balanced" });
    expect(result.status).toBe("success");
    expect(
      result.plan.blocks.some(
        (b) =>
          b.textureType === "homophonic" ||
          b.textureType === "melodyAccompaniment" ||
          b.textureType === "polyphonic"
      )
    ).toBe(true);
  });

  it("4. Symphonic texture", () => {
    const result = plan({
      textureProfile: "symphonic",
      sourcePeakLines: 8,
    });
    expect(result.status).toBe("success");
    expect(
      result.plan.blocks.some((b) => b.densityTarget >= 5)
    ).toBe(true);
  });

  it("5. Tutti texture", () => {
    const result = plan({
      textureProfile: "tutti",
      sourcePeakLines: 10,
      preferBrassReinforcement: true,
    });
    expect(result.status).toBe("success");
    expect(result.plan.blocks.some((b) => b.textureType === "tutti")).toBe(
      true
    );
  });

  it("6. Phrase-based block boundaries", () => {
    const result = plan({
      textureProfile: "balanced",
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 4, "phrase"),
        boundary(M1, 1, 2, "phrase"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(result.plan.blocks.length).toBeGreaterThanOrEqual(2);
    expect(
      result.plan.blocks.every(
        (block) =>
          compareTexturePositions(
            block.start,
            block.end,
            MEASURE_ORDER
          ) < 0
      )
    ).toBe(true);
  });

  it("7. Mixed-meter boundaries", () => {
    const result = plan({
      textureProfile: "balanced",
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M2, 0, 1, "meterChange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(result.plan.blocks.length).toBeGreaterThanOrEqual(1);
    const starts = result.plan.blocks.map(
      (b) => `${String(b.start.measureId)}:${b.start.position.numerator}`
    );
    expect(starts.some((s) => s.startsWith("m1") || s.startsWith("m2"))).toBe(
      true
    );
  });

  it("8. Density ramp", () => {
    const result = plan({
      textureProfile: "symphonic",
      densityRamp: [2, 4, 8],
      sourcePeakLines: 10,
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 3, "densityChange"),
        boundary(M1, 2, 3, "densityChange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(result.plan.blocks.length).toBe(3);
    expect(result.plan.blocks[0]!.densityTarget).toBe(2);
    expect(result.plan.blocks[1]!.densityTarget).toBe(4);
    expect(result.plan.blocks[2]!.densityTarget).toBeGreaterThanOrEqual(4);
  });

  it("9. Family-balanced assignment", () => {
    const result = plan({
      textureProfile: "balanced",
      sourcePeakLines: 6,
    });
    const fams = activeFamilies(result);
    expect(fams.has("strings") || fams.has("woodwinds")).toBe(true);
  });

  it("10. String-dominant texture", () => {
    const result = plan({
      textureProfile: "transparent",
      assignments: [
        seed("vn", "violin", "strings", "primaryMelody", { required: true }),
        seed("va", "viola", "strings", "harmonicSupport"),
        seed("vc", "cello", "strings", "bass", { required: true }),
        seed("fl", "flute", "woodwinds", "colorDoubling"),
      ],
    });
    expect(result.status).toBe("success");
    for (const b of result.plan.blocks) {
      const stringish = b.activeAssignments.filter((id) =>
        String(id).includes("assign-v")
      );
      expect(stringish.length).toBeGreaterThan(0);
    }
  });

  it("11. Wind color rotation", () => {
    const result = plan({
      textureProfile: "chamber",
      preferAntiphonal: true,
      assignments: [
        seed("fl", "flute", "woodwinds", "primaryMelody", { required: true }),
        seed("ob", "oboe", "woodwinds", "harmonicSupport"),
        seed("vn", "violin", "strings", "secondaryMelody"),
        seed("vc", "cello", "strings", "bass", { required: true }),
      ],
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 2, "phrase"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(result.plan.blocks.every((b) => b.textureType === "antiphonal")).toBe(
      true
    );
  });

  it("12. Brass reinforcement", () => {
    const result = plan({
      textureProfile: "tutti",
      preferBrassReinforcement: true,
      sourcePeakLines: 8,
      densityRamp: [3, 8],
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 2, "densityChange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    const last = result.plan.blocks[result.plan.blocks.length - 1]!;
    const hasBrass = last.activeAssignments.some(
      (id) => String(id).includes("hn") || String(id).includes("tpt")
    );
    expect(hasBrass || last.textureType === "tutti").toBe(true);
  });

  it("13. Percussion punctuation", () => {
    const result = plan({
      textureProfile: "balanced",
      preferPercussionPunctuation: true,
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 2, "rest"),
        boundary(M2, 1, 1, "userRange"),
      ],
      densityRamp: [4, 4],
    });
    const withPerc = result.plan.blocks.some((b) =>
      b.activeAssignments.some((id) => String(id).includes("timp"))
    );
    expect(withPerc).toBe(true);
  });

  it("14. Antiphonal blocks", () => {
    const result = plan({
      textureProfile: "balanced",
      preferAntiphonal: true,
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 2, "phrase"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(result.plan.blocks.some((b) => b.textureType === "antiphonal")).toBe(
      true
    );
    expect(
      result.plan.transitions.some((t) => t.kind === "antiphonalExchange")
    ).toBe(true);
  });

  it("15. Required melody role preserved", () => {
    const result = plan({ textureProfile: "transparent" });
    for (const b of result.plan.blocks) {
      expect(
        b.activeAssignments.some((id) => String(id).includes("assign-fl"))
      ).toBe(true);
    }
  });

  it("16. Maximum-parts enforcement", () => {
    const result = plan({
      textureProfile: "tutti",
      maximumSimultaneousParts: 2,
      sourcePeakLines: 10,
      densityRamp: [8],
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DENSITY_EXCEEDED
      )
    ).toBe(true);
    for (const b of result.plan.blocks) {
      expect(b.activeAssignments.length).toBeLessThanOrEqual(2);
    }
  });

  it("17. Excessive instrument churn avoidance", () => {
    const result = plan({
      textureProfile: "balanced",
      maxInstrumentChurnPerTransition: 1,
      densityRamp: [2, 6],
      sourcePeakLines: 8,
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M1, 1, 2, "densityChange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    // Continuity preference should keep churn modest, or warn
    const churnDiag = result.plan.diagnostics.filter(
      (d) =>
        d.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_INSTRUMENT_CHURN_EXCESSIVE
    );
    const maxObserved = Math.max(
      0,
      ...result.plan.transitions.map(
        (t) =>
          t.enteringAssignmentIds.length + t.releasingAssignmentIds.length
      )
    );
    expect(churnDiag.length > 0 || maxObserved <= 4).toBe(true);
  });

  it("18. Divisi proposal only when allowed", () => {
    const denied = plan({
      textureProfile: "symphonic",
      allowDivisi: false,
      proposeSectionDirectives: true,
      sourcePeakLines: 8,
      densityRamp: [6],
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(
      denied.plan.proposedSectionDirectives.every(
        (d) => d.mode !== "divisi" && d.mode !== "a2"
      )
    ).toBe(true);

    const allowed = plan({
      textureProfile: "symphonic",
      allowDivisi: true,
      proposeSectionDirectives: true,
      sourcePeakLines: 8,
      densityRamp: [6],
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(
      allowed.plan.proposedSectionDirectives.some((d) => d.mode === "a2")
    ).toBe(true);
  });

  it("19. Explicit a2/tutti proposal", () => {
    const result = plan({
      textureProfile: "tutti",
      allowDivisi: true,
      proposeSectionDirectives: true,
      preferBrassReinforcement: true,
      sourcePeakLines: 10,
      densityRamp: [8],
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(
      result.plan.proposedSectionDirectives.some((d) => d.mode === "tutti")
    ).toBe(true);
  });

  it("20. No arbitrary page/system dependency", () => {
    const result = plan({
      textureProfile: "balanced",
      boundaries: [
        boundary(M1, 0, 1, "userRange"),
        {
          position: pos(M1, 1, 2),
          kind: "page" as TextureBoundaryHint["kind"],
        },
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_BLOCK_INVALID
      )
    ).toBe(true);
    const src = stripComments(
      readFileSync(
        join(MODULE_ROOT, "planOrchestrationTexture.ts"),
        "utf8"
      )
    );
    expect(src).not.toMatch(/\b(systemBreak|pageBreak|vexflow)\b/i);
  });

  it("21. Deterministic block ordering", () => {
    const input = {
      textureProfile: "balanced" as const,
      seed: "det-56",
    };
    const a = plan(input);
    const b = plan(input);
    expect(serializeOrchestrationTexturePlan(a.plan)).toBe(
      serializeOrchestrationTexturePlan(b.plan)
    );
    const ids = a.plan.blocks.map((x) => String(x.id));
    expect([...ids].sort((x, y) => x.localeCompare(y))).toEqual(ids);
  });

  it("22. Source provenance", () => {
    const result = plan({
      textureProfile: "balanced",
      boundaries: [
        boundary(M1, 0, 1, "phrase"),
        boundary(M1, 1, 2, "phrase"),
        boundary(M2, 1, 1, "userRange"),
      ],
    });
    expect(
      result.plan.blocks.some((b) => b.sourceRefs.length > 0) ||
        result.plan.transitions.some((t) => t.sourceRefs.length > 0)
    ).toBe(true);
  });

  it("23. No generated canonical notes", () => {
    const result = plan({ textureProfile: "balanced" });
    const json = serializeOrchestrationTexturePlan(result.plan);
    expect(json).not.toContain("createNote");
    expect(json).not.toContain("proposedEvents");
    for (const file of [
      "planOrchestrationTexture.ts",
      "textureDensityPolicy.ts",
      "textureTypes.ts",
    ]) {
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src).not.toMatch(
        /\b(dispatchEditTransaction|createNote\s*\(|setScoreState)\b/
      );
    }
  });

  it("24. No score mutation", () => {
    const assignments = freezeDeep(orchestraSeeds());
    const boundaries = freezeDeep([
      boundary(M1, 0, 1, "userRange"),
      boundary(M1, 1, 2, "phrase"),
      boundary(M2, 1, 1, "userRange"),
    ]);
    const before = JSON.stringify({ assignments, boundaries });
    plan({
      textureProfile: "balanced",
      assignments,
      boundaries,
    });
    expect(JSON.stringify({ assignments, boundaries })).toBe(before);
  });

  it("Architectural: no store/render deps in texture planner", () => {
    const forbidden =
      /\b(react|zustand|document\.|window\.|VexFlow|vexflow|useMusicStore)\b/i;
    for (const file of readdirSync(MODULE_ROOT)) {
      if (!/texture|planOrchestrationTexture/.test(file)) continue;
      if (!file.endsWith(".ts")) continue;
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });
});
