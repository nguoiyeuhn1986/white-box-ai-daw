/**
 * Phase 4.3 — Pure effective-instrument / change-timeline resolution.
 *
 * Facades over Phase 3H.6 display + transposition resolvers.
 * Never mutates notes, tracks, or StaffId.
 */

import type {
  InstrumentDefinition,
  MeasureId,
  Transposition,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import { transpositionForTemplateKey } from "@/lib/orchestralScore/transposition/presets";
import { CONCERT_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import {
  normalizeRational,
  rationalFromNumber,
} from "@/lib/orchestralScore/position/rational";
import {
  sameInstrumentChangeAnchor,
  sortInstrumentChangeEvents,
  type InstrumentChangeEvent,
  type InstrumentDoublingDefinition,
} from "./doublingChangeTypes";
import {
  resolveDisplayInstrumentAt,
  resolveRegistryInstrumentBeforeAnchor,
  type DisplayInstrumentResolution,
} from "./resolveDisplayInstrument";
import { resolveActiveTranspositionAt } from "./resolveTranspositionPolicy";
import { resolveCanonicalLabel } from "./registryDoublingCapabilities";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import type { InstrumentTranspositionPolicy } from "./staffPolicyTypes";
import type { InstrumentChangeDisplayPolicy } from "./instrumentChangeViews";

export type EffectiveInstrumentAtPosition = DisplayInstrumentResolution & {
  playerId: string;
  projectInstrumentId: string;
};

/** Ordered change sequence for one player (deterministic). */
export function resolveInstrumentChangeSequence(input: {
  projectInstrumentId: string;
  changes: readonly InstrumentChangeEvent[];
  measureOrder?: ReadonlyMap<string, number>;
}): InstrumentChangeEvent[] {
  return sortInstrumentChangeEvents(
    input.changes.filter(
      (c) => String(c.projectInstrumentId) === String(input.projectInstrumentId)
    ),
    input.measureOrder
  );
}

export function resolveEffectiveInstrumentAtPosition(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): EffectiveInstrumentAtPosition {
  const resolved = resolveDisplayInstrumentAt(input);
  return {
    ...resolved,
    playerId: String(input.instrument.id),
    projectInstrumentId: String(input.instrument.id),
  };
}

export function resolveChangeDisplayLabel(
  event: Pick<
    InstrumentChangeEvent,
    "displayPolicy" | "displayText" | "toRegistryInstrumentId"
  >
): string {
  const policyLabel = event.displayPolicy?.label?.trim();
  if (policyLabel) return policyLabel;
  const legacy = event.displayText?.trim();
  if (legacy) return legacy;
  return resolveCanonicalLabel(event.toRegistryInstrumentId);
}

export function resolveChangeDisplayPolicy(
  event: InstrumentChangeEvent
): InstrumentChangeDisplayPolicy {
  return {
    label: resolveChangeDisplayLabel(event),
    showAtSystemStart: event.displayPolicy?.showAtSystemStart ?? false,
    cautionary: event.displayPolicy?.cautionary ?? false,
  };
}

export function resolveEffectiveTranspositionAtPosition(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes?: readonly InstrumentChangeEvent[];
  policy?: InstrumentTranspositionPolicy | null;
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): {
  transposition: Transposition;
  source: "registry" | "explicit" | "concertDefault";
  registryInstrumentId: string;
} {
  return resolveActiveTranspositionAt({
    instrument: input.instrument,
    policy: input.policy,
    doubling: input.doubling,
    changes: input.changes ?? [],
    measureId: input.measureId,
    position: input.position,
    measureOrder: input.measureOrder,
  });
}

/**
 * Staff topology compatibility: destination must not require more staves
 * than the existing project instrument owns (no StaffId rewrite).
 */
export function requiredStaffCountForRegistryInstrument(
  registryInstrumentId: string
): number {
  const id = resolveCanonicalInstrumentId(registryInstrumentId);
  if (id === "piano" || id === "harp" || id === "organ" || id === "celesta") {
    return 2;
  }
  return 1;
}

export function isDestinationStaffTopologyCompatible(input: {
  instrument: InstrumentDefinition;
  destinationRegistryInstrumentId: string;
  staffCount: number;
}): boolean {
  const needed = requiredStaffCountForRegistryInstrument(
    input.destinationRegistryInstrumentId
  );
  return input.staffCount >= needed;
}

/**
 * Validate a player's instrument-change timeline (anchors, continuity, topology).
 * Pure — does not mutate.
 */
export function validateInstrumentChangeTimeline(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  staffCount: number;
  measureOrder?: ReadonlyMap<string, number>;
  /** When true, reject free-text destination inference (always on). */
  rejectTextInference?: boolean;
}): { ok: boolean; diagnostics: TopologyDiagnostic[] } {
  const diagnostics: TopologyDiagnostic[] = [];
  const sequence = resolveInstrumentChangeSequence({
    projectInstrumentId: String(input.instrument.id),
    changes: input.changes,
    measureOrder: input.measureOrder,
  });

  const seenAnchors = new Set<string>();
  let cursor = resolveCanonicalInstrumentId(
    input.doubling?.primaryRegistryInstrumentId ?? input.instrument.templateKey
  );

  for (const event of sequence) {
    const anchorKey = `${String(event.measureId)}:${event.position.numerator}/${event.position.denominator}`;
    if (seenAnchors.has(anchorKey)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_CONFLICT,
          "error",
          `Duplicate instrument change at the same anchor`,
          [String(event.id), anchorKey]
        )
      );
    }
    seenAnchors.add(anchorKey);

    if (String(event.fromRegistryInstrumentId) !== String(cursor)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_SEQUENCE_INVALID,
          "error",
          `Change sequence break: expected from "${cursor}" got "${event.fromRegistryInstrumentId}"`,
          [String(event.id)]
        )
      );
    }

    if (
      !isDestinationStaffTopologyCompatible({
        instrument: input.instrument,
        destinationRegistryInstrumentId: String(event.toRegistryInstrumentId),
        staffCount: input.staffCount,
      })
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED,
          "error",
          `Destination "${event.toRegistryInstrumentId}" requires unsupported staff topology for player "${String(input.instrument.id)}"`,
          [String(event.id), String(event.toRegistryInstrumentId)]
        )
      );
    }

    // Text labels never act as destination identity.
    void input.rejectTextInference;

    cursor = String(event.toRegistryInstrumentId);
  }

  return { ok: diagnostics.length === 0, diagnostics };
}

