/**
 * Phase 5.5 — Deterministic voicing validation checks.
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  type GenerationDiagnostic,
} from "./diagnostics";
import { midiInRange } from "./instrumentRangeCatalog";
import type {
  ProposedVoicePitch,
  VoiceLeadingRuleConfig,
  VoicingVoiceSeed,
} from "./voicingTypes";

export type VoicingIssue = {
  code: GenerationDiagnostic["code"];
  message: string;
  entityIds: readonly string[];
  hard: boolean;
};

function issue(
  code: GenerationDiagnostic["code"],
  message: string,
  entityIds: readonly string[],
  hard: boolean
): VoicingIssue {
  return Object.freeze({
    code,
    message,
    entityIds: Object.freeze([...entityIds].map(String).sort()),
    hard,
  });
}

function intervalClass(a: number, b: number): number {
  return Math.abs(a - b) % 12;
}

function isPerfectOctaveOrUnison(a: number, b: number): boolean {
  const d = Math.abs(a - b);
  return d === 0 || d % 12 === 0;
}

function isPerfectFifth(a: number, b: number): boolean {
  return intervalClass(a, b) === 7;
}

/**
 * Validate a single-slice voice assignment (sorted low→high by midi).
 */
export function evaluateSliceVoicing(args: {
  voices: readonly ProposedVoicePitch[];
  seeds: readonly VoicingVoiceSeed[];
  rules: VoiceLeadingRuleConfig;
  previous?: readonly ProposedVoicePitch[];
  authorizedPitchClasses: readonly number[];
  preserveSourcePitchClasses: boolean;
  preserveSourceMelody: boolean;
  melodyMidis?: readonly number[];
  bassMidi?: number;
  tonicPitchClass?: number;
  maximumSimultaneousParts?: number;
}): { ok: boolean; issues: readonly VoicingIssue[]; scoreParts: {
  commonToneRetention: number;
  minimumMotion: number;
  spacingQuality: number;
  crossingPenalty: number;
  doublingSafety: number;
  completeness: number;
  parallelPenalty: number;
  leadingTonePenalty: number;
} } {
  const issues: VoicingIssue[] = [];
  const voices = [...args.voices].sort(
    (a, b) => a.soundingMidi - b.soundingMidi || String(a.localId).localeCompare(String(b.localId))
  );
  const rules = args.rules;

  // Melody preservation
  if (args.preserveSourceMelody && args.melodyMidis?.length) {
    const melodyVoices = args.voices.filter(
      (v) =>
        v.role === "primaryMelody" ||
        v.role === "secondaryMelody" ||
        v.role === "countermelody"
    );
    const expected = args.melodyMidis[0];
    if (
      expected !== undefined &&
      melodyVoices[0] &&
      melodyVoices[0].soundingMidi !== expected &&
      melodyVoices[0].octaveDisplacement === 0
    ) {
      // If displacement not applied but pitch differs — fail
      if (
        ((melodyVoices[0].soundingMidi % 12) + 12) % 12 !==
        ((expected % 12) + 12) % 12
      ) {
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_MELODY_NOT_PRESERVED,
            "Melody pitch class not preserved",
            [String(melodyVoices[0].localId)],
            true
          )
        );
      }
    }
    for (const mv of melodyVoices) {
      const seed = args.seeds.find(
        (s) => String(s.assignment.id) === String(mv.assignmentId)
      );
      if (seed?.isMelody && args.melodyMidis) {
        const target = args.melodyMidis[0]!;
        const pcOk =
          ((mv.soundingMidi % 12) + 12) % 12 === ((target % 12) + 12) % 12;
        if (!pcOk) {
          issues.push(
            issue(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_MELODY_NOT_PRESERVED,
              "Source melody not preserved",
              [String(mv.localId)],
              true
            )
          );
        }
      }
    }
  }

  // Bass preservation
  if (args.bassMidi !== undefined) {
    const bass = args.voices.find((v) => v.role === "bass");
    if (bass) {
      const pcOk =
        ((bass.soundingMidi % 12) + 12) % 12 ===
        ((args.bassMidi % 12) + 12) % 12;
      if (!pcOk) {
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_MELODY_NOT_PRESERVED,
            "Bass pitch class not preserved",
            [String(bass.localId)],
            true
          )
        );
      }
    }
  }

  // Pitch-class authorization
  if (args.preserveSourcePitchClasses && args.authorizedPitchClasses.length) {
    const allowed = new Set(args.authorizedPitchClasses);
    for (const v of voices) {
      const pc = ((v.soundingMidi % 12) + 12) % 12;
      if (!allowed.has(pc)) {
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_CHORD_INCOMPLETE,
            `Pitch class ${pc} not in authorized harmonic set`,
            [String(v.localId)],
            true
          )
        );
      }
    }
  }

  // Max parts
  if (
    args.maximumSimultaneousParts !== undefined &&
    voices.length > args.maximumSimultaneousParts
  ) {
    issues.push(
      issue(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED,
        "Voicing exceeds maximumSimultaneousParts",
        voices.map((v) => String(v.instrumentId)),
        true
      )
    );
  }

  // Voice crossing (by role order bass < inner < melody).
  // Color/punctuation reinforcement may sit above/below independently (octave doubles).
  const roleRank = (role: string): number | null => {
    if (role === "bass") return 0;
    if (role === "primaryMelody" || role === "secondaryMelody") return 3;
    if (role === "countermelody") return 2;
    if (role === "colorDoubling" || role === "punctuation") return null;
    return 1;
  };
  for (let i = 0; i < voices.length; i += 1) {
    for (let j = i + 1; j < voices.length; j += 1) {
      const a = voices[i]!;
      const b = voices[j]!;
      const ra = roleRank(a.role);
      const rb = roleRank(b.role);
      if (
        ra !== null &&
        rb !== null &&
        ra > rb &&
        a.soundingMidi < b.soundingMidi
      ) {
        // a should be higher role but is lower pitch — crossing relative to role
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICE_CROSSING,
            "Voice crossing between roles",
            [String(a.localId), String(b.localId)],
            true
          )
        );
      }
      // Unison collision between distinct instruments same midi
      if (
        a.soundingMidi === b.soundingMidi &&
        String(a.instrumentId) !== String(b.instrumentId)
      ) {
        if (!rules.allowUnisonDoubling) {
          issues.push(
            issue(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_DOUBLING_UNSAFE,
              "Unison doubling not allowed by rule profile",
              [String(a.localId), String(b.localId)],
              true
            )
          );
        }
      }
      // Register overlap / collision (same midi different roles)
      if (
        a.soundingMidi === b.soundingMidi &&
        a.role !== b.role
      ) {
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_REGISTER_COLLISION,
            "Register collision at identical sounding pitch",
            [String(a.localId), String(b.localId)],
            !rules.allowUnisonDoubling
          )
        );
      }
    }
  }

  // Adjacent spacing
  let spacingQuality = 0;
  for (let i = 1; i < voices.length; i += 1) {
    const span = voices[i]!.soundingMidi - voices[i - 1]!.soundingMidi;
    if (span > rules.maxAdjacentSpacingSemitones) {
      issues.push(
        issue(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SPACING_UNSUPPORTED,
          `Adjacent spacing ${span} exceeds max ${rules.maxAdjacentSpacingSemitones}`,
          [String(voices[i - 1]!.localId), String(voices[i]!.localId)],
          true
        )
      );
    } else {
      if (rules.preferOpenSpacing) {
        spacingQuality += span >= 5 && span <= 12 ? 5 : 1;
      } else {
        spacingQuality += span >= 3 && span <= 8 ? 5 : 1;
      }
    }
  }

  // Range / playability
  for (const v of voices) {
    const seed = args.seeds.find(
      (s) => String(s.assignment.id) === String(v.assignmentId)
    );
    if (seed && !midiInRange(v.soundingMidi, seed.ranges.absoluteRange)) {
      issues.push(
        issue(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE,
          "Voiced pitch outside absolute instrument range",
          [String(v.localId)],
          true
        )
      );
    }
    if (seed?.monophonic) {
      const sameInst = voices.filter(
        (x) => String(x.instrumentId) === String(v.instrumentId)
      );
      if (sameInst.length > 1) {
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_POLYPHONY_UNSUPPORTED,
            "Monophonic instrument assigned multiple simultaneous pitches",
            [String(v.instrumentId)],
            true
          )
        );
      }
    }
  }

  // Chord completeness (at least 3 distinct pcs when ≥3 voices)
  const pcs = new Set(voices.map((v) => ((v.soundingMidi % 12) + 12) % 12));
  let completeness = pcs.size * 5;
  if (voices.length >= 3 && pcs.size < 3) {
    issues.push(
      issue(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_CHORD_INCOMPLETE,
        "Chord incomplete: fewer than 3 pitch classes with 3+ voices",
        voices.map((v) => String(v.localId)),
        false
      )
    );
    completeness -= 10;
  }

  // Leading-tone doubling
  let leadingTonePenalty = 0;
  if (
    rules.forbidLeadingToneDoubling &&
    args.tonicPitchClass !== undefined
  ) {
    const lt = (args.tonicPitchClass + 11) % 12;
    const ltVoices = voices.filter(
      (v) => ((v.soundingMidi % 12) + 12) % 12 === lt
    );
    if (ltVoices.length > 1) {
      issues.push(
        issue(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_LEADING_TONE_DOUBLED,
          "Leading tone doubled contrary to rule profile",
          ltVoices.map((v) => String(v.localId)),
          true
        )
      );
      leadingTonePenalty = -20;
    }
  }

  // Parallel perfect intervals vs previous slice
  let parallelPenalty = 0;
  if (args.previous && args.previous.length >= 2 && voices.length >= 2) {
    const prev = [...args.previous].sort(
      (a, b) =>
        a.soundingMidi - b.soundingMidi ||
        String(a.localId).localeCompare(String(b.localId))
    );
    for (let i = 0; i < Math.min(prev.length, voices.length); i += 1) {
      for (let j = i + 1; j < Math.min(prev.length, voices.length); j += 1) {
        const pA = prev[i]!;
        const pB = prev[j]!;
        const cA = voices[i]!;
        const cB = voices[j]!;
        if (
          rules.forbidParallelPerfectOctaves &&
          isPerfectOctaveOrUnison(pA.soundingMidi, pB.soundingMidi) &&
          isPerfectOctaveOrUnison(cA.soundingMidi, cB.soundingMidi) &&
          pA.soundingMidi !== cA.soundingMidi
        ) {
          issues.push(
            issue(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PARALLEL_INTERVAL_CONFLICT,
              "Parallel perfect octave/unison",
              [String(cA.localId), String(cB.localId)],
              true
            )
          );
          parallelPenalty -= 25;
        }
        if (
          rules.forbidParallelPerfectFifths &&
          isPerfectFifth(pA.soundingMidi, pB.soundingMidi) &&
          isPerfectFifth(cA.soundingMidi, cB.soundingMidi) &&
          pA.soundingMidi !== cA.soundingMidi
        ) {
          issues.push(
            issue(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PARALLEL_INTERVAL_CONFLICT,
              "Parallel perfect fifth",
              [String(cA.localId), String(cB.localId)],
              true
            )
          );
          parallelPenalty -= 25;
        }
      }
    }
  }

  // Common-tone / motion scoring
  let commonToneRetention = 0;
  let minimumMotion = 0;
  if (args.previous) {
    for (const v of voices) {
      const prev = args.previous.find(
        (p) => String(p.assignmentId) === String(v.assignmentId)
      );
      if (!prev) continue;
      const delta = Math.abs(v.soundingMidi - prev.soundingMidi);
      if (delta === 0) commonToneRetention += 10;
      minimumMotion += Math.max(0, 12 - delta);
    }
  } else {
    commonToneRetention = 5;
    minimumMotion = 5;
  }

  // Doubling safety score
  let doublingSafety = 5;
  const byPc = new Map<number, ProposedVoicePitch[]>();
  for (const v of voices) {
    const pc = ((v.soundingMidi % 12) + 12) % 12;
    const list = byPc.get(pc) ?? [];
    list.push(v);
    byPc.set(pc, list);
  }
  for (const [, group] of byPc) {
    if (group.length > 1) {
      const octave =
        Math.abs(group[0]!.soundingMidi - group[1]!.soundingMidi) % 12 === 0 &&
        group[0]!.soundingMidi !== group[1]!.soundingMidi;
      if (octave && !rules.allowOctaveDoubling) {
        issues.push(
          issue(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_DOUBLING_UNSAFE,
            "Octave doubling not allowed by rule profile",
            group.map((g) => String(g.localId)),
            true
          )
        );
        doublingSafety -= 10;
      } else if (octave) {
        doublingSafety += 3;
      }
    }
  }

  let crossingPenalty = 0;
  for (const iss of issues) {
    if (iss.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICE_CROSSING) {
      crossingPenalty -= 30;
    }
  }

  const hard = issues.some((i) => i.hard);
  return {
    ok: !hard,
    issues: Object.freeze(issues),
    scoreParts: {
      commonToneRetention,
      minimumMotion,
      spacingQuality,
      crossingPenalty,
      doublingSafety,
      completeness,
      parallelPenalty,
      leadingTonePenalty,
    },
  };
}
