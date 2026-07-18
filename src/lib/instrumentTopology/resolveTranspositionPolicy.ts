/**
 * Phase 3H.7 — Resolve transposition policies to written/concert display.
 * Never mutates stored concert pitch or note IDs.
 */

import type {
  InstrumentDefinition,
  MeasureId,
  Transposition,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import { writtenPitchFromConcert } from "@/lib/orchestralScore/transposition/pitchConvert";
import {
  CONCERT_TRANSPOSITION,
  transpositionForTemplateKey,
} from "@/lib/orchestralScore/transposition/presets";
import { isValidTranspositionMetadata } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import type {
  InstrumentChangeEvent,
  InstrumentDoublingDefinition,
} from "./doublingChangeTypes";
import { resolveDisplayInstrumentAt } from "./resolveDisplayInstrument";
import type {
  InstrumentTranspositionPolicy,
  InstrumentTranspositionPolicyRecord,
} from "./staffPolicyTypes";

const VALID_OCTAVE_SHIFTS = new Set([-2, -1, 0, 1, 2]);

export function isValidExplicitTranspositionPolicy(
  policy: InstrumentTranspositionPolicy
): boolean {
  if (policy.source !== "explicit") return false;
  const interval = policy.concertToWrittenInterval;
  if (!interval) return false;
  if (
    !Number.isFinite(interval.chromaticSemitones) ||
    !Number.isFinite(interval.diatonicSteps)
  ) {
    return false;
  }
  if (
    policy.octaveDisplacement !== undefined &&
    !Number.isFinite(policy.octaveDisplacement)
  ) {
    return false;
  }
  if (
    policy.keySignatureFifthsOffset !== undefined &&
    !Number.isFinite(policy.keySignatureFifthsOffset)
  ) {
    return false;
  }
  const built = transpositionFromExplicitPolicy(policy);
  return built !== null && isValidTranspositionMetadata(built);
}

/**
 * Convert concert→written policy interval into stored written→concert Transposition.
 */
export function transpositionFromExplicitPolicy(
  policy: InstrumentTranspositionPolicy
): Transposition | null {
  const interval = policy.concertToWrittenInterval;
  if (!interval) return null;
  const octave = policy.octaveDisplacement ?? 0;
  const displayOctaveShift = VALID_OCTAVE_SHIFTS.has(octave)
    ? (octave as -2 | -1 | 0 | 1 | 2)
    : undefined;
  if (policy.octaveDisplacement !== undefined && displayOctaveShift === undefined) {
    return null;
  }
  const transposition: Transposition = {
    direction: "writtenToConcert",
    // concert = written + writtenToConcert ⇒ written = concert - writtenToConcert
    // concertToWritten = -writtenToConcert
    chromaticSemitones: -interval.chromaticSemitones,
    diatonicSteps: -interval.diatonicSteps,
    displayName: policy.displayName?.trim() || "Explicit",
    keySignatureFifthsOffset: policy.keySignatureFifthsOffset ?? 0,
  };
  if (displayOctaveShift !== undefined && displayOctaveShift !== 0) {
    transposition.displayOctaveShift = displayOctaveShift;
  }
  return transposition;
}

export function transpositionFromRegistryKey(
  registryInstrumentId: string
): Transposition {
  const key = resolveCanonicalInstrumentId(registryInstrumentId);
  return transpositionForTemplateKey(key) ?? CONCERT_TRANSPOSITION;
}

export function findInstrumentTranspositionPolicy(
  policies: readonly InstrumentTranspositionPolicyRecord[] | undefined,
  instrumentId: string
): InstrumentTranspositionPolicy | null {
  const found = (policies ?? []).find(
    (p) => String(p.instrumentId) === String(instrumentId)
  );
  return found?.policy ?? null;
}

/**
 * Active transposition for display at a score position.
 * Explicit policy wins over registry; registry follows instrument-change timeline.
 */
export function resolveActiveTranspositionAt(input: {
  instrument: InstrumentDefinition;
  policy?: InstrumentTranspositionPolicy | null;
  doubling?: InstrumentDoublingDefinition | null;
  changes?: readonly InstrumentChangeEvent[];
  measureId?: MeasureId;
  position?: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): {
  transposition: Transposition;
  source: "registry" | "explicit" | "concertDefault";
  registryInstrumentId: string;
} {
  const policy = input.policy ?? null;

  if (policy?.source === "explicit") {
    const built = transpositionFromExplicitPolicy(policy);
    if (built && isValidTranspositionMetadata(built)) {
      return {
        transposition: built,
        source: "explicit",
        registryInstrumentId: resolveCanonicalInstrumentId(
          input.instrument.templateKey
        ),
      };
    }
  }

  let registryId = resolveCanonicalInstrumentId(input.instrument.templateKey);
  if (input.measureId && input.position) {
    const display = resolveDisplayInstrumentAt({
      instrument: input.instrument,
      doubling: input.doubling,
      changes: input.changes ?? [],
      measureId: input.measureId,
      position: input.position,
      measureOrder: input.measureOrder,
    });
    registryId = String(display.registryInstrumentId);
  }

  const fromRegistry = transpositionForTemplateKey(registryId);
  if (fromRegistry) {
    return {
      transposition: fromRegistry,
      source: "registry",
      registryInstrumentId: registryId,
    };
  }

  if (input.instrument.transposition) {
    return {
      transposition: input.instrument.transposition,
      source: "explicit",
      registryInstrumentId: registryId,
    };
  }

  return {
    transposition: CONCERT_TRANSPOSITION,
    source: "concertDefault",
    registryInstrumentId: registryId,
  };
}

/** Derive written MIDI from stored concert MIDI — pure, no mutation. */
export function deriveWrittenMidiFromConcert(
  concertMidi: number,
  transposition: Transposition
): number {
  return writtenPitchFromConcert(concertMidi, transposition);
}

/**
 * Materialize InstrumentDefinition.transposition from a policy for Current Part sync.
 * Registry policies stamp the primary template transposition; null clears.
 */
export function materializeInstrumentTransposition(
  instrument: InstrumentDefinition,
  policy: InstrumentTranspositionPolicy | null
): Transposition | undefined {
  if (!policy) return undefined;
  if (policy.source === "explicit") {
    return transpositionFromExplicitPolicy(policy) ?? undefined;
  }
  return transpositionFromRegistryKey(instrument.templateKey);
}
