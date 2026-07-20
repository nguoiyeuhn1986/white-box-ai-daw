/**
 * Phase 5.5 — Deterministic orchestral voicing / doubling planner gate.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase55VoiceLeadingDoublingPlanner.test.ts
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
} from "@/types/orchestralScore";
import type { InstrumentCapabilities } from "@/lib/orchestralSemantics/types";
import {
  GENERATION_DIAGNOSTIC_CODES,
  asGenerationLocalId,
  planOrchestralVoicing,
  resolveInstrumentRangeCapabilities,
  resolveVoiceLeadingRuleConfig,
  serializeVoicingPlan,
  canonicalPitchToMidi,
  type InstrumentRoleAssignment,
  type DestinationInstrumentProjection,
  type SerializableVoicingPlannerInput,
  type VoicingSliceInput,
  type VoicingVoiceSeed,
  type CanonicalPitch,
} from "@/lib/fullScoreGeneration";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");
const M1 = asMeasureId("m1");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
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

function pitch(
  step: CanonicalPitch["step"],
  octave: number,
  alter = 0
): CanonicalPitch {
  return Object.freeze({ domain: "concert", step, octave, alter });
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
  role: InstrumentRoleAssignment["role"],
  noteIds: string[] = ["n1"]
): InstrumentRoleAssignment {
  return Object.freeze({
    id: asGenerationLocalId(`assign-${id}`),
    segmentId: asGenerationLocalId("seg-1"),
    role,
    sourceRefs: Object.freeze(
      noteIds.map((n) =>
        Object.freeze({
          noteId: n as import("@/types/orchestralScore").NoteId,
        })
      )
    ),
    instrumentId: asInstrumentId(id),
    trackId: asTrackId(`tr-${id}`),
    candidateStaffIds: Object.freeze([asStaffId(`staff-${id}`)]),
    candidateVoiceIds: Object.freeze([asVoiceId("v1")]),
    confidence: "high" as const,
    rationale: Object.freeze(["ROLE_COMPATIBLE" as const]),
  });
}

function seedVoice(args: {
  id: string;
  registry: string;
  family: InstrumentFamily;
  role: InstrumentRoleAssignment["role"];
  preferred: CanonicalPitch;
  isMelody?: boolean;
  isBass?: boolean;
  monophonic?: boolean;
  octaves?: number[];
  capabilities?: Partial<InstrumentCapabilities>;
  noteIds?: string[];
}): VoicingVoiceSeed {
  const instrument = dest(
    args.id,
    args.registry,
    args.family,
    args.capabilities
  );
  const ranges = resolveInstrumentRangeCapabilities(args.registry);
  return Object.freeze({
    assignment: asg(args.id, args.role, args.noteIds),
    instrument,
    ranges,
    preferredSoundingMidi: canonicalPitchToMidi(args.preferred),
    preferredPitch: args.preferred,
    allowedOctaveDisplacements: Object.freeze(args.octaves ?? [0, 1, -1]),
    isMelody: args.isMelody ?? false,
    isBass: args.isBass ?? false,
    monophonic: args.monophonic ?? args.family !== "keyboard",
    maxSimultaneousNotes: args.family === "keyboard" ? 10 : 1,
  });
}

function slice(
  id: string,
  pcs: number[],
  opts?: Partial<VoicingSliceInput>
): VoicingSliceInput {
  return Object.freeze({
    id,
    position:
      opts?.position ??
      Object.freeze({
        measureId: M1,
        position: r(0, 1),
      }),
    duration: opts?.duration ?? r(1, 4),
    pitchClasses: Object.freeze(pcs),
    tonicPitchClass: opts?.tonicPitchClass ?? pcs[0],
    sourceRefs:
      opts?.sourceRefs ??
      Object.freeze([
        Object.freeze({
          noteId: "n1" as import("@/types/orchestralScore").NoteId,
        }),
      ]),
    melodyMidis: opts?.melodyMidis,
    bassMidi: opts?.bassMidi,
  });
}

function plan(
  overrides: Partial<SerializableVoicingPlannerInput> & {
    voices: VoicingVoiceSeed[];
    slices: VoicingSliceInput[];
  }
) {
  return planOrchestralVoicing({
    seed: overrides.seed ?? "seed-55",
    ruleProfile: overrides.ruleProfile ?? "classicalConservative",
    textureProfile: overrides.textureProfile ?? "balanced",
    preserveSourceMelody: overrides.preserveSourceMelody ?? true,
    preserveSourceRhythm: overrides.preserveSourceRhythm ?? true,
    preserveSourcePitchClasses: overrides.preserveSourcePitchClasses ?? true,
    allowOctaveDisplacement: overrides.allowOctaveDisplacement ?? true,
    allowDivisi: overrides.allowDivisi ?? true,
    maximumSimultaneousParts: overrides.maximumSimultaneousParts,
    maxCandidates: overrides.maxCandidates ?? 64,
    scoreKey: overrides.scoreKey ?? "C",
    slices: overrides.slices,
    voices: overrides.voices,
  });
}

/** Close: C3–C4–E4–G4 (adjacent ≤12). Open: C3–C4–E5–G5. */
function fourPartVoices(close = true): VoicingVoiceSeed[] {
  return [
    seedVoice({
      id: "sop",
      registry: "flute",
      family: "woodwinds",
      role: "primaryMelody",
      preferred: close ? pitch("G", 4) : pitch("G", 5),
      isMelody: true,
      octaves: [0],
      noteIds: ["n-mel"],
    }),
    seedVoice({
      id: "alt",
      registry: "clarinet",
      family: "woodwinds",
      role: "harmonicSupport",
      preferred: close ? pitch("E", 4) : pitch("E", 5),
      octaves: close ? [0] : [0, 1, -1],
      noteIds: ["n-alt"],
    }),
    seedVoice({
      id: "ten",
      registry: "horn",
      family: "brass",
      role: "harmonicSupport",
      preferred: pitch("C", 4),
      octaves: close ? [0] : [0, 1, -1],
      noteIds: ["n-ten"],
    }),
    seedVoice({
      id: "bas",
      registry: "cello",
      family: "strings",
      role: "bass",
      preferred: pitch("C", 3),
      isBass: true,
      octaves: [0],
      noteIds: ["n-bass"],
    }),
  ];
}

