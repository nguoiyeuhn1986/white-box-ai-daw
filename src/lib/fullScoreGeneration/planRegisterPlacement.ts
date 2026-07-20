/**
 * Phase 5.4 — Deterministic register / playability placement planner.
 *
 * - Canonical pitches remain concert/sounding.
 * - Written pitch derived via Phase 4 transposition.
 * - Octave displacement is explicit; source pitch is never mutated.
 * - No silent clamping; unsafe material yields blockers + optional repair proposals.
 * - No voice-leading, no canonical note creation.
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import { midiInRange } from "./instrumentRangeCatalog";
import { evaluatePlayability } from "./playabilityChecks";
import {
  canonicalPitchToMidi,
  displaceCanonicalPitchOctave,
  writtenCanonicalFromSounding,
} from "./registerPitchMath";
import type {
  PlanRegisterPlacementResult,
  ProposedPitchMapping,
  RegisterCandidate,
  RegisterCandidateScore,
  RegisterPlacementPlan,
  RegisterRepairProposal,
  SerializableRegisterPlannerInput,
} from "./registerTypes";
import type { StaffId } from "@/types/orchestralScore";

function buildMappings(
  input: SerializableRegisterPlannerInput,
  octaveDisplacement: number
): ProposedPitchMapping[] {
  const notes = [...input.sourceNotes].sort((a, b) =>
    String(a.noteId).localeCompare(String(b.noteId))
  );
  return notes.map((n) => {
    const sourcePitch = Object.freeze({ ...n.pitch, domain: "concert" as const });
    const sourceMidi = n.registerMidi || canonicalPitchToMidi(sourcePitch);
    const soundingPitch = displaceCanonicalPitchOctave(
      sourcePitch,
      octaveDisplacement
    );
    const soundingMidi = canonicalPitchToMidi(soundingPitch);
    const written = writtenCanonicalFromSounding(
      soundingPitch,
      input.ranges.transposition
    );
    return Object.freeze({
      sourceNoteId: n.noteId,
      sourcePitch,
      sourceMidi,
      soundingPitch,
      soundingMidi,
      writtenPitch: written.pitch,
      writtenMidi: written.midi,
      octaveDisplacement,
    });
  });
}

function rangeOf(midis: readonly number[]): { lowMidi: number; highMidi: number } {
  if (midis.length === 0) return { lowMidi: 60, highMidi: 60 };
  return {
    lowMidi: Math.min(...midis),
    highMidi: Math.max(...midis),
  };
}

function scoreCandidate(args: {
  mappings: readonly ProposedPitchMapping[];
  input: SerializableRegisterPlannerInput;
  playable: boolean;
  staffId?: StaffId;
}): RegisterCandidateScore {
  const { mappings, input, playable } = args;
  const preferred = input.ranges.preferredRange;

  let preferredFit = 0;
  for (const m of mappings) {
    if (midiInRange(m.soundingMidi, preferred)) preferredFit += 10;
    else preferredFit -= 5;
  }

  let contour = 0;
  if (mappings.length >= 2) {
    const ordered = [...mappings].sort((a, b) =>
      String(a.sourceNoteId).localeCompare(String(b.sourceNoteId))
    );
    for (let i = 1; i < ordered.length; i += 1) {
      const src =
        ordered[i]!.sourceMidi - ordered[i - 1]!.sourceMidi;
      const snd =
        ordered[i]!.soundingMidi - ordered[i - 1]!.soundingMidi;
      if (Math.sign(src) === Math.sign(snd)) contour += 5;
      else contour -= 10;
      if (Math.abs(Math.abs(src) - Math.abs(snd)) <= 2) contour += 2;
    }
  } else {
    contour = 5;
  }

  const octavePenalty =
    -Math.abs(mappings[0]?.octaveDisplacement ?? 0) * 8;

  let affinity = 0;
  const mid =
    (preferred.lowMidi + preferred.highMidi) / 2;
  for (const m of mappings) {
    affinity += Math.max(0, 20 - Math.abs(m.soundingMidi - mid));
  }

  let collision = 0;
  for (const m of mappings) {
    for (const occ of input.occupiedRegisters ?? []) {
      if (String(occ.instrumentId) === String(input.instrument.instrumentId)) {
        continue;
      }
      const delta = Math.abs(occ.soundingMidi - m.soundingMidi);
      if (delta === 0) collision -= 15;
      else if (delta <= 2) collision -= 5;
      else collision += 1;
    }
  }

  const roleAffinity =
    input.assignment.role === "bass"
      ? mappings.every((m) => m.soundingMidi <= 60)
        ? 10
        : -5
      : input.assignment.role === "primaryMelody" ||
          input.assignment.role === "secondaryMelody"
        ? mappings.every((m) => m.soundingMidi >= 55)
          ? 10
          : -5
        : 5;

  const voiceSeparation = args.staffId ? 3 : 0;
  const playableBonus = playable ? 50 : -100;

  const total =
    preferredFit +
    contour +
    octavePenalty +
    affinity +
    collision +
    roleAffinity +
    voiceSeparation +
    playableBonus;

  return Object.freeze({
    preferredRangeFit: preferredFit,
    contourPreservation: contour,
    octaveDisplacementPenalty: octavePenalty,
    registerAffinity: affinity,
    voiceSeparation,
    roleAffinity,
    collisionAvoidance: collision,
    total,
  });
}

function resolveStaffCandidate(
  input: SerializableRegisterPlannerInput,
  mappings: readonly ProposedPitchMapping[]
): StaffId | undefined {
  const staffs = input.assignment.candidateStaffIds;
  if (staffs.length === 0) return undefined;
  if (!input.instrument.capabilities.pairedStaff || staffs.length === 1) {
    return staffs[0];
  }
  // Paired staff: route by mean sounding pitch — staff choice independent of clef.
  // Do not infer cross-staff solely from pitch for notation; only candidate routing.
  const mean =
    mappings.reduce((s, m) => s + m.soundingMidi, 0) /
    Math.max(1, mappings.length);
  return mean < 60 ? staffs[staffs.length - 1] : staffs[0];
}

function freezePlan(plan: RegisterPlacementPlan): RegisterPlacementPlan {
  return Object.freeze({
    ...plan,
    sourceRefs: Object.freeze([...plan.sourceRefs]),
    candidatePlacements: Object.freeze(
      [...plan.candidatePlacements].sort((a, b) =>
        String(a.id).localeCompare(String(b.id))
      )
    ),
    repairs: Object.freeze([...plan.repairs]),
    diagnostics: sortGenerationDiagnostics(plan.diagnostics),
  });
}

/**
 * Plan register placement for a single role assignment.
 */
