/**
 * Phase 4.3 — Instrument-change display policy and player-doubling views.
 *
 * Extends Phase 3H.6 `InstrumentChangeEvent` without inventing a second model.
 * Player identity remains `PlayerId` ≡ project `InstrumentId`.
 * Destination sounding/display identity remains a registry instrument id
 * (not a duplicated project instrument / track / part).
 */

import type { InstrumentId, MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { CanonicalInstrumentId } from "./types";
import type {
  InstrumentChangeEvent,
  InstrumentChangeEventId,
  InstrumentDoublingDefinition,
} from "./doublingChangeTypes";

/** Engraving / label policy — never stores coordinates or rendered glyphs. */
export type InstrumentChangeDisplayPolicy = {
  label?: string;
  showAtSystemStart?: boolean;
  cautionary?: boolean;
};

/**
 * Phase 4.3 public view over the canonical change event.
 * `sourceInstrumentId` / `playerId` are the stable project player.
 * `destinationInstrumentId` is the registry destination (CanonicalInstrumentId).
 */
export type InstrumentChangeView = {
  id: InstrumentChangeEventId;
  playerId: InstrumentId;
  sourceInstrumentId: InstrumentId;
  destinationInstrumentId: CanonicalInstrumentId;
  fromRegistryInstrumentId: CanonicalInstrumentId;
  anchor: {
    measureId: MeasureId;
    position: Rational;
  };
  displayPolicy: InstrumentChangeDisplayPolicy;
};

export type PlayerDoublingAssignment = {
  playerId: InstrumentId;
  projectInstrumentId: InstrumentId;
  doubling: InstrumentDoublingDefinition;
  /** One canonical musical source — never a copied part per change segment. */
  canonicalSource: "projectInstrument";
};

export function toInstrumentChangeView(
  event: InstrumentChangeEvent
): InstrumentChangeView {
  return {
    id: event.id,
    playerId: event.projectInstrumentId,
    sourceInstrumentId: event.projectInstrumentId,
    destinationInstrumentId: event.toRegistryInstrumentId,
    fromRegistryInstrumentId: event.fromRegistryInstrumentId,
    anchor: {
      measureId: event.measureId,
      position: {
        numerator: event.position.numerator,
        denominator: event.position.denominator,
      },
    },
    displayPolicy: event.displayPolicy ?? {
      label: event.displayText,
    },
  };
}

export function playerDoublingAssignmentFromDefinition(
  doubling: InstrumentDoublingDefinition
): PlayerDoublingAssignment {
  return {
    playerId: doubling.projectInstrumentId,
    projectInstrumentId: doubling.projectInstrumentId,
    doubling,
    canonicalSource: "projectInstrument",
  };
}
