/**
 * Phase 7.2 — Rational duration → MusicXML divisions (deterministic LCM policy).
 */

import type { Rational } from "@/types/scorePosition";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { rationalFromNumber } from "@/lib/orchestralScore/position/rational";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { MAX_MUSICXML_DIVISIONS } from "./xml/constants";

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

export function beatsToRational(beats: number): Rational | null {
  return rationalFromNumber(beats);
}

export type DivisionsPlan = {
  readonly divisions: number;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export function computeDivisionsFromRationals(
  durations: readonly Rational[]
): DivisionsPlan {
  const diagnostics: ExportDiagnostic[] = [];
  let divisions = 1;
  for (const raw of durations) {
    const d = normalizeRational(raw);
    if (d.numerator === 0) continue;
    divisions = lcm(divisions, d.denominator);
    if (divisions > MAX_MUSICXML_DIVISIONS) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MUSICXML_DIVISIONS_OVERFLOW,
          "error",
          `Least-common-multiple divisions ${divisions} exceed limit ${MAX_MUSICXML_DIVISIONS}`,
          []
        )
      );
      return { divisions, diagnostics };
    }
  }
  return { divisions: divisions || 1, diagnostics };
}

export type DurationEncoding = {
  readonly durationUnits: number;
  readonly type: string;
  readonly dots: number;
  readonly diagnostics: readonly ExportDiagnostic[];
};

const TYPE_BY_DENOM: Readonly<Record<number, string>> = Object.freeze({
  1: "whole",
  2: "half",
  4: "quarter",
  8: "eighth",
  16: "16th",
  32: "32nd",
  64: "64th",
});

function inferNoteType(durationUnits: number, divisions: number): string {
  const quarterUnits = divisions;
  const ratios = [
    { type: "whole", units: quarterUnits * 4 },
    { type: "half", units: quarterUnits * 2 },
    { type: "quarter", units: quarterUnits },
    { type: "eighth", units: quarterUnits / 2 },
    { type: "16th", units: quarterUnits / 4 },
    { type: "32nd", units: quarterUnits / 8 },
    { type: "64th", units: quarterUnits / 16 },
  ];
  for (const ratio of ratios) {
    if (Math.abs(durationUnits - ratio.units) < 1e-9) return ratio.type;
  }
  const beatRational = normalizeRational({
    numerator: durationUnits,
    denominator: divisions,
  });
  const mapped = TYPE_BY_DENOM[beatRational.denominator];
  return mapped ?? "quarter";
}

export function encodeBeatDuration(
  beats: Rational,
  divisions: number
): DurationEncoding {
  const diagnostics: ExportDiagnostic[] = [];
  const normalized = normalizeRational(beats);
  const durationUnits = (normalized.numerator * divisions) / normalized.denominator;
  if (!Number.isInteger(durationUnits) || durationUnits <= 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MUSICXML_DURATION_NOT_REPRESENTABLE,
        "error",
        `Duration ${normalized.numerator}/${normalized.denominator} beats is not representable at divisions ${divisions}`,
        []
      )
    );
    return {
      durationUnits: Math.max(1, Math.round(durationUnits)),
      type: "quarter",
      dots: 0,
      diagnostics,
    };
  }
  return {
    durationUnits,
    type: inferNoteType(durationUnits, divisions),
    dots: 0,
    diagnostics,
  };
}

export function collectBeatRationalsFromNumbers(
  beatValues: readonly number[]
): Rational[] {
  const rationals: Rational[] = [];
  for (const value of beatValues) {
    const rational = beatsToRational(value);
    if (rational) rationals.push(rational);
  }
  return rationals;
}
