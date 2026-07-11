import type { EngravingStaffLayout, EngravingGroupConnector } from "@/lib/engraving/engravingLayoutTypes";
import type { InstrumentFamily } from "@/types/orchestralScore";

/** Letter-ish score page width used for orchestral Page View engraving. */
export const ORCHESTRAL_PAGE_WIDTH = 1100;
/** Minimum page height; actual height grows with staff count / systems. */
export const ORCHESTRAL_PAGE_MIN_HEIGHT = 1400;

/** Dedicated instrument-name column (labels must not enter notation). */
export const ORCHESTRAL_LABEL_COLUMN_WIDTH = 150;
/** Space reserved at the right of the label column for braces/brackets. */
export const ORCHESTRAL_BRACE_GUTTER = 18;

/** Vertical footprint of one staff slot (top-of-staff to next slot base). */
export const ORCHESTRAL_SINGLE_STAFF_HEIGHT = 52;
/** Extra gap between consecutive staves in the same family. */
export const ORCHESTRAL_INTER_STAFF_GAP = 16;
/** Extra gap when family changes between consecutive staves. */
export const ORCHESTRAL_GROUP_GAP = 28;
export const ORCHESTRAL_SYSTEM_TOP_PADDING = 32;
export const ORCHESTRAL_SYSTEM_BOTTOM_PADDING = 32;
export const ORCHESTRAL_SYSTEM_GAP = 56;

/** Approximate VexFlow 5-line staff height used for connector bottom bounds. */
export const ORCHESTRAL_STAVE_LINE_SPAN = 40;

export const ORCHESTRAL_DEFAULT_MARGINS = {
  top: 48,
  right: 48,
  bottom: 48,
  left: 48,
} as const;

export const MIN_AVAILABLE_SYSTEM_WIDTH = 480;
export const MIN_MEASURE_WIDTH = 220;
/** Minimum top-to-top distance between consecutive staves. */
export const MIN_STAFF_VERTICAL_DISTANCE =
  ORCHESTRAL_SINGLE_STAFF_HEIGHT + ORCHESTRAL_INTER_STAFF_GAP - 2;

export type PageMargins = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type PageViewGeometry = {
  pageWidth: number;
  pageHeight: number;
  margins: PageMargins;
  labelColumnWidth: number;
  systemX: number;
  labelX: number;
  staffStartX: number;
  staffEndX: number;
  systemWidth: number;
  availableStaffWidth: number;
  measureCountInSystem: number;
  measureWidths: number[];
  measureWidth: number;
};

export type SystemVerticalLayout = {
  staffYs: number[];
  systemHeight: number;
  systemTopPadding: number;
  systemBottomPadding: number;
  staffSlotPitch: number;
};

export type ConnectorBounds = {
  groupId: string;
  kind: EngravingGroupConnector["kind"];
  startSystemStaffIndex: number;
  endSystemStaffIndex: number;
  topY: number;
  bottomY: number;
};

export type LayoutDiagnosticCode =
  | "STAFF_VERTICAL_OVERLAP"
  | "LABEL_NOTATION_COLLISION"
  | "SYSTEM_WIDTH_TOO_SMALL"
  | "MEASURE_WIDTH_TOO_SMALL"
  | "CONNECTOR_BOUNDS_INVALID";

export type LayoutDiagnostic = {
  code: LayoutDiagnosticCode;
  message: string;
  details?: string[];
};

export function resolvePageMargins(margins?: Partial<PageMargins>): PageMargins {
  return {
    top: margins?.top ?? ORCHESTRAL_DEFAULT_MARGINS.top,
    right: margins?.right ?? ORCHESTRAL_DEFAULT_MARGINS.right,
    bottom: margins?.bottom ?? ORCHESTRAL_DEFAULT_MARGINS.bottom,
    left: margins?.left ?? ORCHESTRAL_DEFAULT_MARGINS.left,
  };
}

/**
 * Horizontal page geometry for one system.
 * availableSystemWidth = pageWidth - left - right - labelColumnWidth
 * staffX = systemX + labelColumnWidth
 */
