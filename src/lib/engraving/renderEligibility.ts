import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { validateOrchestralDocumentStructure } from "@/lib/orchestralScore/validation/validateDocument";
import { transpositionForTemplateKey } from "@/lib/orchestralScore/transposition/presets";
import type {
  OrchestralRenderOptions,
  OrchestralRenderProject,
  RenderEligibility,
  RenderWarning,
} from "@/lib/engraving/orchestralRenderModel";
import { defaultIntegrityFlags } from "@/lib/engraving/orchestralRenderModel";
import type { OrchestralScoreFeatureFlags } from "@/lib/orchestralScore/featureFlags";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";

export function validateStaffTrackMappings(
  document: OrchestralScoreDocument
): { valid: boolean; details: string[] } {
  const details: string[] = [];

  for (const staff of document.staves) {
    const mapping = document.staffTrackMappings.find((m) => m.staffId === staff.id);
    if (!mapping) {
      details.push(`Missing staffTrackMapping for staff ${staff.id}`);
      continue;
    }
    if (mapping.instrumentId !== staff.instrumentId) {
      details.push(
        `Staff ${staff.id} mapping instrumentId ${mapping.instrumentId} does not match staff instrument ${staff.instrumentId}`
      );
    }
    if (!document.instruments.some((i) => i.id === mapping.instrumentId)) {
      details.push(`Mapping references missing instrument ${mapping.instrumentId}`);
    }
  }

  for (const mapping of document.staffTrackMappings) {
    if (!document.staves.some((s) => s.id === mapping.staffId)) {
      details.push(`Orphan staffTrackMapping for staff ${mapping.staffId}`);
    }
  }

  return { valid: details.length === 0, details };
}

export function verifyPitchDisplayConvention(
  document: OrchestralScoreDocument,
  visibleStaves: ReturnType<typeof resolveVisibleStaves>,
  pitchDisplay: "concert" | "transposed"
): { supported: boolean; details: string[] } {
  if (pitchDisplay === "concert") {
    return { supported: true, details: [] };
  }

  const details: string[] = [];
  for (const staff of visibleStaves) {
    const instrument = document.instruments.find((i) => i.id === staff.instrumentId);
    if (!instrument) continue;

    const expected = transpositionForTemplateKey(instrument.templateKey);
    const transposing =
      expected !== undefined &&
      (expected.chromaticSemitones !== 0 || expected.diatonicSteps !== 0);

    if (transposing && !instrument.transposition) {
      details.push(
        `Transposed display cannot verify written pitch for ${instrument.displayName}`
      );
    }
  }

  return { supported: details.length === 0, details };
}

export function collectRenderWarnings(
  project: OrchestralRenderProject,
  visibleStaves: ReturnType<typeof resolveVisibleStaves>,
  layoutHiddenEmpty: boolean
): RenderWarning[] {
  const warnings: RenderWarning[] = [];
  const flags = defaultIntegrityFlags(project.integrityFlags);
  const document = project.orchestralDocument;

  if (layoutHiddenEmpty) {
    warnings.push("HIDDEN_EMPTY_STAVES");
  }

  if (document) {
    const heuristicUsed = Object.values(document.noteRouting.assignments).some(
      (assignment) => assignment.origin === "heuristic"
    );
    if (heuristicUsed || flags.noteRoutingStale) {
      warnings.push("HEURISTIC_STAFF_ROUTING");
    }
  }

  if (flags.approximateRhythmNoteIds.length > 0) {
    warnings.push("APPROXIMATE_RHYTHM");
  }

  if (flags.meterGridDivergenceDetected || flags.timelineConflictNoteIds.length > 0) {
    warnings.push("LEGACY_COMPATIBILITY_LAYOUT");
  }

  return [...new Set(warnings)];
}

export function canUseOrchestralScoreRenderer(
  project: OrchestralRenderProject,
  featureFlags: OrchestralScoreFeatureFlags,
  options: OrchestralRenderOptions = {}
): RenderEligibility {
  if (!featureFlags.useOrchestralScoreRenderer) {
    return {
      eligible: false,
      reason: "FEATURE_FLAG_DISABLED",
      details: ["useOrchestralScoreRenderer is disabled"],
    };
  }

  const document = project.orchestralDocument;
  if (!document) {
    return {
      eligible: false,
      reason: "INVALID_DOCUMENT",
      details: ["Missing orchestralDocument"],
    };
  }

  const structural = validateOrchestralDocumentStructure(document);
  if (!structural.valid) {
    return {
      eligible: false,
      reason: "INVALID_DOCUMENT",
      details: structural.errors,
    };
  }

  if (!document.timeline?.measures?.length) {
    return {
      eligible: false,
      reason: "MISSING_TIMELINE",
      details: ["Timeline has no measures"],
    };
  }

  const mappingValidation = validateStaffTrackMappings(document);
  const flags = defaultIntegrityFlags(project.integrityFlags);
  if (!mappingValidation.valid || flags.orphanStaffMappings.length > 0) {
    return {
      eligible: false,
      reason: "INVALID_STAFF_MAPPING",
      details: [
        ...mappingValidation.details,
        ...flags.orphanStaffMappings.map((id) => `Orphan staff routing reference: ${id}`),
      ],
    };
  }

  if (flags.timelineErrorNoteIds.length > 0) {
    return {
      eligible: false,
      reason: "TIMELINE_ERROR",
      details: flags.timelineErrorNoteIds.map((id) => `Timeline error note: ${id}`),
    };
  }

  if (flags.timelineConflictNoteIds.length > 0) {
    return {
      eligible: false,
      reason: "TIMELINE_CONFLICT",
      details: flags.timelineConflictNoteIds.map((id) => `Timeline conflict note: ${id}`),
    };
  }

  const pitchDisplay =
    options.pitchDisplay ?? document.layoutSettings.pitchDisplay ?? "concert";

  const visibleStaves = resolveVisibleStaves(document, project.tracks, options);
  if (visibleStaves.length === 0) {
    return {
      eligible: false,
      reason: "NO_VISIBLE_STAVES",
      details: ["No staves remain visible for the requested view"],
    };
  }

  const pitchCheck = verifyPitchDisplayConvention(
    document,
    visibleStaves,
    pitchDisplay
  );
  if (!pitchCheck.supported) {
    return {
      eligible: false,
      reason: "UNSUPPORTED_PITCH_CONVENTION",
      details: pitchCheck.details,
    };
  }

  const warnings = collectRenderWarnings(
    project,
    visibleStaves,
    document.layoutSettings.hideEmptyStaves
  );

  return { eligible: true, warnings };
}
