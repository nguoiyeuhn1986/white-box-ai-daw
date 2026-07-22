/**
 * Phase 7.4 — Physical unit conversion for PDF export.
 */

export const MM_PER_INCH = 25.4;
export const PDF_POINTS_PER_INCH = 72;

export function mmToPoints(mm: number): number {
  return (mm * PDF_POINTS_PER_INCH) / MM_PER_INCH;
}

export function pointsToMm(points: number): number {
  return (points * MM_PER_INCH) / PDF_POINTS_PER_INCH;
}

export function staffSpaceToPoints(staffSpace: number): number {
  return staffSpace * mmToPoints(1.2);
}
