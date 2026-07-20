/**
 * Phase 6.2 — Canonical playhead model (musical position + derived seconds).
 *
 * Independent from rendered x-coordinates — view layer maps to Page/Continuous geometry.
 */

import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { TransportSession } from "./transportStateMachine";

export type PlaybackPlayhead = {
  /** Canonical global rational musical position. */
  position: GlobalRationalPosition;
  /** Derived score-time seconds at `position`. */
  scoreSeconds: number;
  /** View hint only — does not mutate selection or score data. */
  viewMode?: "page" | "continuous";
  /** Active measure follow hint (UI may scroll without changing selection). */
  followActiveMeasure?: boolean;
};

export function resolvePlaybackPlayhead(
  session: TransportSession,
  options?: {
    viewMode?: "page" | "continuous";
    followActiveMeasure?: boolean;
  }
): PlaybackPlayhead {
  return Object.freeze({
    position: Object.freeze({
      measureId: session.transport.position.measureId,
      position: normalizeRational(session.transport.position.position),
    }),
    scoreSeconds: session.transport.scoreSeconds ?? 0,
    viewMode: options?.viewMode,
    followActiveMeasure: options?.followActiveMeasure,
  });
}

/** Page and Continuous views share the same semantic playhead identity. */
export function playheadSemanticIdentity(a: PlaybackPlayhead, b: PlaybackPlayhead): boolean {
  return (
    String(a.position.measureId) === String(b.position.measureId) &&
    a.position.position.numerator === b.position.position.numerator &&
    a.position.position.denominator === b.position.position.denominator &&
    a.scoreSeconds === b.scoreSeconds
  );
}
