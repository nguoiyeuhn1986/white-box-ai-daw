/**
 * Phase 5.3 — Orchestral role and instrument assignment planner gate.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase53OrchestralRoleInstrumentAssignmentPlanner.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asInstrumentId,
  asStaffId,
  asTrackId,
  asVoiceId,
  type InstrumentFamily,
} from "@/types/orchestralScore";
import type { InstrumentCapabilities } from "@/lib/orchestralSemantics/types";
import {
  GENERATION_DIAGNOSTIC_CODES,
  asGenerationLocalId,
  evaluateInstrumentRoleEligibility,
  planInstrumentAssignments,
  roleRequestsFromAnalysisCandidates,
  serializeInstrumentAssignmentPlan,
  textureAssignmentBudget,
  type DestinationInstrumentProjection,
  type RoleAssignmentRequest,
  type SerializableAssignmentPlannerInput,
} from "@/lib/fullScoreGeneration";
import type { GenerationTextureProfile } from "@/lib/fullScoreGeneration/types";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");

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
  opts: {
    family: InstrumentFamily;
    registry: string;
    scoreOrder: number;
    track?: string;
    staffIds?: string[];
    voiceIds?: string[];
    range?: { lowMidi?: number; highMidi?: number };
    capabilities?: Partial<InstrumentCapabilities>;
    playerId?: string;
    percussionMapId?: string;
    hasActiveInstrumentChange?: boolean;
  }
): DestinationInstrumentProjection {
  const instrumentId = asInstrumentId(id);
  return Object.freeze({
    instrumentId,
    trackId: asTrackId(opts.track ?? `tr-${id}`),
    registryInstrumentId: opts.registry,
    family: opts.family,
    scoreOrder: opts.scoreOrder,
    capabilities: caps(opts.capabilities),
    staffIds: Object.freeze(
      (opts.staffIds ?? [`staff-${id}`]).map((s) => asStaffId(s))
    ),
    voiceIds: Object.freeze(
      (opts.voiceIds ?? ["v1"]).map((v) => asVoiceId(v))
    ),
    range: opts.range,
    playerId: asInstrumentId(opts.playerId ?? id),
    percussionMapId: opts.percussionMapId,
    hasActiveInstrumentChange: opts.hasActiveInstrumentChange,
  });
}

function baseConstraints(allowed: string[]) {
  return {
    allowedInstrumentIds: allowed.map((a) => asInstrumentId(a)),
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

function roleReq(
  role: RoleAssignmentRequest["role"],
  segment: string,
  opts?: Partial<RoleAssignmentRequest>
): RoleAssignmentRequest {
  return {
    role,
    segmentId: asGenerationLocalId(segment),
    sourceRefs:
      opts?.sourceRefs ??
      Object.freeze([
        Object.freeze({
          noteId: "n-src" as import("@/types/orchestralScore").NoteId,
        }),
      ]),
    sourceRegisterMidi: opts?.sourceRegisterMidi ?? 72,
    confidence: opts?.confidence ?? "high",
    required: opts?.required ?? true,
  };
}

function orchestra(): DestinationInstrumentProjection[] {
  return [
    dest("fl", {
      family: "woodwinds",
      registry: "flute",
      scoreOrder: 10,
      range: { lowMidi: 60, highMidi: 96 },
    }),
    dest("ob", {
      family: "woodwinds",
      registry: "oboe",
      scoreOrder: 20,
      range: { lowMidi: 58, highMidi: 91 },
    }),
    dest("cl", {
      family: "woodwinds",
      registry: "clarinet",
      scoreOrder: 30,
      range: { lowMidi: 50, highMidi: 90 },
    }),
    dest("bn", {
      family: "woodwinds",
      registry: "bassoon",
      scoreOrder: 40,
      range: { lowMidi: 34, highMidi: 72 },
    }),
    dest("hn", {
      family: "brass",
      registry: "horn",
      scoreOrder: 50,
      range: { lowMidi: 41, highMidi: 77 },
    }),
    dest("tpt", {
      family: "brass",
      registry: "trumpet",
      scoreOrder: 60,
      range: { lowMidi: 55, highMidi: 82 },
    }),
    dest("tbn", {
      family: "brass",
      registry: "trombone",
      scoreOrder: 70,
      range: { lowMidi: 40, highMidi: 72 },
    }),
    dest("tba", {
      family: "brass",
      registry: "tuba",
      scoreOrder: 80,
      range: { lowMidi: 28, highMidi: 58 },
    }),
    dest("vn", {
      family: "strings",
      registry: "violin",
      scoreOrder: 90,
      range: { lowMidi: 55, highMidi: 100 },
    }),
    dest("vc", {
      family: "strings",
      registry: "cello",
      scoreOrder: 100,
      range: { lowMidi: 36, highMidi: 72 },
    }),
    dest("cb", {
      family: "strings",
      registry: "contrabass",
      scoreOrder: 110,
      range: { lowMidi: 28, highMidi: 60 },
    }),
    dest("pn", {
      family: "keyboard",
      registry: "piano",
      scoreOrder: 120,
      staffIds: ["staff-pn-u", "staff-pn-l"],
      voiceIds: ["v1", "v2"],
      capabilities: { pairedStaff: true },
      range: { lowMidi: 21, highMidi: 108 },
    }),
    dest("sn", {
      family: "percussion",
      registry: "snare",
      scoreOrder: 130,
      capabilities: { pitched: false, unpitched: true },
      percussionMapId: "map-snare",
    }),
  ];
}

function plan(
  overrides: Partial<SerializableAssignmentPlannerInput> & {
    roleRequests: RoleAssignmentRequest[];
    textureProfile?: GenerationTextureProfile;
  }
) {
  const destinations = overrides.destinations ?? orchestra();
  const allowed =
    overrides.constraints?.allowedInstrumentIds?.map(String) ??
    destinations.map((d) => String(d.instrumentId));
  return planInstrumentAssignments({
    seed: overrides.seed ?? "seed-53",
    textureProfile: overrides.textureProfile ?? "balanced",
    constraints: overrides.constraints ?? baseConstraints(allowed),
    destinations,
    roleRequests: overrides.roleRequests,
    preferredInstrumentIds: overrides.preferredInstrumentIds,
    occupiedPlayerIds: overrides.occupiedPlayerIds,
  });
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

describe("Phase 5.3 — Orchestral role and instrument assignment planner", () => {
  it("1. Melody assigned to eligible winds", () => {
    const result = plan({
      roleRequests: [
        roleReq("primaryMelody", "seg-mel", { sourceRegisterMidi: 76 }),
      ],
      preferredInstrumentIds: [asInstrumentId("fl")],
    });
    expect(result.status).toBe("success");
    expect(result.plan.assignments[0]?.role).toBe("primaryMelody");
    expect(["fl", "ob", "cl", "vn"]).toContain(
      String(result.plan.assignments[0]?.instrumentId)
    );
  });

  it("2. Bass assigned to low instruments", () => {
    const result = plan({
      roleRequests: [
        roleReq("bass", "seg-bass", { sourceRegisterMidi: 36 }),
      ],
    });
    expect(result.status).toBe("success");
    expect(["cb", "tba", "vc", "bn"]).toContain(
      String(result.plan.assignments[0]?.instrumentId)
    );
  });

  it("3. Harmonic support assignment", () => {
    const result = plan({
      roleRequests: [
        roleReq("harmonicSupport", "seg-harm", {
          required: false,
          sourceRegisterMidi: 60,
        }),
      ],
    });
    expect(result.plan.assignments.length).toBe(1);
    expect(result.plan.assignments[0]?.role).toBe("harmonicSupport");
  });

  it("4. Rhythmic accompaniment assignment", () => {
    const result = plan({
      roleRequests: [
        roleReq("rhythmicAccompaniment", "seg-rhythm", { required: false }),
      ],
    });
    expect(result.plan.assignments[0]?.role).toBe("rhythmicAccompaniment");
  });

  it("5. Color doubling", () => {
    const result = plan({
      textureProfile: "balanced",
      roleRequests: [
        roleReq("primaryMelody", "seg-mel", { sourceRegisterMidi: 74 }),
        roleReq("colorDoubling", "seg-color", { required: false }),
      ],
    });
    expect(
      result.plan.assignments.some((a) => a.role === "colorDoubling") ||
        result.plan.unassignedRoles.some((u) => u.role === "colorDoubling")
    ).toBe(true);
  });

  it("6. Transparent profile limits assignments", () => {
    const budget = textureAssignmentBudget("transparent");
    expect(budget.maxInstruments).toBe(3);
    expect(budget.allowColorDoubling).toBe(false);
    const result = plan({
      textureProfile: "transparent",
      roleRequests: [
        roleReq("primaryMelody", "seg-1"),
        roleReq("bass", "seg-2", { sourceRegisterMidi: 36 }),
        roleReq("harmonicSupport", "seg-3", { required: false }),
        roleReq("colorDoubling", "seg-4", { required: false }),
      ],
    });
    expect(result.plan.assignments.length).toBeLessThanOrEqual(3);
    expect(
      result.plan.unassignedRoles.some((u) => u.role === "colorDoubling")
    ).toBe(true);
  });

  it("7. Chamber profile", () => {
    const budget = textureAssignmentBudget("chamber");
    expect(budget.maxDoublingPerRole).toBe(1);
    const result = plan({
      textureProfile: "chamber",
      roleRequests: [
        roleReq("primaryMelody", "seg-m"),
        roleReq("bass", "seg-b", { sourceRegisterMidi: 40 }),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.plan.assignments.length).toBe(2);
  });

  it("8. Balanced profile", () => {
    const result = plan({
      textureProfile: "balanced",
      roleRequests: [
        roleReq("primaryMelody", "seg-m"),
        roleReq("bass", "seg-b", { sourceRegisterMidi: 40 }),
        roleReq("harmonicSupport", "seg-h", { required: false }),
      ],
    });
    expect(result.plan.assignments.length).toBeGreaterThanOrEqual(2);
  });

  it("9. Symphonic profile", () => {
    const budget = textureAssignmentBudget("symphonic");
    expect(budget.maxInstruments).toBeGreaterThanOrEqual(10);
    const result = plan({
      textureProfile: "symphonic",
      roleRequests: [
        roleReq("primaryMelody", "seg-m"),
        roleReq("secondaryMelody", "seg-s", { required: false }),
        roleReq("bass", "seg-b", { sourceRegisterMidi: 36 }),
        roleReq("harmonicSupport", "seg-h", { required: false }),
        roleReq("colorDoubling", "seg-c", { required: false }),
      ],
    });
    expect(result.plan.assignments.length).toBeGreaterThanOrEqual(3);
  });

  it("10. Tutti profile", () => {
    const budget = textureAssignmentBudget("tutti");
    expect(budget.maxInstruments).toBeGreaterThanOrEqual(20);
    const result = plan({
      textureProfile: "tutti",
      roleRequests: [
        roleReq("primaryMelody", "seg-m"),
        roleReq("bass", "seg-b", { sourceRegisterMidi: 36 }),
        roleReq("harmonicSupport", "seg-h", { required: false }),
        roleReq("rhythmicAccompaniment", "seg-r", { required: false }),
        roleReq("colorDoubling", "seg-c", { required: false }),
      ],
    });
    expect(result.plan.assignments.length).toBeGreaterThanOrEqual(3);
  });

  it("11. Required instrument respected", () => {
    const result = plan({
      constraints: {
        ...baseConstraints(["fl", "ob", "bn"]),
        requiredInstrumentIds: [asInstrumentId("fl")],
      },
      preferredInstrumentIds: [asInstrumentId("fl")],
      roleRequests: [roleReq("primaryMelody", "seg-m")],
    });
    expect(result.status).toBe("success");
    expect(String(result.plan.assignments[0]?.instrumentId)).toBe("fl");
    expect(result.plan.assignments[0]?.rationale).toContain(
      "REQUIRED_INSTRUMENT"
    );
  });

  it("12. Forbidden instrument excluded", () => {
    const result = plan({
      constraints: {
        ...baseConstraints(["fl", "ob", "vn"]),
        forbiddenInstrumentIds: [asInstrumentId("fl")],
      },
      preferredInstrumentIds: [asInstrumentId("fl")],
      roleRequests: [roleReq("primaryMelody", "seg-m")],
    });
    expect(String(result.plan.assignments[0]?.instrumentId)).not.toBe("fl");
  });

  it("13. Unsupported instrument rejected", () => {
    const elig = evaluateInstrumentRoleEligibility(
      "primaryMelody",
      dest("sn", {
        family: "percussion",
        registry: "snare",
        scoreOrder: 1,
        capabilities: { pitched: false, unpitched: true },
      }),
      { allowUnpitchedPercussion: false }
    );
    expect(elig.eligible).toBe(false);
  });

  it("14. Unpitched percussion only for compatible role", () => {
    const result = plan({
      constraints: {
        ...baseConstraints(["sn", "fl"]),
        allowUnpitchedPercussion: true,
      },
      destinations: [
        dest("sn", {
          family: "percussion",
          registry: "snare",
          scoreOrder: 1,
          capabilities: { pitched: false, unpitched: true },
          percussionMapId: "map-snare",
        }),
        dest("fl", {
          family: "woodwinds",
          registry: "flute",
          scoreOrder: 2,
        }),
      ],
      roleRequests: [
        roleReq("percussionPulse", "seg-perc", { required: false }),
      ],
    });
    expect(String(result.plan.assignments[0]?.instrumentId)).toBe("sn");
  });

  it("15. Paired-staff instrument candidate staff resolution", () => {
    const result = plan({
      preferredInstrumentIds: [asInstrumentId("pn")],
      constraints: {
        ...baseConstraints(["pn", "fl"]),
        requiredInstrumentIds: [asInstrumentId("pn")],
      },
      roleRequests: [roleReq("harmonicSupport", "seg-pn", { required: false })],
    });
    const pn = result.plan.assignments.find(
      (a) => String(a.instrumentId) === "pn"
    );
    expect(pn?.candidateStaffIds.map(String)).toEqual([
      "staff-pn-u",
      "staff-pn-l",
    ]);
  });

  it("16. Instrument-change segment resolution", () => {
    const result = plan({
      destinations: [
        dest("fl", {
          family: "woodwinds",
          registry: "flute",
          scoreOrder: 1,
          hasActiveInstrumentChange: true,
        }),
        dest("ob", {
          family: "woodwinds",
          registry: "oboe",
          scoreOrder: 2,
        }),
      ],
      constraints: baseConstraints(["fl", "ob"]),
      roleRequests: [roleReq("primaryMelody", "seg-m")],
    });
    expect(result.plan.assignments.length).toBe(1);
    // Still assignable — change flag does not block eligibility in 5.3
    expect(result.plan.assignments[0]?.instrumentId).toBeDefined();
  });

  it("17. Maximum simultaneous parts", () => {
    const result = plan({
      textureProfile: "tutti",
      constraints: {
        ...baseConstraints(
          orchestra().map((d) => String(d.instrumentId))
        ),
        maximumSimultaneousParts: 1,
      },
      roleRequests: [
        roleReq("primaryMelody", "seg-1"),
        roleReq("bass", "seg-2", { sourceRegisterMidi: 36 }),
      ],
    });
    expect(result.plan.assignments.length).toBe(1);
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED
      )
    ).toBe(true);
  });

  it("18. Stable canonical order tie-break", () => {
    const result = plan({
      destinations: [
        dest("b-inst", {
          family: "woodwinds",
          registry: "clarinet",
          scoreOrder: 2,
          range: { lowMidi: 50, highMidi: 90 },
        }),
        dest("a-inst", {
          family: "woodwinds",
          registry: "flute",
          scoreOrder: 1,
          range: { lowMidi: 50, highMidi: 90 },
        }),
      ],
      constraints: baseConstraints(["a-inst", "b-inst"]),
      roleRequests: [roleReq("primaryMelody", "seg-m", { sourceRegisterMidi: 70 })],
    });
    expect(String(result.plan.assignments[0]?.instrumentId)).toBe("a-inst");
  });

  it("19. Same input/seed produces same assignments", () => {
    const input = {
      roleRequests: [
        roleReq("primaryMelody", "seg-m"),
        roleReq("bass", "seg-b", { sourceRegisterMidi: 36 }),
      ],
      seed: "same-seed",
    };
    const a = plan(input);
    const b = plan(input);
    expect(serializeInstrumentAssignmentPlan(a.plan)).toBe(
      serializeInstrumentAssignmentPlan(b.plan)
    );
  });

  it("20. Required-role failure", () => {
    const result = plan({
      destinations: [
        dest("sn", {
          family: "percussion",
          registry: "snare",
          scoreOrder: 1,
          capabilities: { pitched: false, unpitched: true },
        }),
      ],
      constraints: {
        ...baseConstraints(["sn"]),
        allowUnpitchedPercussion: false,
      },
      roleRequests: [roleReq("primaryMelody", "seg-m", { required: true })],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED
      )
    ).toBe(true);
  });

  it("21. Optional-role omission diagnostic", () => {
    const result = plan({
      textureProfile: "transparent",
      roleRequests: [
        roleReq("primaryMelody", "seg-m"),
        roleReq("colorDoubling", "seg-c", { required: false }),
      ],
    });
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED
      )
    ).toBe(true);
  });

  it("22. No pitch generation", () => {
    const result = plan({
      roleRequests: [roleReq("primaryMelody", "seg-m")],
    });
    const json = serializeInstrumentAssignmentPlan(result.plan);
    expect(json).not.toContain('"pitch"');
    expect(json).not.toContain('"octave"');
    expect(json).not.toContain("registerMidi");
  });

  it("23. No note creation", () => {
    const result = plan({
      roleRequests: [roleReq("primaryMelody", "seg-m")],
    });
    const json = serializeInstrumentAssignmentPlan(result.plan);
    expect(json).not.toContain("proposedEvents");
    expect(json).not.toContain("createNote");
    expect(result.plan.assignments.every((a) => String(a.id).startsWith("assign-"))).toBe(
      true
    );
  });

  it("24. No document mutation", () => {
    const forbidden =
      /\b(dispatchEditTransaction|executeEditTransactionWithHistory|setScoreState|createNote\s*\(|applyAiSuggestion)\b/;
    for (const file of [
      "planInstrumentAssignments.ts",
      "roleEligibility.ts",
      "textureAssignmentPolicy.ts",
      "assignmentTypes.ts",
    ]) {
      const src = stripComments(
        readFileSync(join(MODULE_ROOT, file), "utf8")
      );
      expect(src, file).not.toMatch(forbidden);
    }
  });

  it("25. Source traceability", () => {
    const result = plan({
      roleRequests: [
        roleReq("primaryMelody", "seg-m", {
          sourceRefs: Object.freeze([
            Object.freeze({
              noteId: "n1" as import("@/types/orchestralScore").NoteId,
            }),
            Object.freeze({
              noteId: "n2" as import("@/types/orchestralScore").NoteId,
            }),
          ]),
        }),
      ],
    });
    expect(result.plan.assignments[0]?.sourceRefs.length).toBe(2);
    expect(
      result.plan.assignments[0]?.sourceRefs.map((r) => String(r.noteId))
    ).toEqual(["n1", "n2"]);
  });

  it("26. Input immutability", () => {
    const roleRequests = freezeDeep([
      roleReq("primaryMelody", "seg-m"),
      roleReq("bass", "seg-b", { sourceRegisterMidi: 40 }),
    ]);
    const destinations = freezeDeep(orchestra());
    const before = JSON.stringify({ roleRequests, destinations });
    plan({ roleRequests, destinations, seed: "immut" });
    expect(JSON.stringify({ roleRequests, destinations })).toBe(before);
  });

  it("Architectural: analysis candidates map to planning roles", () => {
    const requests = roleRequestsFromAnalysisCandidates({
      melody: [
        {
          id: "melody-0",
          sourceNoteIds: ["n1" as import("@/types/orchestralScore").NoteId],
          confidence: "high",
          registerMidi: 72,
        },
      ],
      bass: [
        {
          id: "bass-0",
          sourceNoteIds: ["n2" as import("@/types/orchestralScore").NoteId],
          confidence: "high",
          registerMidi: 36,
        },
      ],
      inner: [],
    });
    expect(requests[0]?.role).toBe("primaryMelody");
    expect(requests[1]?.role).toBe("bass");
  });

  it("Architectural: no store/render dependencies in assignment modules", () => {
    const forbidden =
      /\b(react|zustand|document\.|window\.|HTMLElement|VexFlow|vexflow|useMusicStore)\b/i;
    for (const file of readModuleSources()) {
      if (
        !file.includes("assignment") &&
        !file.includes("roleEligibility") &&
        !file.includes("textureAssignment") &&
        !file.includes("planInstrument")
      ) {
        continue;
      }
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });
});
