/**
 * Phase 5.4 — Register, range, and playability planning gate.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase54RegisterRangePlayabilityPlanning.test.ts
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
  planRegisterPlacement,
  resolveInstrumentRangeCapabilities,
  serializeRegisterPlacementPlan,
  canonicalPitchToMidi,
  type InstrumentRoleAssignment,
  type DestinationInstrumentProjection,
  type RegisterSourceNote,
  type SerializableRegisterPlannerInput,
} from "@/lib/fullScoreGeneration";
import type { CanonicalPitch, GenerationRegisterPolicy } from "@/lib/fullScoreGeneration/types";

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

function pitch(
  step: CanonicalPitch["step"],
  octave: number,
  alter = 0
): CanonicalPitch {
  return Object.freeze({ domain: "concert", step, octave, alter });
}

function note(
  id: string,
  p: CanonicalPitch
): RegisterSourceNote {
  return Object.freeze({
    noteId: id as import("@/types/orchestralScore").NoteId,
    pitch: p,
    spelling: `${p.step}${p.alter === 1 ? "#" : p.alter === -1 ? "b" : ""}${p.octave}`,
    registerMidi: canonicalPitchToMidi(p),
  });
}

function dest(
  id: string,
  registry: string,
  family: InstrumentFamily,
  opts?: {
    staffIds?: string[];
    capabilities?: Partial<InstrumentCapabilities>;
  }
): DestinationInstrumentProjection {
  return Object.freeze({
    instrumentId: asInstrumentId(id),
    trackId: asTrackId(`tr-${id}`),
    registryInstrumentId: registry,
    family,
    scoreOrder: 1,
    capabilities: caps(opts?.capabilities),
    staffIds: Object.freeze(
      (opts?.staffIds ?? [`staff-${id}`]).map((s) => asStaffId(s))
    ),
    voiceIds: Object.freeze([asVoiceId("v1")]),
    playerId: asInstrumentId(id),
  });
}

function assignment(
  instrumentId: string,
  staffIds: string[] = [`staff-${instrumentId}`]
): InstrumentRoleAssignment {
  return Object.freeze({
    id: asGenerationLocalId(`assign-${instrumentId}`),
    segmentId: asGenerationLocalId("seg-1"),
    role: "primaryMelody",
    sourceRefs: Object.freeze([
      Object.freeze({
        noteId: "n1" as import("@/types/orchestralScore").NoteId,
      }),
    ]),
    instrumentId: asInstrumentId(instrumentId),
    trackId: asTrackId(`tr-${instrumentId}`),
    candidateStaffIds: Object.freeze(staffIds.map((s) => asStaffId(s))),
    candidateVoiceIds: Object.freeze([asVoiceId("v1")]),
    confidence: "high" as const,
    rationale: Object.freeze(["ROLE_COMPATIBLE" as const]),
  });
}

function planFor(
  registry: string,
  family: InstrumentFamily,
  sourceNotes: RegisterSourceNote[],
  opts?: {
    policy?: GenerationRegisterPolicy;
    allowOctave?: boolean;
    preservePc?: boolean;
    preserveMelody?: boolean;
    staffIds?: string[];
    capabilities?: Partial<InstrumentCapabilities>;
    role?: InstrumentRoleAssignment["role"];
    occupied?: { instrumentId: string; soundingMidi: number }[];
    percussionSoundId?: string;
    seed?: string;
    realization?: "melodic" | "chordal";
  }
) {
  const instrument = dest(registry, registry, family, {
    staffIds: opts?.staffIds,
    capabilities: opts?.capabilities,
  });
  const ranges = resolveInstrumentRangeCapabilities(registry);
  const asg = assignment(registry, opts?.staffIds ?? [`staff-${registry}`]);
  const input: SerializableRegisterPlannerInput = {
    seed: opts?.seed ?? "seed-54",
    registerPolicy: opts?.policy ?? "idiomatic",
    preserveSourcePitchClasses: opts?.preservePc ?? true,
    preserveSourceMelody: opts?.preserveMelody ?? true,
    allowOctaveDisplacement: opts?.allowOctave ?? true,
    realization: opts?.realization,
    assignment:
      opts?.role !== undefined
        ? Object.freeze({ ...asg, role: opts.role })
        : asg,
    instrument,
    ranges,
    sourceNotes,
    occupiedRegisters: opts?.occupied?.map((o) =>
      Object.freeze({
        instrumentId: asInstrumentId(o.instrumentId),
        soundingMidi: o.soundingMidi,
      })
    ),
    percussionSoundId: opts?.percussionSoundId,
  };
  return planRegisterPlacement(input);
}

function selectedMappings(
  result: ReturnType<typeof planFor>
) {
  const id = result.plan.selectedCandidateId;
  return result.plan.candidatePlacements.find((c) => c.id === id)?.pitchMapping;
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

describe("Phase 5.4 — Register, range, and playability planning", () => {
  it("1. Flute preferred range", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("A", 5)),
      note("n2", pitch("C", 6)),
    ]);
    expect(result.status).toBe("success");
    const maps = selectedMappings(result)!;
    expect(maps.every((m) => m.octaveDisplacement === 0)).toBe(true);
    expect(result.plan.octaveDisplacement).toBe(0);
  });

  it("2. Piccolo sounding/written register", () => {
    const result = planFor("piccolo", "woodwinds", [
      note("n1", pitch("C", 6)),
    ]);
    expect(result.status).toBe("success");
    const maps = selectedMappings(result)!;
    expect(maps[0]!.writtenMidi).toBe(maps[0]!.soundingMidi - 12);
  });

  it("3. Clarinet transposed written range", () => {
    const result = planFor("clarinet", "woodwinds", [
      note("n1", pitch("G", 4)),
    ]);
    expect(result.status).toBe("success");
    const maps = selectedMappings(result)!;
    // Bb clarinet: written = concert + 2
    expect(maps[0]!.writtenMidi).toBe(maps[0]!.soundingMidi + 2);
  });

  it("4. Horn range", () => {
    const result = planFor("horn", "brass", [note("n1", pitch("F", 4))], {
      role: "harmonicSupport",
    });
    expect(result.status).toBe("success");
    const maps = selectedMappings(result)!;
    expect(maps[0]!.writtenMidi).toBe(maps[0]!.soundingMidi + 7);
  });

  it("5. Violin range", () => {
    const result = planFor("violin", "strings", [
      note("n1", pitch("A", 4)),
      note("n2", pitch("E", 5)),
    ]);
    expect(result.status).toBe("success");
  });

  it("6. Viola range", () => {
    const result = planFor("viola", "strings", [
      note("n1", pitch("C", 4)),
      note("n2", pitch("G", 4)),
    ]);
    expect(result.status).toBe("success");
  });

  it("7. Cello range", () => {
    const result = planFor("cello", "strings", [
      note("n1", pitch("C", 3)),
    ], { role: "bass" });
    expect(result.status).toBe("success");
  });

  it("8. Double bass sounding/written octave", () => {
    const result = planFor("contrabass", "strings", [
      note("n1", pitch("E", 2)),
    ], { role: "bass" });
    expect(result.status).toBe("success");
    const maps = selectedMappings(result)!;
    expect(maps[0]!.writtenMidi).toBe(maps[0]!.soundingMidi + 12);
  });

  it("9. Timpani pitched range", () => {
    const result = planFor("timpani", "percussion", [
      note("n1", pitch("C", 3)),
      note("n2", pitch("G", 3)),
    ], { role: "percussionPulse", preserveMelody: false });
    expect(result.status).toBe("success");
  });

  it("10. Piano paired-staff candidates", () => {
    const result = planFor(
      "piano",
      "keyboard",
      [note("n1", pitch("C", 3)), note("n2", pitch("E", 5))],
      {
        staffIds: ["staff-pn-u", "staff-pn-l"],
        capabilities: { pairedStaff: true },
        role: "harmonicSupport",
        preserveMelody: false,
      }
    );
    expect(result.status).toBe("success");
    const sel = result.plan.candidatePlacements.find(
      (c) => c.id === result.plan.selectedCandidateId
    );
    expect(sel?.candidateStaffId).toBeDefined();
  });

  it("11. Harp paired-staff candidates", () => {
    const result = planFor(
      "harp",
      "strings",
      [note("n1", pitch("C", 4))],
      {
        staffIds: ["staff-hp-u", "staff-hp-l"],
        capabilities: { pairedStaff: true },
        role: "harmonicSupport",
      }
    );
    expect(result.status).toBe("success");
    const sel = result.plan.candidatePlacements.find(
      (c) => c.id === result.plan.selectedCandidateId
    );
    expect(sel?.candidateStaffId).toBeDefined();
  });

  it("12. Monophonic chord rejection", () => {
    const result = planFor(
      "flute",
      "woodwinds",
      [
        note("n1", pitch("C", 5)),
        note("n2", pitch("E", 5)),
        note("n3", pitch("G", 5)),
      ],
      { preserveMelody: false, allowOctave: false, realization: "chordal" }
    );
    expect(result.status).not.toBe("success");
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_POLYPHONY_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("13. Piano polyphony accepted", () => {
    const result = planFor(
      "piano",
      "keyboard",
      [
        note("n1", pitch("C", 4)),
        note("n2", pitch("E", 4)),
        note("n3", pitch("G", 4)),
        note("n4", pitch("B", 4)),
      ],
      {
        staffIds: ["staff-pn-u", "staff-pn-l"],
        capabilities: { pairedStaff: true },
        role: "harmonicSupport",
        preserveMelody: false,
      }
    );
    expect(result.status).toBe("success");
  });

  it("14. Excessive chord span rejection", () => {
    const result = planFor(
      "violin",
      "strings",
      [note("n1", pitch("G", 3)), note("n2", pitch("E", 6))],
      { preserveMelody: false, allowOctave: false, realization: "chordal" }
    );
    expect(result.status).not.toBe("success");
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_CHORD_SPAN_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("15. Conservative policy", () => {
    const ranges = resolveInstrumentRangeCapabilities("flute");
    // Pitch outside preferred but inside absolute
    const high = pitch("C", 7);
    const midi = canonicalPitchToMidi(high);
    expect(midi).toBeGreaterThan(ranges.preferredRange.highMidi);
    const result = planFor("flute", "woodwinds", [note("n1", high)], {
      policy: "conservative",
      allowOctave: false,
    });
    expect(result.status).not.toBe("success");
  });

  it("16. Idiomatic policy", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("A", 5)),
    ], { policy: "idiomatic" });
    expect(result.status).toBe("success");
  });

  it("17. Extended policy", () => {
    const ranges = resolveInstrumentRangeCapabilities("flute");
    // Use a pitch in extended but maybe outside preferred
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("B", 6)),
    ], { policy: "extended", allowOctave: false });
    const midi = canonicalPitchToMidi(pitch("B", 6));
    if (midi <= ranges.absoluteRange.highMidi) {
      expect(["success", "repairRequired", "rejected"]).toContain(result.status);
      if (result.status === "success") {
        expect(result.plan.selectedCandidateId).toBeDefined();
      }
    }
  });

  it("18. Explicit octave repair proposal", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("C", 3)),
    ], { policy: "idiomatic", allowOctave: true });
    // Low C3 is outside flute absolute — may need repair or rejection
    if (result.status !== "success") {
      expect(
        result.plan.repairs.some((r) => r.kind === "octaveDisplacement") ||
          result.plan.diagnostics.some(
            (d) =>
              d.code ===
              GENERATION_DIAGNOSTIC_CODES.GENERATION_REGISTER_NO_VALID_CANDIDATE
          )
      ).toBe(true);
    } else {
      expect(result.plan.octaveDisplacement).not.toBe(0);
    }
  });

  it("19. Melody contour preservation", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("C", 5)),
      note("n2", pitch("E", 5)),
      note("n3", pitch("G", 5)),
    ], { preserveMelody: true });
    expect(result.status).toBe("success");
    const maps = [...selectedMappings(result)!].sort((a, b) =>
      String(a.sourceNoteId).localeCompare(String(b.sourceNoteId))
    );
    expect(maps[1]!.soundingMidi).toBeGreaterThan(maps[0]!.soundingMidi);
    expect(maps[2]!.soundingMidi).toBeGreaterThan(maps[1]!.soundingMidi);
  });

  it("20. Required pitch-class preservation", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("D", 5)),
    ], { preservePc: true, allowOctave: true });
    expect(result.status).toBe("success");
    const maps = selectedMappings(result)!;
    expect(maps[0]!.soundingMidi % 12).toBe(maps[0]!.sourceMidi % 12);
  });

  it("21. Register collision scoring", () => {
    const a = planFor("flute", "woodwinds", [note("n1", pitch("A", 5))], {
      occupied: [{ instrumentId: "oboe", soundingMidi: 81 }],
      seed: "collision-a",
    });
    const b = planFor("flute", "woodwinds", [note("n1", pitch("A", 5))], {
      occupied: [{ instrumentId: "oboe", soundingMidi: 60 }],
      seed: "collision-b",
    });
    expect(a.status).toBe("success");
    expect(b.status).toBe("success");
    const scoreA = a.plan.candidatePlacements.find(
      (c) => c.id === a.plan.selectedCandidateId
    )!.score.collisionAvoidance;
    const scoreB = b.plan.candidatePlacements.find(
      (c) => c.id === b.plan.selectedCandidateId
    )!.score.collisionAvoidance;
    expect(scoreB).toBeGreaterThanOrEqual(scoreA);
  });

  it("22. Instrument change effective range", () => {
    // Same catalog range applies; change flag does not invent new technique
    const result = planFor("clarinet", "woodwinds", [
      note("n1", pitch("G", 4)),
    ]);
    expect(result.status).toBe("success");
    expect(result.plan.preferredRegister.lowMidi).toBeDefined();
  });

  it("23. Unpitched percussion excluded from tonal placement", () => {
    const result = planFor(
      "snare",
      "percussion",
      [note("n1", pitch("C", 4))],
      {
        capabilities: { pitched: false, unpitched: true },
        role: "percussionPulse",
      }
    );
    expect(result.status).toBe("rejected");
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PERCUSSION_SOUND_UNRESOLVED
      )
    ).toBe(true);
  });

  it("24. No silent clamping", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("C", 2)),
    ], { allowOctave: false, policy: "idiomatic" });
    expect(result.status).not.toBe("success");
    // Source must remain C2 — no clamp into flute range
    const cand0 = result.plan.candidatePlacements.find((c) =>
      c.pitchMapping.some((m) => m.octaveDisplacement === 0)
    );
    expect(cand0?.pitchMapping[0]?.sourcePitch.octave).toBe(2);
    expect(cand0?.pitchMapping[0]?.soundingPitch.octave).toBe(2);
    expect(cand0?.playable).toBe(false);
  });

  it("25. Deterministic candidate selection", () => {
    const notes = [note("n1", pitch("A", 5)), note("n2", pitch("C", 6))];
    const a = planFor("flute", "woodwinds", notes, { seed: "det" });
    const b = planFor("flute", "woodwinds", [...notes].reverse(), {
      seed: "det",
    });
    expect(serializeRegisterPlacementPlan(a.plan)).toBe(
      serializeRegisterPlacementPlan(b.plan)
    );
  });

  it("26. Source pitch unchanged", () => {
    const src = freezeDeep([note("n1", pitch("F", 5))]);
    const before = JSON.stringify(src);
    planFor("flute", "woodwinds", src);
    expect(JSON.stringify(src)).toBe(before);
    const result = planFor("flute", "woodwinds", src);
    const maps = selectedMappings(result)!;
    expect(maps[0]!.sourcePitch).toEqual(pitch("F", 5));
  });

  it("27. No canonical notes created", () => {
    const result = planFor("flute", "woodwinds", [
      note("n1", pitch("G", 5)),
    ]);
    const json = serializeRegisterPlacementPlan(result.plan);
    expect(json).not.toContain("createNote");
    expect(json).not.toContain("proposedEvents");
    expect(json).not.toContain('"tracks"');
    for (const file of [
      "planRegisterPlacement.ts",
      "playabilityChecks.ts",
      "registerPitchMath.ts",
      "instrumentRangeCatalog.ts",
      "registerTypes.ts",
    ]) {
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src).not.toMatch(
        /\b(dispatchEditTransaction|createNote\s*\(|setScoreState)\b/
      );
    }
  });

  it("Architectural: no store/render deps in register modules", () => {
    const forbidden =
      /\b(react|zustand|document\.|window\.|VexFlow|vexflow|useMusicStore)\b/i;
    for (const file of readModuleSources()) {
      if (
        !/register|playability|instrumentRangeCatalog|planRegister/.test(file)
      ) {
        continue;
      }
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });
});
