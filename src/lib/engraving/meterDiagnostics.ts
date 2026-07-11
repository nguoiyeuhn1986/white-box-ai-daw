import {
  createOrchestralDiagnostic,
  logOrchestralDiagnostic,
  type OrchestralRenderDiagnosticCode,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";

/** Phase 2D.4 meter / modifier diagnostic codes (dev logging). */
export type MeterDiagnosticCode =
  | "METER_TOOLBAR_RENDER_MISMATCH"
  | "CANONICAL_METER_EVENT_MISSING"
  | "DUPLICATE_MEASURE_ZERO_METER_EVENT"
  | "TIMELINE_METER_NOT_SYNCHRONIZED"
  | "METER_CHANGE_LEGACY_GRID_CONFLICT"
  | "STALE_TIME_SIGNATURE_RENDER"
  | "MODIFIER_REPEATED_INSIDE_SYSTEM"
  | "SYSTEM_START_MODIFIER_MISSING";

const CODE_MAP: Record<MeterDiagnosticCode, OrchestralRenderDiagnosticCode> = {
  METER_TOOLBAR_RENDER_MISMATCH: "SYSTEM_START_ATTRIBUTE_MISMATCH",
  CANONICAL_METER_EVENT_MISSING: "INVALID_RENDER_MODEL",
  DUPLICATE_MEASURE_ZERO_METER_EVENT: "INVALID_RENDER_MODEL",
  TIMELINE_METER_NOT_SYNCHRONIZED: "SYSTEM_START_ATTRIBUTE_MISMATCH",
  METER_CHANGE_LEGACY_GRID_CONFLICT: "INVALID_RENDER_MODEL",
  STALE_TIME_SIGNATURE_RENDER: "STALE_VIEW_RENDER",
  MODIFIER_REPEATED_INSIDE_SYSTEM: "SYSTEM_START_ATTRIBUTE_MISMATCH",
  SYSTEM_START_MODIFIER_MISSING: "SYSTEM_START_SIGNATURE_MISSING",
};

export type MeterDiagnosticDetails = {
  uiMeter?: string;
  effectiveMeter?: string;
  renderedMeter?: string;
  measureId?: string;
  systemId?: string;
  columnIndex?: number;
  scoreEventsRevision?: string;
  renderRevision?: string;
  modifier?: "clef" | "keySignature" | "timeSignature";
};

/**
 * Development-only structured log for meter ↔ timeline ↔ renderer consistency.
 */
export function logMeterDiagnostic(
  code: MeterDiagnosticCode,
  message: string,
  details: MeterDiagnosticDetails = {}
): void {
  if (typeof process !== "undefined" && process.env.NODE_ENV === "production") {
    return;
  }

  const detailLines = Object.entries({
    phaseCode: code,
    uiMeter: details.uiMeter,
    effectiveMeter: details.effectiveMeter,
    renderedMeter: details.renderedMeter,
    measureId: details.measureId,
    systemId: details.systemId,
    columnIndex: details.columnIndex,
    scoreEventsRevision: details.scoreEventsRevision,
    renderRevision: details.renderRevision,
    modifier: details.modifier,
  })
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${String(v)}`);

  const diagnostic = createOrchestralDiagnostic(
    CODE_MAP[code],
    `[${code}] ${message}`,
    detailLines,
    {
      category: "layout",
      measureId: details.measureId,
      systemId: details.systemId,
      renderRevision: details.renderRevision,
      rendererContext: "scoreEditor",
    }
  );
  logOrchestralDiagnostic(diagnostic);
}

export function assertMeterUiMatchesRender(input: {
  uiMeter: string;
  effectiveMeter: string;
  renderedMeter: string;
  scoreEventsRevision?: string;
  renderRevision?: string;
}): void {
  if (
    input.uiMeter === input.effectiveMeter &&
    input.uiMeter === input.renderedMeter
  ) {
    return;
  }
  logMeterDiagnostic(
    "METER_TOOLBAR_RENDER_MISMATCH",
    "Toolbar meter / effective meter / rendered meter diverge",
    {
      uiMeter: input.uiMeter,
      effectiveMeter: input.effectiveMeter,
      renderedMeter: input.renderedMeter,
      scoreEventsRevision: input.scoreEventsRevision,
      renderRevision: input.renderRevision,
    }
  );
}

export function assertNoDuplicateMeasureZeroMeters(
  events: Array<{ id: string; position: { measureId: string } }>
): void {
  const atZero = events.filter((e) => e.position.measureId === "m0");
  if (atZero.length <= 1) return;
  logMeterDiagnostic(
    "DUPLICATE_MEASURE_ZERO_METER_EVENT",
    `Found ${atZero.length} measure-0 time-signature events`,
    {
      measureId: "m0",
      effectiveMeter: atZero.map((e) => e.id).join(","),
    }
  );
}

export function assertTimelineMeterSynchronized(input: {
  measureId: string;
  timelineMeter?: string;
  effectiveMeter: string;
  scoreEventsRevision?: string;
}): void {
  if (!input.timelineMeter) {
    logMeterDiagnostic(
      "TIMELINE_METER_NOT_SYNCHRONIZED",
      "MeasureDefinition.timeSignature missing after meter sync",
      {
        measureId: input.measureId,
        effectiveMeter: input.effectiveMeter,
        scoreEventsRevision: input.scoreEventsRevision,
      }
    );
    return;
  }
  if (input.timelineMeter !== input.effectiveMeter) {
    logMeterDiagnostic(
      "TIMELINE_METER_NOT_SYNCHRONIZED",
      "Timeline measure meter diverges from effective score meter",
      {
        measureId: input.measureId,
        effectiveMeter: input.effectiveMeter,
        renderedMeter: input.timelineMeter,
        scoreEventsRevision: input.scoreEventsRevision,
      }
    );
  }
}