/** Transposition descriptor for a registry instrument (effective written pitch). */
export function transpositionForRegistryInstrument(
  registryInstrumentId: string
): Transposition {
  return (
    transpositionForTemplateKey(
      resolveCanonicalInstrumentId(registryInstrumentId)
    ) ?? CONCERT_TRANSPOSITION
  );
}

export function resolveRegistryInstrumentBeforeChangeAnchor(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  excludeChangeId?: string;
  measureOrder?: ReadonlyMap<string, number>;
}) {
  return resolveRegistryInstrumentBeforeAnchor(input);
}

export function hasConflictingChangeAtAnchor(input: {
  projectInstrumentId: string;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  excludeChangeId?: string;
}): boolean {
  return input.changes.some((other) => {
    if (String(other.projectInstrumentId) !== String(input.projectInstrumentId)) {
      return false;
    }
    if (
      input.excludeChangeId &&
      String(other.id) === String(input.excludeChangeId)
    ) {
      return false;
    }
    return sameInstrumentChangeAnchor(other, {
      measureId: input.measureId,
      position: input.position,
    });
  });
}

/**
 * Map a note's absolute beat onset within a measure to a Rational score position.
 * Used so written-pitch projection can resolve the effective instrument at onset.
 */
export function scorePositionFromNoteOnsetInMeasure(input: {
  noteTime: number;
  measureIndex: number;
  measureBeats: number;
}): Rational {
  const onset = Math.max(0, input.noteTime - input.measureIndex * input.measureBeats);
  const fromNumber = rationalFromNumber(onset);
  if (fromNumber) return fromNumber;
  const den = 1920;
  return normalizeRational({
    numerator: Math.round(onset * den),
    denominator: den,
  });
}

/**
 * Build a per-note transposition resolver for written-pitch rendering.
 * Falls back to the staff-level transposition when changes are empty.
 */
export function buildEffectiveNoteTranspositionResolver(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  measureIndex: number;
  measureBeats: number;
  measureOrder?: ReadonlyMap<string, number>;
  policy?: InstrumentTranspositionPolicy | null;
  fallbackTransposition?: Transposition | null;
}): (note: { time: number }) => Transposition {
  const fallback =
    input.fallbackTransposition ??
    resolveEffectiveTranspositionAtPosition({
      instrument: input.instrument,
      doubling: input.doubling,
      changes: input.changes,
      policy: input.policy,
      measureId: input.measureId,
      position: { numerator: 0, denominator: 1 },
      measureOrder: input.measureOrder,
    }).transposition;

  if (!input.changes.length) {
    return () => fallback;
  }

  return (note) => {
    const position = scorePositionFromNoteOnsetInMeasure({
      noteTime: note.time,
      measureIndex: input.measureIndex,
      measureBeats: input.measureBeats,
    });
    return resolveEffectiveTranspositionAtPosition({
      instrument: input.instrument,
      doubling: input.doubling,
      changes: input.changes,
      policy: input.policy,
      measureId: input.measureId,
      position,
      measureOrder: input.measureOrder,
    }).transposition;
  };
}