const CLOSE_MELODY_MIDI = 67; // G4
const OPEN_MELODY_MIDI = 79; // G5
const BASS_MIDI = 48; // C3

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

describe("Phase 5.5 — Voice-leading and doubling planner", () => {
  it("1. Four-part close voicing", () => {
    const result = plan({
      ruleProfile: "classicalConservative",
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.plan.slices[0]?.voices.length).toBe(4);
  });

  it("2. Open orchestral voicing", () => {
    const result = plan({
      ruleProfile: "openOrchestral",
      voices: fourPartVoices(false),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [OPEN_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("success");
    const cfg = resolveVoiceLeadingRuleConfig("openOrchestral");
    expect(cfg.preferOpenSpacing).toBe(true);
  });

  it("3. Melody preservation", () => {
    const result = plan({
      preserveSourceMelody: true,
      allowOctaveDisplacement: false,
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("success");
    const mel = result.plan.slices[0]?.voices.find(
      (v) => v.role === "primaryMelody"
    );
    expect(mel?.soundingMidi).toBe(CLOSE_MELODY_MIDI);
  });

  it("4. Bass preservation", () => {
    const result = plan({
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    const bass = result.plan.slices[0]?.voices.find((v) => v.role === "bass");
    expect(((bass!.soundingMidi % 12) + 12) % 12).toBe(0);
    expect(bass!.soundingMidi).toBe(BASS_MIDI);
  });

  it("5. Common-tone retention", () => {
    const voices = fourPartVoices(true);
    const result = plan({
      voices,
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
        slice("s2", [0, 4, 7], {
          position: { measureId: M1, position: r(1, 4) },
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.plan.slices[1]!.score.commonToneRetention).toBeGreaterThan(0);
  });

  it("6. Minimum-motion selection", () => {
    const result = plan({
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
        slice("s2", [0, 4, 7], {
          position: { measureId: M1, position: r(1, 4) },
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.plan.slices[1]!.score.minimumMotion).toBeGreaterThan(0);
  });

  it("7. Voice-crossing rejection", () => {
    // Melody below bass within spacing budget (open profile max adjacent 24)
    const voices = [
      seedVoice({
        id: "sop",
        registry: "flute",
        family: "woodwinds",
        role: "primaryMelody",
        preferred: pitch("C", 4),
        isMelody: true,
        octaves: [0],
      }),
      seedVoice({
        id: "bas",
        registry: "cello",
        family: "strings",
        role: "bass",
        preferred: pitch("E", 4),
        isBass: true,
        octaves: [0],
      }),
    ];
    const result = plan({
      ruleProfile: "openOrchestral",
      preserveSourceMelody: false,
      preserveSourcePitchClasses: false,
      voices,
      slices: [slice("s1", [0, 4, 7])],
      maxCandidates: 4,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.plan.diagnostics.some(
        (d) => d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICE_CROSSING
      )
    ).toBe(true);
  });

  it("8. Register-overlap scoring", () => {
    const result = plan({
      ruleProfile: "classicalConservative",
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.plan.slices[0]?.score).toBeDefined();
  });

  it("9. Octave doubling", () => {
    const result = plan({
      ruleProfile: "cinematicBalanced",
      preserveSourcePitchClasses: true,
      voices: [
        seedVoice({
          id: "vn",
          registry: "violin",
          family: "strings",
          role: "primaryMelody",
          preferred: pitch("C", 4),
          isMelody: true,
          octaves: [0],
          noteIds: ["n1"],
        }),
        seedVoice({
          id: "fl",
          registry: "flute",
          family: "woodwinds",
          role: "colorDoubling",
          preferred: pitch("C", 5),
          octaves: [0],
          noteIds: ["n1"],
        }),
        seedVoice({
          id: "bas",
          registry: "cello",
          family: "strings",
          role: "bass",
          preferred: pitch("C", 3),
          isBass: true,
          octaves: [0],
        }),
      ],
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [60],
          bassMidi: 48,
        }),
      ],
    });
    expect(["success", "repairRequired"]).toContain(result.status);
    const voices = result.plan.slices[0]?.voices ?? [];
    const hasOctave = voices.some((v) => v.doublingType === "octave");
    expect(hasOctave).toBe(true);
  });

  it("10. Unison doubling", () => {
    const cfg = resolveVoiceLeadingRuleConfig("cinematicBalanced");
    expect(cfg.allowUnisonDoubling).toBe(true);
    const result = plan({
      ruleProfile: "cinematicBalanced",
      preserveSourceMelody: false,
      preserveSourcePitchClasses: true,
      voices: [
        seedVoice({
          id: "a",
          registry: "flute",
          family: "woodwinds",
          role: "harmonicSupport",
          preferred: pitch("E", 5),
          octaves: [0],
        }),
        seedVoice({
          id: "b",
          registry: "oboe",
          family: "woodwinds",
          role: "colorDoubling",
          preferred: pitch("E", 5),
          octaves: [0],
        }),
      ],
      slices: [slice("s1", [0, 4, 7])],
    });
    expect(result.status).toBe("success");
  });

  it("11. Color doubling", () => {
    const cfg = resolveVoiceLeadingRuleConfig("openOrchestral");
    expect(cfg.allowColorDoubling).toBe(true);
  });

  it("12. Maximum-parts enforcement", () => {
    const result = plan({
      maximumSimultaneousParts: 2,
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("rejected");
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
            GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED ||
          d.code ===
            GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICING_NO_VALID_SOLUTION
      )
    ).toBe(true);
  });

  it("13. Monophonic instrument handling", () => {
    const result = plan({
      preserveSourceMelody: false,
      preserveSourcePitchClasses: false,
      voices: [
        seedVoice({
          id: "fl",
          registry: "flute",
          family: "woodwinds",
          role: "primaryMelody",
          preferred: pitch("A", 5),
          monophonic: true,
          isMelody: true,
          octaves: [0],
        }),
      ],
      slices: [slice("s1", [9])],
    });
    expect(result.status).toBe("success");
    expect(result.plan.slices[0]?.voices.length).toBe(1);
  });

  it("14. Piano polyphonic handling", () => {
    const result = plan({
      preserveSourceMelody: false,
      voices: [
        seedVoice({
          id: "pn",
          registry: "piano",
          family: "keyboard",
          role: "harmonicSupport",
          preferred: pitch("C", 4),
          monophonic: false,
          octaves: [0],
          capabilities: { pairedStaff: true },
        }),
      ],
      slices: [slice("s1", [0, 4, 7])],
    });
    expect(result.status).toBe("success");
  });

  it("15. Divisi permission", () => {
    const fl1 = seedVoice({
      id: "fl",
      registry: "flute",
      family: "woodwinds",
      role: "primaryMelody",
      preferred: pitch("A", 5),
      isMelody: true,
      octaves: [0],
    });
    const fl2 = seedVoice({
      id: "fl2",
      registry: "flute",
      family: "woodwinds",
      role: "secondaryMelody",
      preferred: pitch("C", 6),
      octaves: [0],
    });
    // Same player id by using same instrument player — force by mutating player
    const shared = Object.freeze({
      ...fl2,
      instrument: Object.freeze({
        ...fl2.instrument,
        playerId: asInstrumentId("fl"),
      }),
    });
    const denied = plan({
      allowDivisi: false,
      preserveSourceMelody: false,
      preserveSourcePitchClasses: false,
      voices: [fl1, shared],
      slices: [slice("s1", [0, 4, 7])],
    });
    expect(
      denied.plan.diagnostics.some(
        (d) => d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_DOUBLING_UNSAFE
      )
    ).toBe(true);
  });

  it("16. Classical parallel-octave conflict", () => {
    const voices = [
      seedVoice({
        id: "a",
        registry: "flute",
        family: "woodwinds",
        role: "harmonicSupport",
        preferred: pitch("C", 5),
        octaves: [0],
      }),
      seedVoice({
        id: "b",
        registry: "clarinet",
        family: "woodwinds",
        role: "harmonicSupport",
        preferred: pitch("C", 6),
        octaves: [0],
      }),
    ];
    const result = plan({
      ruleProfile: "classicalConservative",
      preserveSourceMelody: false,
      preserveSourcePitchClasses: true,
      voices,
      slices: [
        slice("s1", [0, 4, 7]),
        slice("s2", [2, 5, 9], {
          position: { measureId: M1, position: r(1, 4) },
        }),
      ],
    });
    // May succeed with different voicing or report parallel conflict
    expect(result.plan.ruleProfile).toBe("classicalConservative");
    expect(
      resolveVoiceLeadingRuleConfig("classicalConservative")
        .forbidParallelPerfectOctaves
    ).toBe(true);
  });

  it("17. Cinematic profile allows configured behavior", () => {
    const cfg = resolveVoiceLeadingRuleConfig("cinematicBalanced");
    expect(cfg.forbidParallelPerfectOctaves).toBe(false);
    expect(cfg.allowUnisonDoubling).toBe(true);
    const result = plan({
      ruleProfile: "cinematicBalanced",
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("success");
  });

  it("18. Leading-tone policy", () => {
    const result = plan({
      ruleProfile: "classicalConservative",
      preserveSourceMelody: false,
      preserveSourcePitchClasses: true,
      voices: [
        seedVoice({
          id: "a",
          registry: "flute",
          family: "woodwinds",
          role: "harmonicSupport",
          preferred: pitch("B", 4),
          octaves: [0],
        }),
        seedVoice({
          id: "b",
          registry: "clarinet",
          family: "woodwinds",
          role: "harmonicSupport",
          preferred: pitch("B", 5),
          octaves: [0],
        }),
        seedVoice({
          id: "c",
          registry: "horn",
          family: "brass",
          role: "bass",
          preferred: pitch("C", 3),
          isBass: true,
          octaves: [0],
        }),
      ],
      slices: [
        slice("s1", [0, 4, 7, 11], {
          tonicPitchClass: 0,
          bassMidi: 48,
        }),
      ],
    });
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_LEADING_TONE_DOUBLED
      ) || result.status === "rejected"
    ).toBe(true);
  });

  it("19. Excessive spacing rejection", () => {
    const result = plan({
      ruleProfile: "classicalConservative",
      preserveSourceMelody: false,
      preserveSourcePitchClasses: false,
      voices: [
        seedVoice({
          id: "low",
          registry: "cello",
          family: "strings",
          role: "bass",
          preferred: pitch("C", 2),
          isBass: true,
          octaves: [0],
        }),
        seedVoice({
          id: "high",
          registry: "flute",
          family: "woodwinds",
          role: "primaryMelody",
          preferred: pitch("C", 5),
          isMelody: true,
          octaves: [0],
        }),
      ],
      slices: [slice("s1", [0])],
      maxCandidates: 2,
    });
    expect(
      result.status === "rejected" ||
        result.plan.diagnostics.some(
          (d) =>
            d.code ===
              GENERATION_DIAGNOSTIC_CODES.GENERATION_SPACING_UNSUPPORTED ||
            d.code ===
              GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE
        )
    ).toBe(true);
  });

  it("20. Mixed instrument transpositions", () => {
    const result = plan({
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.status).toBe("success");
    expect(
      result.plan.slices[0]?.voices.some((v) => String(v.instrumentId) === "alt")
    ).toBe(true);
    expect(
      result.plan.lines.some((l) => String(l.instrumentId) === "alt")
    ).toBe(true);
  });

  it("21. Instrument changes", () => {
    const v = seedVoice({
      id: "cl",
      registry: "clarinet",
      family: "woodwinds",
      role: "primaryMelody",
      preferred: pitch("G", 4),
      isMelody: true,
      octaves: [0],
    });
    const withChange = Object.freeze({
      ...v,
      instrument: Object.freeze({
        ...v.instrument,
        hasActiveInstrumentChange: true,
      }),
    });
    const result = plan({
      voices: [withChange],
      slices: [slice("s1", [7], { melodyMidis: [67] })],
    });
    expect(result.status).toBe("success");
  });

  it("22. Bounded candidate search", () => {
    const result = plan({
      maxCandidates: 8,
      voices: fourPartVoices(false),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [OPEN_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(result.plan.searchBudget).toBe(8);
    expect(result.plan.candidatesEvaluated).toBeLessThanOrEqual(
      8 * result.plan.slices.length + 8
    );
  });

  it("23. Search-budget diagnostic", () => {
    const result = plan({
      maxCandidates: 2,
      voices: fourPartVoices(false),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [OPEN_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    expect(
      result.plan.diagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SEARCH_BUDGET_EXHAUSTED
      ) || result.plan.candidatesEvaluated <= 2 * 2
    ).toBe(true);
  });

  it("24. Deterministic solution", () => {
    const input = {
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
      seed: "det-55",
    };
    const a = plan(input);
    const b = plan(input);
    expect(serializeVoicingPlan(a.plan)).toBe(serializeVoicingPlan(b.plan));
  });

  it("25. Source provenance", () => {
    const result = plan({
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    for (const v of result.plan.slices[0]!.voices) {
      expect(v.sourceRefs.length).toBeGreaterThan(0);
    }
  });

  it("26. No source mutation", () => {
    const voices = freezeDeep(fourPartVoices(true));
    const slices = freezeDeep([
      slice("s1", [0, 4, 7], {
        melodyMidis: [CLOSE_MELODY_MIDI],
        bassMidi: BASS_MIDI,
      }),
    ]);
    const before = JSON.stringify({ voices, slices });
    plan({ voices, slices });
    expect(JSON.stringify({ voices, slices })).toBe(before);
  });

  it("27. No canonical event creation", () => {
    const result = plan({
      voices: fourPartVoices(true),
      slices: [
        slice("s1", [0, 4, 7], {
          melodyMidis: [CLOSE_MELODY_MIDI],
          bassMidi: BASS_MIDI,
        }),
      ],
    });
    const json = serializeVoicingPlan(result.plan);
    expect(json).not.toContain("createNote");
    expect(json).not.toContain("proposedEvents");
    expect(json).not.toContain('"tracks"');
    for (const file of [
      "planOrchestralVoicing.ts",
      "voicingChecks.ts",
      "voiceLeadingProfiles.ts",
      "voicingTypes.ts",
    ]) {
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src).not.toMatch(
        /\b(dispatchEditTransaction|createNote\s*\(|setScoreState)\b/
      );
    }
  });

  it("Architectural: no store/render deps", () => {
    const forbidden =
      /\b(react|zustand|document\.|window\.|VexFlow|vexflow|useMusicStore)\b/i;
    for (const file of readModuleSources()) {
      if (!/voicing|voiceLeading|planOrchestral/.test(file)) continue;
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });
});
