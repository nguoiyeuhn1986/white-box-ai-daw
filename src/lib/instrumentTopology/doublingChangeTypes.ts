/**
 * Phase 3H.6 — Instrument doubling and timed instrument-change events.
 * Metadata only — no playback engine or sample switching.
 */

import type { Rational } from "@/types/scorePosition";
import type {
  InstrumentId,
  MeasureId,
} from "@/types/orchestralScore";
import type { CanonicalInstrumentId } from "./types";
import { compareRational } from "./divisiTypes";

export type InstrumentDoublingId = string & {
  readonly __brand: "InstrumentDoublingId";
};

export type InstrumentChangeEventId = string & {
  readonly __brand: "InstrumentChangeEventId";
};

export function asInstrumentDoublingId(id: string): InstrumentDoublingId {
  return id as InstrumentDoublingId;
}

export function asInstrumentChangeEventId(id: string): InstrumentChangeEventId {
  return id as InstrumentChangeEventId;
}

/**
 * Declares which registry instruments a stable project player may perform.
 * Does not create duplicate project instruments.
 */
export type InstrumentDoublingDefinition = {
  id: InstrumentDoublingId;
  projectInstrumentId: InstrumentId;
  availableRegistryInstrumentIds: CanonicalInstrumentId[];
  primaryRegistryInstrumentId: CanonicalInstrumentId;
};

/**
 * Time-anchored switch of sounding/display registry instrument for one player.
 * Note IDs and stored concert pitch are never rewritten by change events.
 *
 * Phase 4.3: optional `displayPolicy` for labels / cautionary / system-start.
 * Player identity remains `projectInstrumentId` (`PlayerId` alias).
 * Destination remains `toRegistryInstrumentId` (registry, not a new project instrument).
 */
export type InstrumentChangeEvent = {
  id: InstrumentChangeEventId;
  projectInstrumentId: InstrumentId;
  measureId: MeasureId;
  position: Rational;
  fromRegistryInstrumentId: CanonicalInstrumentId;
  toRegistryInstrumentId: CanonicalInstrumentId;
  /** @deprecated Prefer displayPolicy.label — kept for migration / save-load. */
  displayText?: string;
  displayPolicy?: {
    label?: string;
    showAtSystemStart?: boolean;
    cautionary?: boolean;
  };
};

export function cloneInstrumentDoublingDefinition(
  d: InstrumentDoublingDefinition
): InstrumentDoublingDefinition {
  return {
    id: d.id,
    projectInstrumentId: d.projectInstrumentId,
    availableRegistryInstrumentIds: [...d.availableRegistryInstrumentIds],
    primaryRegistryInstrumentId: d.primaryRegistryInstrumentId,
  };
}

export function cloneInstrumentChangeEvent(
  e: InstrumentChangeEvent
): InstrumentChangeEvent {
  return {
    id: e.id,
    projectInstrumentId: e.projectInstrumentId,
    measureId: e.measureId,
    position: {
      numerator: e.position.numerator,
      denominator: e.position.denominator,
    },
    fromRegistryInstrumentId: e.fromRegistryInstrumentId,
    toRegistryInstrumentId: e.toRegistryInstrumentId,
    displayText: e.displayText,
    displayPolicy: e.displayPolicy
      ? {
          label: e.displayPolicy.label,
          showAtSystemStart: e.displayPolicy.showAtSystemStart,
          cautionary: e.displayPolicy.cautionary,
        }
      : undefined,
  };
}

export function compareInstrumentChangeAnchors(
  a: Pick<InstrumentChangeEvent, "measureId" | "position">,
  b: Pick<InstrumentChangeEvent, "measureId" | "position">,
  measureOrder?: ReadonlyMap<string, number>
): number {
  const aOrd = measureOrder?.get(String(a.measureId));
  const bOrd = measureOrder?.get(String(b.measureId));
  if (aOrd !== undefined && bOrd !== undefined && aOrd !== bOrd) {
    return aOrd < bOrd ? -1 : 1;
  }
  const byMeasure = String(a.measureId).localeCompare(String(b.measureId));
  if (byMeasure !== 0) return byMeasure;
  return compareRational(a.position, b.position);
}

export function sameInstrumentChangeAnchor(
  a: Pick<InstrumentChangeEvent, "measureId" | "position">,
  b: Pick<InstrumentChangeEvent, "measureId" | "position">
): boolean {
  return (
    String(a.measureId) === String(b.measureId) &&
    a.position.numerator === b.position.numerator &&
    a.position.denominator === b.position.denominator
  );
}

/** Deterministic order: measure/position, then stable event id. */
export function sortInstrumentChangeEvents(
  events: readonly InstrumentChangeEvent[],
  measureOrder?: ReadonlyMap<string, number>
): InstrumentChangeEvent[] {
  return [...events].sort((a, b) => {
    const byAnchor = compareInstrumentChangeAnchors(a, b, measureOrder);
    if (byAnchor !== 0) return byAnchor;
    return String(a.id).localeCompare(String(b.id));
  });
}
