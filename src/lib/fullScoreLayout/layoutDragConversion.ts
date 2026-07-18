/**
 * Phase 3J.9 — Pixel drag → canonical unit conversion (preview vs commit).
 * Persisted directives never store pixels.
 */

import type { EngravingUnit } from "@/lib/engravingLayoutEditing";

/**
 * Convert a temporary pixel drag delta into canonical staff-space units.
 * Pointer-move previews must not create history; commit uses this once.
 */
export function convertPixelDragDeltaToStaffSpace(input: {
  deltaPixels: number;
  staffSpacePixels: number;
}): EngravingUnit {
  const ss =
    Number.isFinite(input.staffSpacePixels) && input.staffSpacePixels > 0
      ? input.staffSpacePixels
      : 1;
  const value = input.deltaPixels / ss;
  return {
    unit: "staffSpace",
    value: Number.isFinite(value) ? value : 0,
  };
}

export function convertPixelDragDeltaToMillimeters(input: {
  deltaPixels: number;
  millimetersPerPixel: number;
}): EngravingUnit {
  const mpp =
    Number.isFinite(input.millimetersPerPixel) &&
    input.millimetersPerPixel > 0
      ? input.millimetersPerPixel
      : 1;
  const value = input.deltaPixels * mpp;
  return {
    unit: "millimeter",
    value: Number.isFinite(value) ? value : 0,
  };
}

export function assertNoPixelUnitPersisted(unit: EngravingUnit): boolean {
  return unit.unit === "staffSpace" || unit.unit === "millimeter";
}
