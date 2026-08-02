import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import type { SystemStaffLayout } from "@/lib/engraving/engravingLayoutTypes";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import { Stave } from "vexflow";
import {
  createOrchestralStave,
  drawStaffLabel,
} from "@/lib/engraving/vexflow/vexflowStaffRenderer";
import {
  drawMeasureNotesOnStave,
  formatWidthForStave,
} from "@/lib/engraving/vexflow/vexflowMeasureRenderer";
import {
  drawGroupConnectors,
  drawSystemBarlines,
  validateSystemConnectors,
} from "@/lib/engraving/vexflow/vexflowConnectorRenderer";
import {
  measureOrderIndex,
  resolveEffectiveScoreEventsForMeasure,
} from "@/lib/engraving/vexflow/vexflowScoreEventRenderer";
import { resolveMeasureColumnChangeFlags } from "@/lib/engraving/measureStartModifiers";
import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import {
  computeSystemVerticalLayout,
  ORCHESTRAL_STAVE_LINE_SPAN,
  type PageViewGeometry,
} from "@/lib/engraving/pageViewLayout";
import {
  computeStaffLabelAnchors,
  staffCenterFromRenderedStave,
  validateLabelAnchorAlignment,
  type StaffLabelAnchor,
} from "@/lib/engraving/staffLabelAnchor";

export type OrchestralSystemPlan = {
  systemIndex: number;
  measureIndices: number[];
  isFirstSystemOnPage: boolean;
  isFirstSystemInScore: boolean;
};

type PreparedStaffStaves = {
  staffLayout: SystemStaffLayout["staves"][number];
  staves: Stave[];
};

/**
 * Refine label centers from first-column VexFlow stave line bounds so labels
 * track inked staff lines, not only layout-estimated stave tops.
 */
export function refineLabelAnchorsFromStaves(
  anchors: StaffLabelAnchor[],
  staffYs: number[],
  firstColumnByIndex: Map<number, Stave>,
  staves: SystemStaffLayout["staves"]
): StaffLabelAnchor[] {
  return anchors.map((anchor) => {
    const topY = staffYs[anchor.systemStaffIndex] ?? 0;
    const stave = firstColumnByIndex.get(anchor.systemStaffIndex);
    const staff = staves.find((entry) => entry.systemStaffIndex === anchor.systemStaffIndex);
    const singleCenter = staffCenterFromRenderedStave(stave, topY);

    if (
      staff?.isPairedStaff &&
      staff.isFirstStaffOfInstrument &&
      staff.pairedStaffId &&
      anchor.drawLabel
    ) {
      const paired = staves.find((entry) => entry.staffId === staff.pairedStaffId);
      const pairedTop =
        paired !== undefined ? staffYs[paired.systemStaffIndex] ?? topY : topY;
      const pairedStave =
        paired !== undefined
          ? firstColumnByIndex.get(paired.systemStaffIndex)
          : undefined;
      const pairCenter =
        (staffCenterFromRenderedStave(stave, topY) +
          staffCenterFromRenderedStave(pairedStave, pairedTop)) /
        2;
      const clipTop = Math.min(
        stave?.getYForLine?.(0) ?? topY,
        topY
      ) - 4;
      const clipBottom =
        (pairedStave?.getYForLine?.(4) ?? pairedTop + ORCHESTRAL_STAVE_LINE_SPAN) + 4;
      return {
        ...anchor,
        centerY: pairCenter,
        clipTop,
        clipHeight: Math.max(ORCHESTRAL_STAVE_LINE_SPAN + 8, clipBottom - clipTop),
      };
    }

    const clipTop = (stave?.getYForLine?.(0) ?? topY) - 4;
    const clipBottom =
      (stave?.getYForLine?.(4) ?? topY + ORCHESTRAL_STAVE_LINE_SPAN) + 4;
    return {
      ...anchor,
      centerY: singleCenter,
      clipTop,
      clipHeight: Math.max(ORCHESTRAL_STAVE_LINE_SPAN + 8, clipBottom - clipTop),
    };
  });
}

