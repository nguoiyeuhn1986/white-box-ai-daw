/**
 * Phase 5.5 — Deterministic orchestral voicing / doubling planner.
 *
 * Bounded candidate search — no random fallback, no unbounded combinatorics,
 * timeout-independent. Does not schedule texture or create canonical notes.
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import {
  canonicalPitchToMidi,
  displaceCanonicalPitchOctave,
} from "./registerPitchMath";
import { resolveVoiceLeadingRuleConfig } from "./voiceLeadingProfiles";
import { evaluateSliceVoicing } from "./voicingChecks";
import type {
  GeneratedDoublingType,
  GeneratedLinePlan,
  PlanOrchestralVoicingResult,
  ProposedVoicePitch,
  SerializableVoicingPlannerInput,
  VoicingCandidateScore,
  VoicingPlan,
  VoicingSlicePlan,
  VoicingVoiceSeed,
} from "./voicingTypes";
import type { CanonicalPitch } from "./types";

type DisplacementVector = readonly number[];

function cartesianBounded(
  optionsPerVoice: readonly (readonly number[])[],
  maxCandidates: number
): DisplacementVector[] {
  const results: DisplacementVector[] = [];
  const n = optionsPerVoice.length;
  if (n === 0) return [Object.freeze([])];

  function rec(i: number, acc: number[]): void {
    if (results.length >= maxCandidates) return;
    if (i === n) {
      results.push(Object.freeze([...acc]));
      return;
    }
    for (const opt of optionsPerVoice[i]!) {
      if (results.length >= maxCandidates) return;
      acc.push(opt);
      rec(i + 1, acc);
      acc.pop();
    }
  }
  rec(0, []);
  return results;
}

function pitchAtOctave(
  base: CanonicalPitch,
  octaveDisplacement: number
): { pitch: CanonicalPitch; midi: number } {
  const pitch = displaceCanonicalPitchOctave(base, octaveDisplacement);
  return { pitch, midi: canonicalPitchToMidi(pitch) };
}

function chordFunctionFor(
  midi: number,
  pitchClasses: readonly number[]
): "root" | "third" | "fifth" | "other" {
  if (pitchClasses.length === 0) return "other";
  const pc = ((midi % 12) + 12) % 12;
  const root = pitchClasses[0]!;
  if (pc === root) return "root";
  if (pc === (root + 4) % 12 || pc === (root + 3) % 12) return "third";
  if (pc === (root + 7) % 12) return "fifth";
  return "other";
}

function doublingTypeFor(
  voices: readonly ProposedVoicePitch[],
  voice: ProposedVoicePitch
): GeneratedDoublingType | undefined {
  const mates = voices.filter(
    (v) =>
      String(v.localId) !== String(voice.localId) &&
      ((v.soundingMidi % 12) + 12) % 12 ===
        ((voice.soundingMidi % 12) + 12) % 12
  );
  if (mates.length === 0) return undefined;
  const mate = mates[0]!;
  const delta = Math.abs(mate.soundingMidi - voice.soundingMidi);
  if (delta === 0) return "unison";
  if (delta % 12 === 0) return "octave";
  if (voice.role === "colorDoubling") return "color";
  if (voice.role === "harmonicSupport") return "harmonic";
  return "sectionReinforcement";
}

function totalScore(parts: VoicingCandidateScore): number {
  return (
    parts.commonToneRetention +
    parts.minimumMotion +
    parts.spacingQuality +
    parts.crossingPenalty +
    parts.doublingSafety +
    parts.completeness +
    parts.parallelPenalty +
    parts.leadingTonePenalty
  );
}

function buildVoicePitch(
  seed: VoicingVoiceSeed,
  octaveDisplacement: number,
  sliceId: string,
  seq: number,
  pitchClasses: readonly number[]
): ProposedVoicePitch {
  const { pitch, midi } = pitchAtOctave(
    seed.preferredPitch,
    octaveDisplacement
  );
  return Object.freeze({
    localId: asGenerationLocalId(
      `voice-${sliceId}-${seq}-${String(seed.assignment.id)}-oct${octaveDisplacement}`
    ),
    assignmentId: seed.assignment.id,
    instrumentId: seed.assignment.instrumentId,
    role: seed.assignment.role,
    pitch,
    soundingMidi: midi,
    octaveDisplacement,
    chordFunction: chordFunctionFor(midi, pitchClasses),
    sourceRefs: Object.freeze([...seed.assignment.sourceRefs]),
  });
}

function annotateDoubling(
  voices: readonly ProposedVoicePitch[]
): ProposedVoicePitch[] {
  return voices.map((v) =>
    Object.freeze({
      ...v,
      doublingType: doublingTypeFor(voices, v),
    })
  );
}

function freezePlan(plan: VoicingPlan): VoicingPlan {
  return Object.freeze({
    ...plan,
    slices: Object.freeze(
      [...plan.slices].sort((a, b) => a.id.localeCompare(b.id))
    ),
    lines: Object.freeze(
      [...plan.lines].sort((a, b) => a.id.localeCompare(b.id))
    ),
    diagnostics: sortGenerationDiagnostics(plan.diagnostics),
  });
}

/**
 * Plan orchestral voicing for analyzed slices + assigned voices.
 */
