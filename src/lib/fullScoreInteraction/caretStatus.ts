/**
 * Phase 3B.5 — Accessible Full Score caret status (no internal IDs).
 */

import type { FullScoreCaretState } from "./types";
import type { FullScoreRangeUniverse } from "./rangeSelection";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

function titleCaseInstrument(idOrName: string): string {
  if (!idOrName) return "Instrument";
  // Prefer already human names; otherwise soft-format slug.
  if (/[A-Z]/.test(idOrName) || idOrName.includes(" ")) return idOrName;
  return idOrName
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function staffRoleLabel(
  role: string | undefined,
  displayName: string
): string {
  if (role === "upper") return "upper staff";
  if (role === "lower") return "lower staff";
  if (role === "percussion") return "percussion staff";
  // Single-staff instruments: omit redundant "staff" when name is enough.
  void displayName;
  return "staff";
}

function beatLabel(
  position: { numerator: number; denominator: number },
  measureBeats: number
): string {
  const p = normalizeRational(position);
  const beats = measureBeats > 0 ? measureBeats : 4;
  // position 0..1 across the measure → beat 1..beats (+ fraction).
  const beatFloat = (p.numerator / Math.max(1, p.denominator)) * beats + 1;
  const whole = Math.floor(beatFloat + 1e-9);
  const frac = beatFloat - whole;
  if (frac < 0.05) return String(Math.max(1, whole));
  if (frac < 0.3) return `${whole}+`;
  if (frac < 0.55) return `${whole}.5`;
  if (frac < 0.8) return `${whole}+`;
  return String(Math.min(beats, whole + 1));
}

function measureNumber(
  measureId: string,
  universe: FullScoreRangeUniverse
): number {
  const order =
    universe.measureOrderById instanceof Map
      ? universe.measureOrderById.get(String(measureId))
      : (universe.measureOrderById as Record<string, number>)[String(measureId)];
  if (typeof order === "number" && Number.isFinite(order)) return order + 1;
  const match = /(\d+)/.exec(String(measureId));
  if (match) return Number(match[1]) + (String(measureId).startsWith("m") ? 1 : 0);
  return 1;
}

/**
 * Example: “Piano, lower staff, measure 12, beat 3”
 */
export function formatFullScoreCaretStatus(
  caret: Readonly<FullScoreCaretState> | null | undefined,
  universe?: FullScoreRangeUniverse | null
): string | null {
  if (!caret || !caret.visible) return null;
  const topo = universe?.staffTopology.find(
    (entry) => String(entry.staffId) === String(caret.staffId)
  );
  const instrument = titleCaseInstrument(
    topo?.displayName ?? String(caret.instrumentId)
  );
  const staff = staffRoleLabel(topo?.role, instrument);
  const measure = measureNumber(String(caret.measureId), universe ?? {
    staffTopology: [],
    notes: [],
    measureOrderById: new Map(),
  });
  const beat = beatLabel(
    caret.position,
    universe?.measureBeats ?? 4
  );
  return `${instrument}, ${staff}, measure ${measure}, beat ${beat}`;
}
