/**
 * Phase 6.2 — Resolve semantic control state at a playhead position (seek destination).
 */

import type { Rational } from "@/types/scorePosition";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type {
  PlaybackControlEvent,
  PlaybackDynamicEvent,
  PlaybackHairpinEvent,
  PlaybackPedalEvent,
} from "./types";

export type PlaybackControlStateSnapshot = {
  activeDynamics: readonly PlaybackDynamicEvent[];
  activePedals: readonly PlaybackPedalEvent[];
  activeHairpins: readonly PlaybackHairpinEvent[];
};

function compareOffsets(a: Rational, b: Rational): number {
  const cmp =
    a.numerator * b.denominator - b.numerator * a.denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

function eventOffset(event: PlaybackControlEvent): Rational | null {
  if ("offset" in event) {
    return normalizeRational(event.offset);
  }
  if ("startOffset" in event) {
    return normalizeRational(event.startOffset);
  }
  return null;
}

export function resolveControlStateAtOffset(
  controlEvents: readonly PlaybackControlEvent[],
  offset: Rational
): PlaybackControlStateSnapshot {
  const target = normalizeRational(offset);
  const dynamics: PlaybackDynamicEvent[] = [];
  const pedals: PlaybackPedalEvent[] = [];
  const hairpins: PlaybackHairpinEvent[] = [];

  for (const event of controlEvents) {
    const eventOff = eventOffset(event);
    if (!eventOff || compareOffsets(eventOff, target) > 0) {
      continue;
    }

    if (event.controlKind === "dynamic") {
      dynamics.push(event);
    } else if (event.controlKind === "pedal") {
      const endOff = normalizeRational(event.endOffset);
      if (compareOffsets(target, endOff) <= 0) {
        pedals.push(event);
      }
    } else if (event.controlKind === "hairpin") {
      const endOff = normalizeRational(event.endOffset);
      if (compareOffsets(target, endOff) <= 0) {
        hairpins.push(event);
      }
    }
  }

  return Object.freeze({
    activeDynamics: Object.freeze(
      [...dynamics].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    ),
    activePedals: Object.freeze(
      [...pedals].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    ),
    activeHairpins: Object.freeze(
      [...hairpins].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    ),
  });
}

export function resolveControlStateAtPosition(input: {
  controlEvents: readonly PlaybackControlEvent[];
  offset: Rational;
  topology: TimelineDurationTopology;
}): PlaybackControlStateSnapshot {
  void input.topology;
  return resolveControlStateAtOffset(input.controlEvents, input.offset);
}
