/**
 * Phase 5.4 — Conservative playability checks.
 *
 * Unknown capabilities → conservative rejection / warning.
 * Does not invent detailed physical technique not present in the range model.
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  type GenerationDiagnostic,
} from "./diagnostics";
import { midiInRange } from "./instrumentRangeCatalog";
import type {
  InstrumentRangeCapabilities,
  PitchRange,
  PlayabilityBlocker,
  ProposedPitchMapping,
  RegisterSourceNote,
} from "./registerTypes";
import type { DestinationInstrumentProjection } from "./assignmentTypes";
import type { GenerationRegisterPolicy } from "./types";

function blocker(
  code: GenerationDiagnostic["code"],
  message: string,
  entityIds: readonly string[] = []
): PlayabilityBlocker {
  return Object.freeze({
    code,
    message,
    entityIds: Object.freeze([...entityIds].map(String).sort()),
  });
}

export function resolveEffectiveAbsoluteRange(
  ranges: InstrumentRangeCapabilities,
  policy: GenerationRegisterPolicy
): PitchRange {
  if (policy === "extended") return ranges.extendedRange;
  if (policy === "conservative") return ranges.preferredRange;
  // idiomatic: absolute as hard ceiling, preferred as soft
  return ranges.absoluteRange;
}

export function evaluatePlayability(args: {
  mappings: readonly ProposedPitchMapping[];
  sourceNotes: readonly RegisterSourceNote[];
  instrument: DestinationInstrumentProjection;
  ranges: InstrumentRangeCapabilities;
  policy: GenerationRegisterPolicy;
  preserveSourcePitchClasses: boolean;
  preserveSourceMelody: boolean;
  realization?: "melodic" | "chordal";
  percussionSoundId?: string;
}): {
  playable: boolean;
  blockers: readonly PlayabilityBlocker[];
} {
  const blockers: PlayabilityBlocker[] = [];
  const {
    mappings,
    instrument,
    ranges,
    policy,
    preserveSourcePitchClasses,
    preserveSourceMelody,
    percussionSoundId,
  } = args;

  const realization =
    args.realization ??
    (args.preserveSourceMelody ? "melodic" : "chordal");

  if (instrument.capabilities.unpitched) {
    blockers.push(
      blocker(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PERCUSSION_SOUND_UNRESOLVED,
        "Unpitched percussion excluded from tonal register placement",
        [String(instrument.instrumentId)]
      )
    );
    if (!percussionSoundId) {
      blockers.push(
        blocker(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PERCUSSION_SOUND_UNRESOLVED,
          "Percussion sound/map identity unresolved for placement",
          [String(instrument.instrumentId)]
        )
      );
    }
    return { playable: false, blockers: Object.freeze(blockers) };
  }

  const hardRange = resolveEffectiveAbsoluteRange(ranges, policy);

  for (const m of mappings) {
    if (!midiInRange(m.soundingMidi, hardRange)) {
      blockers.push(
        blocker(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE,
          `Sounding pitch ${m.soundingMidi} outside absolute/policy range`,
          [String(m.sourceNoteId), String(instrument.instrumentId)]
        )
      );
    } else if (
      policy !== "conservative" &&
      !midiInRange(m.soundingMidi, ranges.preferredRange)
    ) {
      blockers.push(
        blocker(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED,
          `Sounding pitch ${m.soundingMidi} outside preferred range`,
          [String(m.sourceNoteId)]
        )
      );
    }

    if (!midiInRange(m.writtenMidi, {
      lowMidi: hardRange.lowMidi - 24,
      highMidi: hardRange.highMidi + 24,
    })) {
      // Written extremely far — still diagnostic but softer hard check via sounding
    }

    if (preserveSourcePitchClasses) {
      const srcPc = ((m.sourceMidi % 12) + 12) % 12;
      const sndPc = ((m.soundingMidi % 12) + 12) % 12;
      if (srcPc !== sndPc) {
        blockers.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_CAPABILITY_MISMATCH,
            "Pitch-class preservation violated by placement",
            [String(m.sourceNoteId)]
          )
        );
      }
    }
  }

  // Polyphony / chord checks only for chordal realization
  const maxNotes =
    ranges.maxSimultaneousNotes ??
    (instrument.capabilities.pairedStaff ||
    instrument.family === "keyboard" ||
    instrument.registryInstrumentId === "harp" ||
    instrument.registryInstrumentId === "piano"
      ? 8
      : 1);

  if (realization === "chordal") {
    if (mappings.length > maxNotes) {
      blockers.push(
        blocker(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_POLYPHONY_UNSUPPORTED,
          `Simultaneous notes ${mappings.length} exceed max ${maxNotes}`,
          [String(instrument.instrumentId)]
        )
      );
    }

    if (
      maxNotes === 1 &&
      mappings.length > 1 &&
      (instrument.family === "woodwinds" || instrument.family === "brass")
    ) {
      blockers.push(
        blocker(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_POLYPHONY_UNSUPPORTED,
          "Monophonic wind/brass instrument cannot realize a chord",
          [String(instrument.instrumentId)]
        )
      );
    }

    if (mappings.length >= 2) {
      const midis = mappings.map((m) => m.soundingMidi).sort((a, b) => a - b);
      const span = midis[midis.length - 1]! - midis[0]!;
      const maxSpan = ranges.maxChordSpanSemitones;
      if (maxSpan !== undefined && span > maxSpan) {
        blockers.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_CHORD_SPAN_UNSUPPORTED,
            `Chord span ${span} exceeds max ${maxSpan}`,
            [String(instrument.instrumentId)]
          )
        );
      } else if (
        maxSpan === undefined &&
        maxNotes <= 2 &&
        !ranges.supportsDoubleStops &&
        span > 12
      ) {
        blockers.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_CHORD_SPAN_UNSUPPORTED,
            "Chord span unsupported under unknown double-stop capability",
            [String(instrument.instrumentId)]
          )
        );
      }
    }
  }

  // Melodic leaps (ordered by source note id for determinism)
  if (realization === "melodic" && mappings.length >= 2) {
    const ordered = [...mappings].sort((a, b) =>
      String(a.sourceNoteId).localeCompare(String(b.sourceNoteId))
    );
    const maxLeap = ranges.maxMelodicLeapSemitones ?? 19;
    for (let i = 1; i < ordered.length; i += 1) {
      const leap = Math.abs(
        ordered[i]!.soundingMidi - ordered[i - 1]!.soundingMidi
      );
      const srcLeap = Math.abs(
        ordered[i]!.sourceMidi - ordered[i - 1]!.sourceMidi
      );
      if (leap > maxLeap) {
        blockers.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_LEAP_EXCESSIVE,
            `Melodic leap ${leap} exceeds max ${maxLeap}`,
            [String(ordered[i - 1]!.sourceNoteId), String(ordered[i]!.sourceNoteId)]
          )
        );
      }
      if (preserveSourceMelody && srcLeap !== 0) {
        const srcDir = Math.sign(
          ordered[i]!.sourceMidi - ordered[i - 1]!.sourceMidi
        );
        const sndDir = Math.sign(
          ordered[i]!.soundingMidi - ordered[i - 1]!.soundingMidi
        );
        if (srcDir !== sndDir) {
          blockers.push(
            blocker(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_LEAP_EXCESSIVE,
              "Melody contour direction not preserved",
              [String(ordered[i]!.sourceNoteId)]
            )
          );
        }
      }
    }
  }

  // Density: many identical repeated notes
  if (mappings.length >= 6) {
    const counts = new Map<number, number>();
    for (const m of mappings) {
      counts.set(m.soundingMidi, (counts.get(m.soundingMidi) ?? 0) + 1);
    }
    for (const [midi, count] of counts) {
      if (count >= 6) {
        blockers.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_DENSITY_EXCESSIVE,
            `Repeated-note density excessive at midi ${midi}`,
            [String(instrument.instrumentId)]
          )
        );
      }
    }
  }

  // Staff routing for paired-staff
  if (
    instrument.capabilities.pairedStaff &&
    instrument.staffIds.length < 2
  ) {
    blockers.push(
      blocker(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_STAFF_ROUTING_UNRESOLVED,
        "Paired-staff instrument lacks two candidate staff ids",
        [String(instrument.instrumentId)]
      )
    );
  }

  // Preferred-only warnings are soft — playable unless absolute blockers exist
  const hard = blockers.filter(
    (b) =>
      b.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE ||
      b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_POLYPHONY_UNSUPPORTED ||
      b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_CHORD_SPAN_UNSUPPORTED ||
      b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_LEAP_EXCESSIVE ||
      b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PERCUSSION_SOUND_UNRESOLVED ||
      b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_STAFF_ROUTING_UNRESOLVED ||
      b.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_CAPABILITY_MISMATCH
  );

  // Outside preferred under conservative policy is hard
  if (policy === "conservative") {
    for (const m of mappings) {
      if (!midiInRange(m.soundingMidi, ranges.preferredRange)) {
        hard.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED,
            "Conservative policy requires preferred range",
            [String(m.sourceNoteId)]
          )
        );
      }
    }
  }

  // Extended may use extended range but never beyond absolute
  if (policy === "extended") {
    for (const m of mappings) {
      if (!midiInRange(m.soundingMidi, ranges.absoluteRange)) {
        hard.push(
          blocker(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE,
            "Extended policy still cannot exceed absolute range",
            [String(m.sourceNoteId)]
          )
        );
      }
    }
  }

  const uniqueHard = [
    ...new Map(hard.map((b) => [`${b.code}|${b.message}`, b])).values(),
  ];

  return {
    playable: uniqueHard.length === 0,
    blockers: Object.freeze(
      [...blockers, ...uniqueHard.filter((h) => !blockers.includes(h))].sort(
        (a, b) =>
          a.code.localeCompare(b.code) || a.message.localeCompare(b.message)
      )
    ),
  };
}
