/**
 * Phase 3I.6 — Rehearsal mark / bar-number / navigation validation + derivation.
 * Metadata only — no playback navigation, no DOM text bounds.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type {
  BarNumberPolicy,
  MarkEnclosure,
  NavigationMarkEvent,
  NavigationMarkKind,
  RehearsalLabelPolicy,
  RehearsalMarkEvent,
  RehearsalPlacement,
} from "@/types/scoreEvents";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";
import { compareScorePositions } from "@/lib/scoreEvents";

export const REHEARSAL_LABEL_POLICIES: readonly RehearsalLabelPolicy[] =
  Object.freeze(["explicit", "alphabetic", "numeric"]);

export const MARK_ENCLOSURES: readonly MarkEnclosure[] = Object.freeze([
  "none",
  "box",
  "circle",
]);

export const REHEARSAL_PLACEMENTS: readonly RehearsalPlacement[] = Object.freeze([
  "above",
  "system",
]);

export const CANONICAL_NAVIGATION_KINDS: readonly NavigationMarkKind[] =
  Object.freeze([
    "segno",
    "coda",
    "toCoda",
    "fine",
    "daCapo",
    "dalSegno",
    "daCapoAlFine",
    "dalSegnoAlFine",
    "daCapoAlCoda",
    "dalSegnoAlCoda",
    "repeatText",
    "customNavigationText",
  ]);

/** Unique conductor symbols — at most one active instance each. */
export const UNIQUE_NAVIGATION_KINDS: ReadonlySet<NavigationMarkKind> =
  new Set(["segno", "coda"]);

const KINDS_REQUIRING_TARGET: ReadonlySet<NavigationMarkKind> = new Set([
  "toCoda",
  "daCapoAlFine",
  "dalSegnoAlFine",
  "daCapoAlCoda",
  "dalSegnoAlCoda",
]);

export function kindRequiresTarget(kind: NavigationMarkKind): boolean {
  return KINDS_REQUIRING_TARGET.has(kind);
}

export function alphabeticLabelAt(index: number): string {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

/**
 * Derive displayed rehearsal labels from canonical sequence order.
 * Explicit labels stay stable; alphabetic/numeric recompute without changing IDs.
 */
export function deriveRehearsalDisplayLabels(
  events: readonly RehearsalMarkEvent[]
): ReadonlyMap<string, string> {
  const sorted = [...events].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
  const out = new Map<string, string>();
  let alpha = 0;
  let numeric = 0;
  for (const event of sorted) {
    const policy = event.labelPolicy ?? "explicit";
    if (policy === "alphabetic") {
      out.set(event.id, alphabeticLabelAt(alpha));
      alpha += 1;
    } else if (policy === "numeric") {
      out.set(event.id, String(numeric + 1));
      numeric += 1;
    } else {
      out.set(event.id, event.label);
    }
  }
  return out;
}

export type TimelineMeasureLike = {
  id: MeasureId | string;
  order: number;
  implicit?: boolean;
};

/**
 * Derive displayed bar numbers from measure order + policy.
 * Never invents one canonical event per displayed number.
 */
export function deriveBarNumbers(
  measures: readonly TimelineMeasureLike[],
  policy: BarNumberPolicy
): ReadonlyMap<string, number | null> {
  const sorted = [...measures].sort((a, b) => a.order - b.order);
  const out = new Map<string, number | null>();

  if (policy.mode === "none") {
    for (const m of sorted) out.set(String(m.id), null);
    return out;
  }

  const selected =
    policy.mode === "selectedMeasures"
      ? new Set((policy.selectedMeasureIds ?? []).map(String))
      : null;

  let next = policy.startNumber;
  let counted = 0;

  for (const m of sorted) {
    const id = String(m.id);
    const isPickup = m.implicit === true;

    if (isPickup && policy.pickupNumbering === "exclude") {
      out.set(id, null);
      continue;
    }

    let number: number;
    if (isPickup && policy.pickupNumbering === "zero") {
      number = 0;
    } else if (isPickup && policy.pickupNumbering === "one") {
      number = policy.startNumber;
      next = policy.startNumber + 1;
      counted += 1;
    } else {
      number = next;
      next += 1;
      counted += 1;
    }

    let visible = true;
    if (policy.mode === "everyNMeasures") {
      const interval = Math.max(1, policy.interval ?? 1);
      // First numbered measure and every N thereafter among counted measures.
      visible = counted === 1 || (counted - 1) % interval === 0;
    } else if (policy.mode === "selectedMeasures") {
      visible = selected?.has(id) === true;
    } else if (policy.mode === "everySystem") {
      // Metadata policy: every measure may show a number at system starts;
      // derivation still assigns a number to each measure (system filtering is render-time).
      visible = true;
    }

    out.set(id, visible ? number : null);
  }

  return out;
}

export function validateBarNumberPolicy(
  policy: BarNumberPolicy
): ScoreEventDiagnostic[] {
  const diagnostics: ScoreEventDiagnostic[] = [];
  const modes = ["none", "everySystem", "everyNMeasures", "selectedMeasures"] as const;
  if (!modes.includes(policy.mode)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_BAR_NUMBER_POLICY_INVALID,
        "error",
        `Invalid bar-number mode "${String(policy.mode)}"`
      )
    );
  }
  if (!Number.isFinite(policy.startNumber)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_BAR_NUMBER_POLICY_INVALID,
        "error",
        "startNumber must be finite"
      )
    );
  }
  if (
    policy.mode === "everyNMeasures" &&
    (policy.interval === undefined ||
      !Number.isInteger(policy.interval) ||
      policy.interval < 1)
  ) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_BAR_NUMBER_POLICY_INVALID,
        "error",
        "everyNMeasures requires a positive integer interval"
      )
    );
  }
  if (!MARK_ENCLOSURES.includes(policy.enclosure)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_BAR_NUMBER_POLICY_INVALID,
        "error",
        `Invalid enclosure "${String(policy.enclosure)}"`
      )
    );
  }
  const pickups = ["zero", "one", "exclude"] as const;
  if (!pickups.includes(policy.pickupNumbering)) {
    diagnostics.push(
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_BAR_NUMBER_POLICY_INVALID,
        "error",
        `Invalid pickupNumbering "${String(policy.pickupNumbering)}"`
      )
    );
  }
  return diagnostics;
}

export function validateNavigationKind(
  kind: string
): kind is NavigationMarkKind {
  return (CANONICAL_NAVIGATION_KINDS as readonly string[]).includes(kind);
}

export function findDuplicateUniqueNavigation(
  events: readonly NavigationMarkEvent[],
  kind: NavigationMarkKind,
  excludeId?: string
): NavigationMarkEvent | undefined {
  if (!UNIQUE_NAVIGATION_KINDS.has(kind)) return undefined;
  return events.find(
    (e) => e.kind === kind && (!excludeId || e.id !== excludeId)
  );
}
