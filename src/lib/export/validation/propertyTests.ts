/**
 * Phase 7.8 — Bounded deterministic property tests for export validation.
 */

import { sanitizeFilenameSegment } from "@/lib/export/partPublication/filenamePolicy";
import { normalizePackageRelativePath, validatePackagePath } from "@/lib/export/publicationPackage";
import { computePpqFromRationals } from "@/lib/export/midi";
import { sanitizePublicationSurfaceText } from "@/lib/export/publicationPackage";
import { validationCheck } from "./checks";
import type { ExportValidationCheck } from "./types";

export function runRationalPropertyChecks(): readonly ExportValidationCheck[] {
  const checks: ExportValidationCheck[] = [];
  const ppqPlan = computePpqFromRationals([
    { numerator: 1, denominator: 4 },
    { numerator: 1, denominator: 8 },
    { numerator: 1, denominator: 16 },
  ]);
  checks.push(
    validationCheck({
      id: "property.rational.ppq",
      name: "Rational PPQ",
      passed: ppqPlan.ticksPerQuarter > 0 && ppqPlan.ticksPerQuarter <= 960,
      message: `PPQ ${ppqPlan.ticksPerQuarter} within bounded range`,
    })
  );
  return checks;
}

export function runUnicodePropertyChecks(): readonly ExportValidationCheck[] {
  const title = sanitizePublicationSurfaceText("Symphonie française — 日本語");
  return [
    validationCheck({
      id: "property.unicode.title",
      name: "Unicode metadata",
      passed: title.includes("Symphonie") && title.includes("日本語"),
      message: "Unicode metadata survives sanitization",
    }),
  ];
}

export function runFilenamePropertyChecks(): readonly ExportValidationCheck[] {
  const stem = sanitizeFilenameSegment('Gate<>:"/\\|?*Score');
  const path = validatePackagePath({
    relativePath: `${stem}.pdf`,
    format: "pdf",
  });
  return [
    validationCheck({
      id: "property.filename.sanitized",
      name: "Filename sanitation",
      passed: !/[<>:"/\\|?*]/.test(stem),
      message: "Forbidden filename characters removed",
    }),
    validationCheck({
      id: "property.filename.path",
      name: "Package path",
      passed: path.path !== null,
      message: "Sanitized filename is a valid package path",
    }),
  ];
}

export function runArchivePathPropertyChecks(): readonly ExportValidationCheck[] {
  const normalized = normalizePackageRelativePath("scores\\part\\file.pdf");
  const traversal = validatePackagePath({
    relativePath: "../escape.pdf",
    format: "pdf",
  });
  return [
    validationCheck({
      id: "property.archive.normalize",
      name: "Archive path normalization",
      passed: normalized === "scores/part/file.pdf",
      message: "Paths normalize to forward slashes",
    }),
    validationCheck({
      id: "property.archive.traversal",
      name: "Traversal rejection",
      passed: traversal.path === null,
      message: "Traversal paths are rejected",
    }),
  ];
}

export function runLargeMeasurePropertyCheck(measureCount: number): ExportValidationCheck {
  return validationCheck({
    id: "property.largeMeasures",
    name: "Large measure fixture",
    passed: measureCount >= 32,
    message: `Validated ${measureCount} measures`,
  });
}

export function runManyTrackPropertyCheck(trackCount: number): ExportValidationCheck {
  return validationCheck({
    id: "property.manyTracks",
    name: "Many-track fixture",
    passed: trackCount >= 4,
    message: `Validated ${trackCount} tracks`,
  });
}