export function computePageViewGeometry(input: {
  pageWidth?: number;
  pageHeight?: number;
  margins?: Partial<PageMargins>;
  labelColumnWidth?: number;
  measuresInSystem: number;
}): PageViewGeometry {
  const margins = resolvePageMargins(input.margins);
  const pageWidth = input.pageWidth ?? ORCHESTRAL_PAGE_WIDTH;
  const labelColumnWidth = input.labelColumnWidth ?? ORCHESTRAL_LABEL_COLUMN_WIDTH;
  const measuresInSystem = Math.max(1, input.measuresInSystem);

  const systemX = margins.left;
  const labelX = systemX;
  const staffStartX = systemX + labelColumnWidth;
  const availableStaffWidth = Math.max(
    0,
    pageWidth - margins.left - margins.right - labelColumnWidth
  );
  const measureWidth = availableStaffWidth / measuresInSystem;
  const measureWidths = Array.from({ length: measuresInSystem }, () => measureWidth);
  const staffEndX = staffStartX + availableStaffWidth;

  return {
    pageWidth,
    pageHeight: input.pageHeight ?? ORCHESTRAL_PAGE_MIN_HEIGHT,
    margins,
    labelColumnWidth,
    systemX,
    labelX,
    staffStartX,
    staffEndX,
    systemWidth: availableStaffWidth,
    availableStaffWidth,
    measureCountInSystem: measuresInSystem,
    measureWidths,
    measureWidth,
  };
}

function gapAfterStaff(
  current: EngravingStaffLayout,
  next: EngravingStaffLayout | undefined
): number {
  if (!next) return 0;
  const sameInstrument = current.instrumentId === next.instrumentId;
  const sameFamily = current.family === next.family;
  if (sameInstrument || sameFamily) {
    return ORCHESTRAL_INTER_STAFF_GAP;
  }
  return ORCHESTRAL_GROUP_GAP;
}

/**
 * Staff top Y positions and system height from staff count / family breaks.
 * Does not use UI zoom or tiny layoutSettings.staffSpacing values.
 */
export function computeSystemVerticalLayout(
  staves: EngravingStaffLayout[],
  yStart: number
): SystemVerticalLayout {
  const staffYs: number[] = [];
  let y = yStart + ORCHESTRAL_SYSTEM_TOP_PADDING;

  for (let i = 0; i < staves.length; i++) {
    staffYs.push(y);
    const current = staves[i]!;
    const next = staves[i + 1];
    if (next) {
      y += ORCHESTRAL_SINGLE_STAFF_HEIGHT + gapAfterStaff(current, next);
    }
  }

  // Height spans from system top through the last staff slot + bottom padding.
  const height =
    staves.length === 0
      ? ORCHESTRAL_SYSTEM_TOP_PADDING + ORCHESTRAL_SYSTEM_BOTTOM_PADDING
      : staffYs[staffYs.length - 1]! -
        yStart +
        ORCHESTRAL_SINGLE_STAFF_HEIGHT +
        ORCHESTRAL_SYSTEM_BOTTOM_PADDING;

  return {
    staffYs,
    systemHeight: height,
    systemTopPadding: ORCHESTRAL_SYSTEM_TOP_PADDING,
    systemBottomPadding: ORCHESTRAL_SYSTEM_BOTTOM_PADDING,
    staffSlotPitch: ORCHESTRAL_SINGLE_STAFF_HEIGHT + ORCHESTRAL_INTER_STAFF_GAP,
  };
}

/** Estimate system height for page planning without full staff layouts. */
export function estimateSystemHeight(staffCount: number, familyBreaks = 0): number {
  if (staffCount <= 0) {
    return ORCHESTRAL_SYSTEM_TOP_PADDING + ORCHESTRAL_SYSTEM_BOTTOM_PADDING;
  }
  const withinGaps = Math.max(0, staffCount - 1 - familyBreaks) * ORCHESTRAL_INTER_STAFF_GAP;
  const groupGaps = familyBreaks * ORCHESTRAL_GROUP_GAP;
  return (
    ORCHESTRAL_SYSTEM_TOP_PADDING +
    staffCount * ORCHESTRAL_SINGLE_STAFF_HEIGHT +
    withinGaps +
    groupGaps +
    ORCHESTRAL_SYSTEM_BOTTOM_PADDING
  );
}

export function countFamilyBreaks(families: InstrumentFamily[]): number {
  let breaks = 0;
  for (let i = 1; i < families.length; i++) {
    if (families[i] !== families[i - 1]) breaks += 1;
  }
  return breaks;
}

