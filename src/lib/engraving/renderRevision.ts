import type { Tracks } from "@/types/music";
import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import { computeTracksContentFingerprint } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type {
  OrchestralRenderOptions,
  OrchestralRenderProject,
} from "@/lib/engraving/orchestralRenderModel";
import { defaultIntegrityFlags } from "@/lib/engraving/orchestralRenderModel";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";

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

  return contentHash({
    kind: "orchestral-render-revision",
    projectId: document.id,
    schemaVersion: document.schemaVersion,
    timelineMeasureIds: document.timeline.measures.map((m) => m.id),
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
    routingFingerprint: document.noteRouting.contentFingerprint,
    routingAssignments: document.noteRouting.assignments,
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
