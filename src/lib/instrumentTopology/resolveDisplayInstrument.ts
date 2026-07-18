/**
 * Phase 3H.6 — Resolve display registry instrument / label at a score position.
 * Does not mutate notes, transposition, or playback metadata.
 */

import type { InstrumentDefinition, MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  asCanonicalInstrumentId,
  type CanonicalInstrumentId,
} from "./types";
import {
  compareInstrumentChangeAnchors,
  sortInstrumentChangeEvents,
  type InstrumentChangeEvent,
  type InstrumentDoublingDefinition,
} from "./doublingChangeTypes";
import { resolveCanonicalLabel } from "./registryDoublingCapabilities";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";

export type DisplayInstrumentResolution = {
  registryInstrumentId: CanonicalInstrumentId;
  displayLabel: string;
  displayText?: string;
  source: "primary" | "change";
  changeEventId?: string;
};

/**
 * Active registry instrument for a project player at (measureId, position).
 * Uses the last change whose anchor is ≤ the query point.
 */
export function resolveDisplayInstrumentAt(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): DisplayInstrumentResolution {
  const primary = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      input.doubling?.primaryRegistryInstrumentId ??
        input.instrument.templateKey
    )
  );

  const owned = sortInstrumentChangeEvents(
    input.changes.filter(
      (c) => String(c.projectInstrumentId) === String(input.instrument.id)
    ),
    input.measureOrder
  );

  const query = {
    measureId: input.measureId,
    position: input.position,
  };

  let active: InstrumentChangeEvent | null = null;
  for (const event of owned) {
    if (
      compareInstrumentChangeAnchors(event, query, input.measureOrder) <= 0
    ) {
      active = event;
    } else {
      break;
    }
  }

  if (!active) {
    return {
      registryInstrumentId: primary,
      displayLabel: resolveCanonicalLabel(primary),
      source: "primary",
    };
  }

  return {
    registryInstrumentId: active.toRegistryInstrumentId,
    displayLabel:
      active.displayText ??
      resolveCanonicalLabel(active.toRegistryInstrumentId),
    displayText: active.displayText,
    source: "change",
    changeEventId: String(active.id),
  };
}

/**
 * Registry instrument in force immediately before an anchor
 * (used to validate continuous change sequences).
 */
export function resolveRegistryInstrumentBeforeAnchor(input: {
  instrument: InstrumentDefinition;
  doubling?: InstrumentDoublingDefinition | null;
  changes: readonly InstrumentChangeEvent[];
  measureId: MeasureId;
  position: Rational;
  excludeChangeId?: string;
  measureOrder?: ReadonlyMap<string, number>;
}): CanonicalInstrumentId {
  const primary = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      input.doubling?.primaryRegistryInstrumentId ??
        input.instrument.templateKey
    )
  );
  const owned = sortInstrumentChangeEvents(
    input.changes.filter((c) => {
      if (String(c.projectInstrumentId) !== String(input.instrument.id)) {
        return false;
      }
      if (
        input.excludeChangeId &&
        String(c.id) === String(input.excludeChangeId)
      ) {
        return false;
      }
      return true;
    }),
    input.measureOrder
  );

  const query = {
    measureId: input.measureId,
    position: input.position,
  };

  let active: InstrumentChangeEvent | null = null;
  for (const event of owned) {
    const cmp = compareInstrumentChangeAnchors(
      event,
      query,
      input.measureOrder
    );
    if (cmp < 0) {
      active = event;
    } else {
      break;
    }
  }
  return active?.toRegistryInstrumentId ?? primary;
}