export function computeConnectorBounds(
  connectors: EngravingGroupConnector[],
  staffYs: number[]
): ConnectorBounds[] {
  return connectors.map((connector) => {
    const topY = staffYs[connector.startSystemStaffIndex] ?? NaN;
    const bottomBase = staffYs[connector.endSystemStaffIndex] ?? NaN;
    return {
      groupId: connector.groupId,
      kind: connector.kind,
      startSystemStaffIndex: connector.startSystemStaffIndex,
      endSystemStaffIndex: connector.endSystemStaffIndex,
      topY,
      bottomY: bottomBase + ORCHESTRAL_STAVE_LINE_SPAN,
    };
  });
}

/**
 * Formatter width = measure width minus left notation overhead (clef/key/time).
 * Prefer live stave note-start when available.
 */
export function notationFormatWidth(measureWidth: number, noteStartOffset: number): number {
  return Math.max(24, measureWidth - noteStartOffset - 8);
}

export function diagnosePageLayout(input: {
  geometry: PageViewGeometry;
  staffYs: number[];
  connectors: EngravingGroupConnector[];
  connectorBounds?: ConnectorBounds[];
}): LayoutDiagnostic[] {
  const diagnostics: LayoutDiagnostic[] = [];
  const { geometry, staffYs } = input;

  if (geometry.availableStaffWidth < MIN_AVAILABLE_SYSTEM_WIDTH) {
    diagnostics.push({
      code: "SYSTEM_WIDTH_TOO_SMALL",
      message: `Available staff width ${geometry.availableStaffWidth.toFixed(1)} < ${MIN_AVAILABLE_SYSTEM_WIDTH}`,
      details: [
        `pageWidth=${geometry.pageWidth}`,
        `labelColumnWidth=${geometry.labelColumnWidth}`,
      ],
    });
  }

  if (geometry.measureWidth < MIN_MEASURE_WIDTH) {
    diagnostics.push({
      code: "MEASURE_WIDTH_TOO_SMALL",
      message: `Measure width ${geometry.measureWidth.toFixed(1)} < ${MIN_MEASURE_WIDTH}`,
      details: [`measuresInSystem=${geometry.measureCountInSystem}`],
    });
  }

  // Labels occupy [systemX, staffStartX); notation (clefs) begins at staffStartX.
  const expectedStaffStart = geometry.systemX + geometry.labelColumnWidth;
  if (Math.abs(geometry.staffStartX - expectedStaffStart) > 0.5) {
    diagnostics.push({
      code: "LABEL_NOTATION_COLLISION",
      message: "staffStartX is not after the dedicated label column",
      details: [
        `staffStartX=${geometry.staffStartX}`,
        `expectedStaffStart=${expectedStaffStart}`,
      ],
    });
  }
  if (geometry.labelX >= geometry.staffStartX) {
    diagnostics.push({
      code: "LABEL_NOTATION_COLLISION",
      message: "Label X shares the notation region with clefs",
      details: [`labelX=${geometry.labelX}`, `staffStartX=${geometry.staffStartX}`],
    });
  }

  for (let i = 1; i < staffYs.length; i++) {
    const distance = staffYs[i]! - staffYs[i - 1]!;
    if (!(distance >= MIN_STAFF_VERTICAL_DISTANCE)) {
      diagnostics.push({
        code: "STAFF_VERTICAL_OVERLAP",
        message: `Staff ${i - 1}→${i} vertical distance ${distance.toFixed(1)} < ${MIN_STAFF_VERTICAL_DISTANCE}`,
      });
    }
    if (!(staffYs[i]! > staffYs[i - 1]!)) {
      diagnostics.push({
        code: "STAFF_VERTICAL_OVERLAP",
        message: `Staff Y positions are not strictly increasing at index ${i}`,
      });
    }
  }

  const bounds = input.connectorBounds ?? computeConnectorBounds(input.connectors, staffYs);
  for (const bound of bounds) {
    const invalid =
      !Number.isFinite(bound.topY) ||
      !Number.isFinite(bound.bottomY) ||
      bound.startSystemStaffIndex > bound.endSystemStaffIndex ||
      bound.topY >= bound.bottomY ||
      bound.startSystemStaffIndex < 0 ||
      bound.endSystemStaffIndex >= staffYs.length;
    if (invalid) {
      diagnostics.push({
        code: "CONNECTOR_BOUNDS_INVALID",
        message: `Connector ${bound.groupId} (${bound.kind}) has invalid bounds`,
        details: [
          `start=${bound.startSystemStaffIndex}`,
          `end=${bound.endSystemStaffIndex}`,
          `topY=${bound.topY}`,
          `bottomY=${bound.bottomY}`,
        ],
      });
    }
  }

  return diagnostics;
}