export function renderOrchestralSystem(input: {
  plan: OrchestralSystemPlan;
  systemLayout: SystemStaffLayout;
  renderEvents: RenderScoreEvent[];
  documentMeasures: MeasureDefinition[];
  notesByStaff: Map<StaffId, Note[]>;
  timeSignature: string;
  ctx: ReturnType<import("vexflow").Renderer["getContext"]>;
  yStart: number;
  geometry: PageViewGeometry;
  /** Canonical articulations — Full Score is read-only display. */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState | null;
  /** Canonical performance marks (pedals) — Full Score read-only display. */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
  /** Measure id → order for dynamic anchors. */
  measureOrderById?: ReadonlyMap<string, number>;
  /** Concert vs written pitch display. */
  pitchDisplayMode?: "concert" | "written" | "transposed";
}): {
  height: number;
  staffYs: number[];
  eventGeometry: NonNullable<
    import("@/lib/engraving/vexflow/orchestralSystemArtifact").OrchestralSystemArtifact["eventGeometry"]
  >;
  diagnostic: OrchestralRenderDiagnostic | null;
} {
  const connectorError = validateSystemConnectors(input.systemLayout);
  if (connectorError) {
    return {
      height: 0,
      staffYs: [],
      eventGeometry: [],
      diagnostic: createOrchestralDiagnostic("INVALID_GROUP_CONNECTOR", connectorError),
    };
  }

  const vertical = computeSystemVerticalLayout(input.systemLayout.staves, input.yStart);
  const eventGeometry: Array<
    NonNullable<
      import("@/lib/engraving/vexflow/orchestralSystemArtifact").OrchestralSystemArtifact["eventGeometry"]
    >[number]
  > = [];
  let labelAnchors = computeStaffLabelAnchors(input.systemLayout.staves, vertical.staffYs);

  const prepared: PreparedStaffStaves[] = [];
  const firstColumnByIndex = new Map<number, Stave>();
  const lastColumnByIndex = new Map<number, Stave>();
  const measureCount = input.plan.measureIndices.length;
  const measureWidths =
    input.geometry.measureWidths.length === measureCount
      ? input.geometry.measureWidths
      : Array.from(
          { length: measureCount },
          () => input.geometry.availableStaffWidth / Math.max(1, measureCount)
        );

  // Resolve canonical key/time once for the system-start measure so every staff
  // restates the same global attributes (with document time / C-key fallbacks).
  const systemStartMeasureIndex = input.plan.measureIndices[0] ?? 0;
  const systemStartOrder = measureOrderIndex(
    input.documentMeasures,
    systemStartMeasureIndex
  );
  const systemStartGlobals = resolveEffectiveScoreEventsForMeasure(
    input.renderEvents,
    systemStartOrder,
    input.documentMeasures
  );
  const fallbackKeySignature = systemStartGlobals.keySignature ?? "C";
  const fallbackTimeSignature =
    systemStartGlobals.timeSignature ?? input.timeSignature;

  // 1) Create all staves (no draw yet) so beg-modifiers can be formatted first.
  for (const staffLayout of input.systemLayout.staves) {
    const y = vertical.staffYs[staffLayout.systemStaffIndex] ?? input.yStart;
    const staves: Stave[] = [];
    let x = input.geometry.staffStartX;
    for (let col = 0; col < measureCount; col++) {
      const measureIndex = input.plan.measureIndices[col]!;
      const width = measureWidths[col] ?? input.geometry.measureWidth;
      const measureOrder = measureOrderIndex(input.documentMeasures, measureIndex);
      const effectiveEvents = resolveEffectiveScoreEventsForMeasure(
        input.renderEvents,
        measureOrder,
        input.documentMeasures,
        staffLayout.staffId
      );

      const isSystemInitial = col === 0;
      const changeFlags = resolveMeasureColumnChangeFlags({
        measureOrderIndex: measureOrder,
        documentMeasures: input.documentMeasures,
        renderEvents: input.renderEvents,
        staffId: staffLayout.staffId,
      });
      const { stave, attributes } = createOrchestralStave({
        x,
        y,
        width,
        staffLayout,
        effectiveEvents,
        systemStart: input.plan.isFirstSystemInScore && isSystemInitial,
        lineStart: isSystemInitial && !input.plan.isFirstSystemInScore,
        fallbackKeySignature,
        fallbackTimeSignature,
        clefChanged: changeFlags.clefChanged,
        keyChanged: changeFlags.keyChanged,
        timeChanged: changeFlags.timeChanged,
        pitchDisplayMode: input.pitchDisplayMode ?? "concert",
      });

      if (isSystemInitial && attributes.missing.length > 0) {
        for (const missing of attributes.missing) {
          // Intentional key suppression is never reported as SIGNATURE_MISSING.
          if (
            missing === "keySignature" &&
            attributes.keyDiagnostic === "suppressed"
          ) {
            continue;
          }
          const code =
            missing === "clef"
              ? "SYSTEM_START_CLEF_MISSING"
              : missing === "keySignature" || missing === "timeSignature"
                ? "SYSTEM_START_SIGNATURE_MISSING"
                : "SYSTEM_START_ATTRIBUTE_MISMATCH";
          logOrchestralDiagnostic(
            createOrchestralDiagnostic(
              code,
              `System-start ${missing} missing on staff ${staffLayout.staffId}`,
              [
                `systemIndex=${input.plan.systemIndex}`,
                `measureIndex=${measureIndex}`,
                `staffId=${staffLayout.staffId}`,
                `reason=missing`,
                `keyDiagnostic=${attributes.keyDiagnostic}`,
              ],
              {
                category: "layout",
                staffId: staffLayout.staffId,
                systemIndex: input.plan.systemIndex,
                measureIndex,
              }
            )
          );
        }
      }
      if (
        isSystemInitial &&
        attributes.keyDiagnostic === "suppressed" &&
        attributes.suppressed.includes("keySignature")
      ) {
        logOrchestralDiagnostic(
          createOrchestralDiagnostic(
            "SYSTEM_START_KEY_SIGNATURE_SUPPRESSED",
            `System-start key signature intentionally omitted for percussion staff ${staffLayout.staffId}`,
            [
              `systemIndex=${input.plan.systemIndex}`,
              `measureIndex=${measureIndex}`,
              `staffId=${staffLayout.staffId}`,
              `clef=${staffLayout.clef}`,
              `role=${staffLayout.role}`,
              `family=${staffLayout.family}`,
              `reason=policy_suppress`,
              `keyDiagnostic=${attributes.keyDiagnostic}`,
            ],
            {
              category: "layout",
              staffId: staffLayout.staffId,
              systemIndex: input.plan.systemIndex,
              measureIndex,
            }
          )
        );
      }

      staves.push(stave);
      if (col === 0) {
        firstColumnByIndex.set(staffLayout.systemStaffIndex, stave);
      }
      if (col === measureCount - 1) {
        lastColumnByIndex.set(staffLayout.systemStaffIndex, stave);
      }
      x += width;
    }
    prepared.push({ staffLayout, staves });
  }

  // 2) Align beg modifiers across the first column BEFORE drawing (ScoreViewer pattern).
  const firstColumnStaves = prepared.map((entry) => entry.staves[0]).filter(Boolean) as Stave[];
  if (firstColumnStaves.length > 1) {
    Stave.formatBegModifiers(firstColumnStaves);
  }
  const alignedX =
    firstColumnStaves.length > 0
      ? Math.max(...firstColumnStaves.map((stave) => stave.getNoteStartX()))
      : undefined;

  for (const entry of prepared) {
    for (let col = 0; col < entry.staves.length; col++) {
      const stave = entry.staves[col];
      if (!stave) continue;
      if (col === 0 && alignedX !== undefined) {
        stave.setNoteStartX(alignedX);
      }
    }
  }

  // 3) Refine label anchors from rendered first-column stave geometry, then draw labels.
  labelAnchors = refineLabelAnchorsFromStaves(
    labelAnchors,
    vertical.staffYs,
    firstColumnByIndex,
    input.systemLayout.staves
  );
  const labelAlignment = validateLabelAnchorAlignment(labelAnchors, vertical.staffYs);
  if (!labelAlignment.ok) {
    logOrchestralDiagnostic(
      createOrchestralDiagnostic(
        "LABEL_VERTICAL_ALIGNMENT_INVALID",
        "Instrument label anchors are outside expected staff bounds",
        labelAlignment.details,
        {
          category: "layout",
          systemIndex: input.plan.systemIndex,
        }
      )
    );
  }

  for (const staffLayout of input.systemLayout.staves) {
    const anchor = labelAnchors.find(
      (entry) => entry.systemStaffIndex === staffLayout.systemStaffIndex
    );
    if (anchor) {
      drawStaffLabel(
        input.ctx,
        input.geometry.labelX,
        staffLayout.label,
        anchor,
        input.geometry.labelColumnWidth
      );
    }
  }

  // 4) Draw staves only after beg-modifier formatting.
  for (const entry of prepared) {
    for (const stave of entry.staves) {
      stave.setContext(input.ctx).draw();
    }
  }

  drawGroupConnectors(firstColumnByIndex, input.systemLayout.connectors, input.ctx);
  drawSystemBarlines(firstColumnByIndex, lastColumnByIndex, input.systemLayout.groupBarlineSpans, input.ctx);

  for (const entry of prepared) {
    for (let col = 0; col < input.plan.measureIndices.length; col++) {
      const measureIndex = input.plan.measureIndices[col]!;
      const stave = entry.staves[col];
      if (!stave) continue;
      const notes = input.notesByStaff.get(entry.staffLayout.staffId) ?? [];
      const diagnostic = drawMeasureNotesOnStave({
        notes,
        measureIndex,
        timeSignature: input.timeSignature,
        clef: entry.staffLayout.clef,
        stave,
        ctx: input.ctx,
        formatWidth: formatWidthForStave(stave),
        expressiveMarks: input.expressiveMarks,
        performanceMarks: input.performanceMarks,
        staffId: entry.staffLayout.staffId,
        measureOrderById: input.measureOrderById,
        pitchDisplayMode: input.pitchDisplayMode ?? "concert",
        transposition: entry.staffLayout.transposition,
        onEventGeometry: (records) => {
          const measureId =
            input.documentMeasures.find(
              (measure) => measure.order === measureIndex
            )?.id ??
            `m${measureIndex}`;
          for (const record of records) {
            eventGeometry.push({
              ...record,
              noteIds: [...record.noteIds],
              instrumentId: String(entry.staffLayout.instrumentId),
              staffId: String(entry.staffLayout.staffId),
              measureId: String(measureId),
            });
          }
        },
      });
      if (diagnostic) {
        return {
          height: vertical.systemHeight,
          staffYs: vertical.staffYs,
          eventGeometry,
          diagnostic,
        };
      }
    }
  }

  return {
    height: vertical.systemHeight,
    staffYs: vertical.staffYs,
    eventGeometry,
    diagnostic: null,
  };
}

export function buildSystemLayoutForPlan(
  systemIndex: number,
  renderStaves: RenderStaff[],
  groups: Parameters<typeof buildSystemStaffLayout>[0]["groups"]
): SystemStaffLayout {
  return buildSystemStaffLayout({
    systemIndex,
    renderStaves,
    groups,
  });
}