export function planRegisterPlacement(
  input: SerializableRegisterPlannerInput
): PlanRegisterPlacementResult {
  const diagnostics = [];

  if (!input.seed) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_DETERMINISM_FAILURE,
        "error",
        "Register planner requires a non-empty seed",
        []
      )
    );
    const empty = freezePlan({
      assignmentId: input.assignment.id,
      instrumentId: input.assignment.instrumentId,
      sourceRefs: input.assignment.sourceRefs,
      soundingRange: { lowMidi: 0, highMidi: 0 },
      writtenRange: { lowMidi: 0, highMidi: 0 },
      preferredRegister: input.ranges.preferredRange,
      octaveDisplacement: 0,
      candidatePlacements: [],
      repairs: [],
      diagnostics,
    });
    return { status: "rejected", plan: empty };
  }

  // Unpitched exclusion early
  if (input.instrument.capabilities.unpitched) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PERCUSSION_SOUND_UNRESOLVED,
        "error",
        "Unpitched percussion excluded from tonal register placement",
        [String(input.instrument.instrumentId)]
      )
    );
    if (!input.percussionSoundId) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PERCUSSION_SOUND_UNRESOLVED,
          "error",
          "Percussion sound unresolved",
          [String(input.instrument.instrumentId)]
        )
      );
    }
    const plan = freezePlan({
      assignmentId: input.assignment.id,
      instrumentId: input.assignment.instrumentId,
      sourceRefs: input.assignment.sourceRefs,
      soundingRange: { lowMidi: 0, highMidi: 0 },
      writtenRange: { lowMidi: 0, highMidi: 0 },
      preferredRegister: input.ranges.preferredRange,
      octaveDisplacement: 0,
      candidatePlacements: [],
      repairs: [],
      diagnostics,
    });
    return { status: "rejected", plan };
  }

  const octaveOptions = input.allowOctaveDisplacement
    ? [0, 1, -1, 2, -2]
    : [0];

  const candidates: RegisterCandidate[] = [];
  let candSeq = 0;

  for (const octave of octaveOptions) {
    const mappings = buildMappings(input, octave);
    const play = evaluatePlayability({
      mappings,
      sourceNotes: input.sourceNotes,
      instrument: input.instrument,
      ranges: input.ranges,
      policy: input.registerPolicy,
      preserveSourcePitchClasses: input.preserveSourcePitchClasses,
      preserveSourceMelody: input.preserveSourceMelody,
      realization:
        input.realization ??
        (input.preserveSourceMelody ? "melodic" : "chordal"),
      percussionSoundId: input.percussionSoundId,
    });

    const staffId = resolveStaffCandidate(input, mappings);
    if (
      input.instrument.capabilities.pairedStaff &&
      input.assignment.candidateStaffIds.length >= 2 &&
      !staffId
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_STAFF_ROUTING_UNRESOLVED,
          "warning",
          "Paired-staff routing unresolved for candidate",
          [String(input.instrument.instrumentId)]
        )
      );
    }

    const score = scoreCandidate({
      mappings,
      input,
      playable: play.playable,
      staffId,
    });

    const rationale: string[] = [];
    if (octave === 0) rationale.push("ZERO_OCTAVE_DISPLACEMENT");
    else rationale.push(`OCTAVE_DISPLACEMENT_${octave}`);
    if (play.playable) rationale.push("PLAYABLE");
    if (score.preferredRangeFit > 0) rationale.push("PREFERRED_RANGE_FIT");
    if (staffId) rationale.push("STAFF_CANDIDATE_RESOLVED");

    candidates.push(
      Object.freeze({
        id: asGenerationLocalId(
          `reg-cand-${candSeq++}-oct${octave >= 0 ? octave : `m${-octave}`}`
        ),
        pitchMapping: Object.freeze(mappings),
        score,
        playable: play.playable,
        blockers: play.blockers,
        candidateStaffId: staffId,
        candidateVoiceId: input.assignment.candidateVoiceIds[0],
        rationale: Object.freeze(rationale),
      })
    );
  }

  // Deterministic selection: playable first, then highest total, then id
  const sorted = [...candidates].sort((a, b) => {
    if (a.playable !== b.playable) return a.playable ? -1 : 1;
    if (a.score.total !== b.score.total) return b.score.total - a.score.total;
    return String(a.id).localeCompare(String(b.id));
  });

  const selected = sorted.find((c) => c.playable) ?? undefined;
  const repairs: RegisterRepairProposal[] = [];

  if (!selected) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REGISTER_NO_VALID_CANDIDATE,
        "error",
        "No valid register candidate within policy and playability constraints",
        [String(input.assignment.id), String(input.instrument.instrumentId)]
      )
    );

    // Propose octave repairs from non-playable candidates that fail only preferred
    for (const c of sorted) {
      const onlyPreferred = c.blockers.every(
        (b) =>
          b.code ===
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED ||
          b.code ===
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE
      );
      if (
        onlyPreferred &&
        c.pitchMapping[0] &&
        c.pitchMapping[0].octaveDisplacement !== 0
      ) {
        repairs.push(
          Object.freeze({
            kind: "octaveDisplacement" as const,
            octaveDisplacement: c.pitchMapping[0].octaveDisplacement,
            message: `Explicit octave repair proposal: displace by ${c.pitchMapping[0].octaveDisplacement}`,
            entityIds: Object.freeze([
              String(input.assignment.id),
              String(c.id),
            ]),
          })
        );
      }
    }

    // Also propose ±1 if zero failed absolute
    if (input.allowOctaveDisplacement && repairs.length === 0) {
      for (const oct of [1, -1] as const) {
        repairs.push(
          Object.freeze({
            kind: "octaveDisplacement" as const,
            octaveDisplacement: oct,
            message: `Explicit octave repair proposal: try displacement ${oct}`,
            entityIds: Object.freeze([String(input.assignment.id)]),
          })
        );
      }
    }

    for (const c of sorted) {
      for (const b of c.blockers) {
        diagnostics.push(
          generationDiagnostic(b.code, "error", b.message, b.entityIds)
        );
      }
    }
  } else {
    for (const b of selected.blockers) {
      if (
        b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED
      ) {
        diagnostics.push(
          generationDiagnostic(b.code, "warning", b.message, b.entityIds)
        );
      }
    }
  }

  const chosenMappings = selected?.pitchMapping ?? sorted[0]?.pitchMapping ?? [];
  const soundingRange = rangeOf(chosenMappings.map((m) => m.soundingMidi));
  const writtenRange = rangeOf(chosenMappings.map((m) => m.writtenMidi));
  const octaveDisplacement = selected?.pitchMapping[0]?.octaveDisplacement ?? 0;

  // Verify source pitches unchanged
  for (const m of chosenMappings) {
    const src = input.sourceNotes.find(
      (n) => String(n.noteId) === String(m.sourceNoteId)
    );
    if (
      src &&
      (src.pitch.step !== m.sourcePitch.step ||
        src.pitch.octave !== m.sourcePitch.octave ||
        src.pitch.alter !== m.sourcePitch.alter)
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_DETERMINISM_FAILURE,
          "error",
          "Source pitch was mutated during register planning",
          [String(m.sourceNoteId)]
        )
      );
    }
  }

  const plan = freezePlan({
    assignmentId: input.assignment.id,
    instrumentId: input.assignment.instrumentId,
    sourceRefs: input.assignment.sourceRefs,
    soundingRange,
    writtenRange,
    preferredRegister: input.ranges.preferredRange,
    octaveDisplacement,
    candidatePlacements: candidates,
    selectedCandidateId: selected?.id,
    repairs: Object.freeze(repairs),
    diagnostics,
  });

  if (!selected) {
    return repairs.length > 0
      ? { status: "repairRequired", plan }
      : { status: "rejected", plan };
  }

  return { status: "success", plan };
}

export function serializeRegisterPlacementPlan(
  plan: RegisterPlacementPlan
): string {
  return JSON.stringify(plan);
}