export function planOrchestralVoicing(
  input: SerializableVoicingPlannerInput
): PlanOrchestralVoicingResult {
  const diagnostics = [];
  const rules = resolveVoiceLeadingRuleConfig(input.ruleProfile);
  let candidatesEvaluated = 0;

  if (!input.seed) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_DETERMINISM_FAILURE,
        "error",
        "Voicing planner requires a non-empty seed",
        []
      )
    );
    return {
      status: "rejected",
      plan: freezePlan({
        slices: [],
        lines: [],
        diagnostics,
        ruleProfile: input.ruleProfile,
        searchBudget: input.maxCandidates,
        candidatesEvaluated: 0,
      }),
    };
  }

  if (input.maxCandidates < 1) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SEARCH_BUDGET_EXHAUSTED,
        "error",
        "maxCandidates must be >= 1",
        [String(input.maxCandidates)]
      )
    );
    return {
      status: "rejected",
      plan: freezePlan({
        slices: [],
        lines: [],
        diagnostics,
        ruleProfile: input.ruleProfile,
        searchBudget: input.maxCandidates,
        candidatesEvaluated: 0,
      }),
    };
  }

  const voicesSorted = [...input.voices].sort((a, b) =>
    String(a.assignment.id).localeCompare(String(b.assignment.id))
  );
  const slicesSorted = [...input.slices].sort((a, b) =>
    a.id.localeCompare(b.id)
  );

  const slicePlans: VoicingSlicePlan[] = [];
  let previousVoices: ProposedVoicePitch[] | undefined;
  let anyHardFailure = false;
  let budgetExhausted = false;

  // Enforce max parts early
  if (
    input.maximumSimultaneousParts !== undefined &&
    voicesSorted.length > input.maximumSimultaneousParts
  ) {
    anyHardFailure = true;
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED,
        "error",
        "Voice count exceeds maximumSimultaneousParts",
        [String(voicesSorted.length), String(input.maximumSimultaneousParts)]
      )
    );
  }

  // Divisi: if not allowed, reject multiple assignments sharing same player
  if (!input.allowDivisi) {
    const byPlayer = new Map<string, VoicingVoiceSeed[]>();
    for (const v of voicesSorted) {
      const key = String(v.instrument.playerId);
      const list = byPlayer.get(key) ?? [];
      list.push(v);
      byPlayer.set(key, list);
    }
    for (const [player, list] of [...byPlayer.entries()].sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      if (list.length > 1) {
        anyHardFailure = true;
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_DOUBLING_UNSAFE,
            "error",
            "Divisi not permitted: multiple voices for same player",
            [player, ...list.map((l) => String(l.assignment.id))]
          )
        );
      }
    }
  }

  for (const slice of slicesSorted) {
    const optionsPerVoice = voicesSorted.map((seed) => {
      if (seed.isMelody && input.preserveSourceMelody) {
        return Object.freeze(
          input.allowOctaveDisplacement
            ? seed.allowedOctaveDisplacements.filter((d) => d === 0).length
              ? [0]
              : [0]
            : [0]
        );
      }
      if (seed.isBass) {
        return Object.freeze(
          seed.allowedOctaveDisplacements.includes(0)
            ? [0]
            : [seed.allowedOctaveDisplacements[0] ?? 0]
        );
      }
      const opts = [...seed.allowedOctaveDisplacements].sort(
        (a, b) => Math.abs(a) - Math.abs(b) || a - b
      );
      return Object.freeze(opts.length ? opts : [0]);
    });

    const vectors = cartesianBounded(optionsPerVoice, input.maxCandidates);
    if (
      vectors.length >= input.maxCandidates &&
      optionsPerVoice.some((o) => o.length > 1)
    ) {
      // May have truncated search space
      const fullEstimate = optionsPerVoice.reduce((a, o) => a * o.length, 1);
      if (fullEstimate > input.maxCandidates) {
        budgetExhausted = true;
      }
    }

    type Cand = {
      voices: ProposedVoicePitch[];
      score: VoicingCandidateScore;
      ok: boolean;
      vector: DisplacementVector;
    };
    const candidates: Cand[] = [];

    for (const vector of vectors) {
      candidatesEvaluated += 1;
      if (candidatesEvaluated > input.maxCandidates * Math.max(1, slicesSorted.length)) {
        budgetExhausted = true;
        break;
      }

      let seq = 0;
      const raw: ProposedVoicePitch[] = [];
      for (let i = 0; i < voicesSorted.length; i += 1) {
        const seed = voicesSorted[i]!;
        let oct = vector[i] ?? 0;

        // Melody locked to source midi when preserving
        if (seed.isMelody && input.preserveSourceMelody && slice.melodyMidis?.[0] !== undefined) {
          const target = slice.melodyMidis[0];
          const baseMidi = canonicalPitchToMidi(seed.preferredPitch);
          oct = Math.round((target - baseMidi) / 12);
          if (!input.allowOctaveDisplacement && oct !== 0) {
            oct = 0;
          }
        }
        if (seed.isBass && slice.bassMidi !== undefined) {
          const baseMidi = canonicalPitchToMidi(seed.preferredPitch);
          const target = slice.bassMidi;
          oct = Math.round((target - baseMidi) / 12);
          if (!input.allowOctaveDisplacement && oct !== 0) oct = 0;
        }

        raw.push(
          buildVoicePitch(seed, oct, slice.id, seq++, slice.pitchClasses)
        );
      }

      const voices = annotateDoubling(raw);
      const evalResult = evaluateSliceVoicing({
        voices,
        seeds: voicesSorted,
        rules,
        previous: previousVoices,
        authorizedPitchClasses: slice.pitchClasses,
        preserveSourcePitchClasses: input.preserveSourcePitchClasses,
        preserveSourceMelody: input.preserveSourceMelody,
        melodyMidis: slice.melodyMidis,
        bassMidi: slice.bassMidi,
        tonicPitchClass: slice.tonicPitchClass,
        maximumSimultaneousParts: input.maximumSimultaneousParts,
      });

      const score: VoicingCandidateScore = Object.freeze({
        ...evalResult.scoreParts,
        total: totalScore({
          ...evalResult.scoreParts,
          total: 0,
        }),
      });

      candidates.push({
        voices,
        score,
        ok: evalResult.ok,
        vector,
      });

      if (!evalResult.ok) {
        for (const iss of evalResult.issues.filter((i) => i.hard)) {
          // Defer diagnostics until no ok candidate — avoid noise
          void iss;
        }
      }
    }

    candidates.sort((a, b) => {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      if (a.score.total !== b.score.total) return b.score.total - a.score.total;
      return a.vector.join(",").localeCompare(b.vector.join(","));
    });

    const best = candidates.find((c) => c.ok);

    if (!best) {
      anyHardFailure = true;
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICING_NO_VALID_SOLUTION,
          "error",
          `No valid voicing for slice ${slice.id}`,
          [slice.id]
        )
      );
      // Attach issues from best-scoring invalid candidate
      const fallback = candidates[0];
      if (fallback) {
        const evalResult = evaluateSliceVoicing({
          voices: fallback.voices,
          seeds: voicesSorted,
          rules,
          previous: previousVoices,
          authorizedPitchClasses: slice.pitchClasses,
          preserveSourcePitchClasses: input.preserveSourcePitchClasses,
          preserveSourceMelody: input.preserveSourceMelody,
          melodyMidis: slice.melodyMidis,
          bassMidi: slice.bassMidi,
          tonicPitchClass: slice.tonicPitchClass,
          maximumSimultaneousParts: input.maximumSimultaneousParts,
        });
        for (const iss of evalResult.issues) {
          diagnostics.push(
            generationDiagnostic(
              iss.code,
              iss.hard ? "error" : "warning",
              iss.message,
              iss.entityIds
            )
          );
        }
        slicePlans.push(
          Object.freeze({
            id: slice.id,
            position: slice.position,
            duration: slice.duration,
            sourceRefs: Object.freeze([...slice.sourceRefs]),
            voices: Object.freeze(fallback.voices),
            score: fallback.score,
          })
        );
        previousVoices = fallback.voices;
      }
      continue;
    }

    slicePlans.push(
      Object.freeze({
        id: slice.id,
        position: slice.position,
        duration: slice.duration,
        sourceRefs: Object.freeze([...slice.sourceRefs]),
        voices: Object.freeze(best.voices),
        score: best.score,
      })
    );
    previousVoices = best.voices;
  }

  if (budgetExhausted) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SEARCH_BUDGET_EXHAUSTED,
        "warning",
        "Voicing search budget exhausted; result is best among evaluated candidates",
        [String(input.maxCandidates), String(candidatesEvaluated)]
      )
    );
  }

  // Build lines across slices
  const lines: GeneratedLinePlan[] = voicesSorted.map((seed) => {
    const pitches = slicePlans.flatMap((s) =>
      s.voices.filter(
        (v) => String(v.assignmentId) === String(seed.assignment.id)
      )
    );
    return Object.freeze({
      id: `line-${String(seed.assignment.id)}`,
      assignmentId: seed.assignment.id,
      instrumentId: seed.assignment.instrumentId,
      role: seed.assignment.role,
      pitches: Object.freeze(pitches),
      sourceRefs: Object.freeze([...seed.assignment.sourceRefs]),
    });
  });

  // Provenance check
  for (const line of lines) {
    if (line.sourceRefs.length === 0 && line.pitches.length > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_PROVENANCE_MISSING,
          "warning",
          "Generated line missing source provenance",
          [line.id]
        )
      );
    }
  }

  const plan = freezePlan({
    slices: slicePlans,
    lines,
    diagnostics,
    ruleProfile: input.ruleProfile,
    searchBudget: input.maxCandidates,
    candidatesEvaluated,
  });

  if (anyHardFailure) {
    return { status: "rejected", plan };
  }
  if (budgetExhausted) {
    return { status: "repairRequired", plan };
  }
  return { status: "success", plan };
}

export function serializeVoicingPlan(plan: VoicingPlan): string {
  return JSON.stringify(plan);
}
