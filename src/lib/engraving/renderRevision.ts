import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import { computeTracksContentFingerprint } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type {
  OrchestralRenderOptions,
  OrchestralRenderProject,
} from "@/lib/engraving/orchestralRenderModel";
import { defaultIntegrityFlags } from "@/lib/engraving/orchestralRenderModel";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { effectiveScoreLevelFromDocument } from "@/lib/engraving/orchestralEffectiveScoreState";
import { timelineMeterHash } from "@/lib/engraving/canonicalMeter";

export function buildOrchestralRenderRevision(
  project: OrchestralRenderProject,
  options: OrchestralRenderOptions = {}
): string {
  const document = project.orchestralDocument;
  const flags = defaultIntegrityFlags(project.integrityFlags);

  if (!document) {
    return contentHash({
      kind: "orchestral-render-revision",
      hasDocument: false,
      tracksFingerprint: computeTracksContentFingerprint(project.tracks),
      options,
    });
  }

  const mode = options.mode ?? document.layoutSettings.defaultView;
  const pitchDisplay = options.pitchDisplay ?? document.layoutSettings.pitchDisplay;
  const visibleStaves = resolveVisibleStaves(document, project.tracks, options).map(
    (staff) => ({
      staffId: staff.staffId,
      instrumentId: staff.instrumentId,
      staffIndex: staff.staffIndex,
      noteIds: staff.noteIds,
    })
  );

  // Explicit measure-0 score-level snapshot so key/meter/tempo changes always
  // invalidate even if scoreEventsRevision hashing were to miss a field.
  const measureZeroScoreLevel = effectiveScoreLevelFromDocument(document);
  const meterHash = timelineMeterHash(document.timeline);

  return contentHash({
    kind: "orchestral-render-revision",
    projectId: document.id,
    schemaVersion: document.schemaVersion,
    timelineMeasureIds: document.timeline.measures.map((m) => m.id),
    timelineMeterHash: meterHash,
    layoutSettings: {
      hideEmptyStaves: document.layoutSettings.hideEmptyStaves,
      showAllStaves: document.layoutSettings.showAllStaves,
      defaultView: document.layoutSettings.defaultView,
      pitchDisplay: document.layoutSettings.pitchDisplay,
      activeTemplateId: document.layoutSettings.activeTemplateId,
    },
    staffIds: document.staves.map((s) => s.id),
    staffMappings: document.staffTrackMappings,
    groupIds: document.groups.map((g) => g.id),
    scoreEventsRevision: document.scoreEventsRevision,
    measureZeroScoreLevel,
    routingFingerprint: document.noteRouting.contentFingerprint,
    routingAssignments: document.noteRouting.assignments,
    voiceRoutingAssignments: document.voiceRouting?.assignments ?? {},
    crossStaffPlacements: document.crossStaffPlacements?.placements ?? {},
    crossStaffBeamGroups: document.crossStaffBeams?.groups ?? {},
    tracksFingerprint: computeTracksContentFingerprint(project.tracks),
    integrityFlags: {
      timelineConflictNoteIds: flags.timelineConflictNoteIds,
      timelineErrorNoteIds: flags.timelineErrorNoteIds,
      orphanNotes: flags.orphanNotes,
      orphanStaffMappings: flags.orphanStaffMappings,
    },
    view: {
      mode,
      pitchDisplay,
      selectedFamily: options.selectedFamily,
      selectedInstrumentId: options.selectedInstrumentId,
      selectedPartId: options.selectedPartId,
    },
    visibleStaves,
  });
}

export function inspectorStateRevision(input: {
  sidebarOpen?: boolean;
  inspectorFieldFocus?: string;
  aiPanelOpen?: boolean;
}): string {
  return contentHash(input);
}

export function revisionIgnoresInspectorState(
  project: OrchestralRenderProject,
  options: OrchestralRenderOptions,
  inspectorA: ReturnType<typeof inspectorStateRevision>,
  inspectorB: ReturnType<typeof inspectorStateRevision>
): boolean {
  if (inspectorA === inspectorB) {
    return true;
  }
  return (
    buildOrchestralRenderRevision(project, options) ===
    buildOrchestralRenderRevision(project, options)
  );
}
