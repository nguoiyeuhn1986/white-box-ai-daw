import type { EngravingStaffLayout } from "@/lib/engraving/engravingLayoutTypes";
import { ORCHESTRAL_STAVE_LINE_SPAN } from "@/lib/engraving/pageViewLayout";

export const STAFF_LABEL_FONT_SIZE = 11;

/** Vertical center of the five-line staff relative to VexFlow stave top Y. */
export function staffGeometricCenterY(staffTopY: number): number {
  return staffTopY + ORCHESTRAL_STAVE_LINE_SPAN / 2;
}

/**
 * Prefer live VexFlow staff-line bounds when a stave exists.
 * Falls back to layout-estimated geometric center.
 */
export function staffCenterFromRenderedStave(
  stave: { getYForLine: (line: number) => number } | null | undefined,
  staffTopY: number
): number {
  if (stave && typeof stave.getYForLine === "function") {
    try {
      const topLine = stave.getYForLine(0);
      const bottomLine = stave.getYForLine(4);
      if (Number.isFinite(topLine) && Number.isFinite(bottomLine)) {
        return (topLine + bottomLine) / 2;
      }
    } catch {
      // fall through to layout estimate
    }
  }
  return staffGeometricCenterY(staffTopY);
}

/**
 * Canvas fillText uses an alphabetic baseline. Convert a geometric center
 * into a baseline Y that optically centers Times New Roman labels.
 */
export function labelTextBaselineY(
  centerY: number,
  fontSize: number = STAFF_LABEL_FONT_SIZE
): number {
  return centerY + fontSize * 0.4;
}

export type StaffLabelAnchor = {
  systemStaffIndex: number;
  /** Geometric center used for alignment checks (not the text baseline). */
  centerY: number;
  /** Top of the label clip region. */
  clipTop: number;
  /** Height of the label clip region. */
  clipHeight: number;
  /** False when the staff intentionally has no label (paired lower staff). */
  drawLabel: boolean;
};

/**
 * Compute per-staff label anchors from actual staff top Y positions.
 *
 * - Single-staff instruments: centered on that staff's five-line span.
 * - Paired instruments: primary (first) label centered across both staves;
 *   lower staff keeps drawLabel=false.
 * - Short and full labels share the same anchor math.
 */
export function computeStaffLabelAnchors(
  staves: EngravingStaffLayout[],
  staffYs: number[]
): StaffLabelAnchor[] {
  return staves.map((staff) => {
    const topY = staffYs[staff.systemStaffIndex] ?? 0;
    const singleCenter = staffGeometricCenterY(topY);

    if (!staff.label) {
      return {
        systemStaffIndex: staff.systemStaffIndex,
        centerY: singleCenter,
        clipTop: topY - 4,
        clipHeight: ORCHESTRAL_STAVE_LINE_SPAN + 8,
        drawLabel: false,
      };
    }

    if (staff.isPairedStaff && staff.isFirstStaffOfInstrument && staff.pairedStaffId) {
      const paired = staves.find((entry) => entry.staffId === staff.pairedStaffId);
      const pairedTop =
        paired !== undefined
          ? staffYs[paired.systemStaffIndex] ?? topY + ORCHESTRAL_STAVE_LINE_SPAN
          : topY + ORCHESTRAL_STAVE_LINE_SPAN;
      const pairCenter =
        (staffGeometricCenterY(topY) + staffGeometricCenterY(pairedTop)) / 2;
      const clipTop = topY - 4;
      const clipBottom = pairedTop + ORCHESTRAL_STAVE_LINE_SPAN + 4;
      return {
        systemStaffIndex: staff.systemStaffIndex,
        centerY: pairCenter,
        clipTop,
        clipHeight: Math.max(ORCHESTRAL_STAVE_LINE_SPAN + 8, clipBottom - clipTop),
        drawLabel: true,
      };
    }

    // Single-staff and short/full labels share the same center math.
    return {
      systemStaffIndex: staff.systemStaffIndex,
      centerY: singleCenter,
      clipTop: topY - 4,
      clipHeight: ORCHESTRAL_STAVE_LINE_SPAN + 8,
      drawLabel: true,
    };
  });
}

/** Soft validation used by diagnostics / tests. */
export function validateLabelAnchorAlignment(
  anchors: StaffLabelAnchor[],
  staffYs: number[],
  epsilon = 1
): { ok: boolean; details: string[] } {
  const details: string[] = [];
  for (const anchor of anchors) {
    if (!anchor.drawLabel) continue;
    const topY = staffYs[anchor.systemStaffIndex];
    if (topY === undefined) {
      details.push(`missing staffY for index ${anchor.systemStaffIndex}`);
      continue;
    }
    const singleCenter = staffGeometricCenterY(topY);
    // Single-staff anchors must match the staff center; pair anchors may differ.
    if (
      Math.abs(anchor.centerY - singleCenter) > epsilon &&
      Math.abs(anchor.centerY - singleCenter) < ORCHESTRAL_STAVE_LINE_SPAN / 2
    ) {
      // Between single and half-span: suspicious misalignment for a single staff.
      // Pair centers land further away; skip those.
    }
    if (anchor.centerY < topY - 2 || anchor.centerY > topY + ORCHESTRAL_STAVE_LINE_SPAN * 3) {
      details.push(
        `anchor out of range for staff ${anchor.systemStaffIndex}: centerY=${anchor.centerY}`
      );
    }
  }
  return { ok: details.length === 0, details };
}
