/**
 * Phase 7.3 — Deterministic PPQ (ticks-per-quarter) resolution.
 */

import type { Rational } from "@/types/scorePosition";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { rationalFromNumber } from "@/lib/orchestralScore/position/rational";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";

export const DEFAULT_MIDI_PPQ = 480;
export const MAX_MIDI_PPQ = 1920;

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function lcm(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return Math.abs((a * b) / gcd(a, b));
}

export type PpqPlan = {
  readonly ticksPerQuarter: number;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export function beatsToRational(beats: number): Rational | null {
  return rationalFromNumber(beats);
}

export function computePpqFromRationals(
  values: readonly Rational[]
): PpqPlan {
  const diagnostics: ExportDiagnostic[] = [];
  let ppq = 1;
  for (const raw of values) {
    const value = normalizeRational(raw);
    if (value.numerator === 0) continue;
    ppq = lcm(ppq, value.denominator);
    if (ppq > MAX_MIDI_PPQ) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_PPQ_NOT_REPRESENTABLE,
          "error",
          `Least-common-multiple PPQ ${ppq} exceeds limit ${MAX_MIDI_PPQ}`,
          []
        )
      );
      return { ticksPerQuarter: ppq, diagnostics };
    }
  }
  const ticksPerQuarter = Math.max(DEFAULT_MIDI_PPQ, ppq || DEFAULT_MIDI_PPQ);
  if (ticksPerQuarter > MAX_MIDI_PPQ) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_PPQ_NOT_REPRESENTABLE,
        "error",
        `Resolved PPQ ${ticksPerQuarter} exceeds limit ${MAX_MIDI_PPQ}`,
        []
      )
    );
  }
  return { ticksPerQuarter, diagnostics };
}

export function beatRationalToTicks(
  beats: Rational,
  ticksPerQuarter: number
): { ticks: number; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const normalized = normalizeRational(beats);
  const ticks = (normalized.numerator * ticksPerQuarter) / normalized.denominator;
  if (!Number.isInteger(ticks) || ticks < 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_QUANTIZATION_REQUIRED,
        "error",
        `Beat value ${normalized.numerator}/${normalized.denominator} is not representable at PPQ ${ticksPerQuarter}`,
        []
      )
    );
    return { ticks: Math.max(0, Math.round(ticks)), diagnostics };
  }
  return { ticks, diagnostics };
}

export function beatNumberToTicks(
  beats: number,
  ticksPerQuarter: number
): { ticks: number; diagnostics: ExportDiagnostic[] } {
  const rational = beatsToRational(beats);
  if (!rational) {
    return {
      ticks: Math.max(0, Math.round(beats * ticksPerQuarter)),
      diagnostics: [
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MIDI_QUANTIZATION_REQUIRED,
          "warning",
          `Beat value ${beats} required float quantization`,
          []
        ),
      ],
    };
  }
  return beatRationalToTicks(rational, ticksPerQuarter);
}
