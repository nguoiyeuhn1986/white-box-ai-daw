import type { Tracks } from "@/types/music";
import type { IntegrityFlags } from "@/types/legacyTimelineMigration";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import type {ClefType,
  GroupId,
  InstrumentFamily,
  InstrumentId,
  MeasureId,
  NoteId,
  OrchestralScoreDocument,
  PartId,
  StaffId,
  TrackId,
  Transposition, InstrumentStaffRole} from "@/types/orchestralScore";
import type { InstrumentTranspositionSource } from "@/lib/orchestralScore/transposition/resolveInstrumentTransposition";
import { asNoteId } from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import type { OrchestralScoreFeatureFlags } from "@/lib/orchestralScore/featureFlags";
import { canUseOrchestralScoreRenderer } from "@/lib/engraving/renderEligibility";
import { resolveVisibleStaves } from "@/lib/engraving/visibleStaffResolver";
import { resolveRenderGroups } from "@/lib/engraving/renderGroupResolver";
import { resolveNotesForRender } from "@/lib/engraving/renderNoteResolver";
import { resolveScoreEventsForRender } from "@/lib/engraving/renderScoreEventResolver";
import { buildOrchestralRenderRevision } from "@/lib/engraving/renderRevision";
import {
  buildSystemEngravingMetaMaps,
  type SystemEngravingMetaMaps,
} from "@/lib/engraving/systemEngravingMeta";
import { normalizePitchMode } from "@/lib/orchestralScore/transposition/pitchMode";

export type RendererMode = "legacy" | "orchestral";

export type RenderEligibilityReason =
  | "FEATURE_FLAG_DISABLED"
  | "INVALID_DOCUMENT"
  | "INVALID_STAFF_MAPPING"
  | "MISSING_TIMELINE"
  | "TIMELINE_CONFLICT"
  | "TIMELINE_ERROR"
  | "UNSUPPORTED_PITCH_CONVENTION"
  | "NO_VISIBLE_STAVES";

export type RenderEligibility =
  | {
      eligible: true;
      warnings: RenderWarning[];
    }
  | {
      eligible: false;
      reason: RenderEligibilityReason;
      details: string[];
    };

export type RenderWarning =
  | "HIDDEN_EMPTY_STAVES"
  | "HEURISTIC_STAFF_ROUTING"
  | "APPROXIMATE_RHYTHM"
  | "LEGACY_COMPATIBILITY_LAYOUT";

export type RenderStaff = {
  staffId: StaffId;
  instrumentId: InstrumentId;
  trackId?: TrackId;
  displayName: string;
  shortName: string;
  family: InstrumentFamily;
  scoreOrder: number;
  staffIndex: number;
  clef: ClefType;
  visible: boolean;
  role: InstrumentStaffRole;
  noteIds: NoteId[];
  transposition: Transposition;
  transpositionSource: InstrumentTranspositionSource;
};

export type RenderGroup = {
  groupId: GroupId;
  name: string;
  type: "bracket" | "brace" | "none";
  staffIds: StaffId[];
  startStaffIndex: number;
  endStaffIndex: number;
};

export type RenderScoreEvent = {
  event: ScoreEvent;
  effectiveAtMeasureId: MeasureId;
  targetStaffId?: StaffId;
};

export type OrchestralRenderModel = {
  mode: "fullScore" | "selectedFamily" | "currentPart";
  pitchDisplay: "concert" | "written";
  timeline: ScoreTimeline;
  staves: RenderStaff[];
  groups: RenderGroup[];
  scoreEvents: RenderScoreEvent[];
  revision: string;
  warnings: RenderWarning[];
  /** Phase 2F.3G — voice / placement / beam maps for system content hashing. */
  systemEngravingMeta: SystemEngravingMetaMaps;
};

export type OrchestralRenderProject = {
  orchestralDocument?: OrchestralScoreDocument | null;
  tracks: Tracks;
  integrityFlags?: IntegrityFlags;
};

export type OrchestralRenderOptions = {
  mode?: OrchestralRenderModel["mode"];
  pitchDisplay?: "concert" | "written" | "transposed";
  selectedFamily?: InstrumentFamily;
  selectedInstrumentId?: InstrumentId;
  selectedPartId?: PartId;
};

export function defaultIntegrityFlags(
  flags?: IntegrityFlags
): IntegrityFlags {
  return flags ?? emptyIntegrityFlags();
}

export type ScoreRendererModeResolution = {
  mode: RendererMode;
  eligibility: RenderEligibility;
};

export type OrchestralRenderBuildResult =
  | {
      ok: true;
      model: OrchestralRenderModel;
      eligibility: Extract<RenderEligibility, { eligible: true }>;
    }
  | {
      ok: false;
      eligibility: Extract<RenderEligibility, { eligible: false }>;
    };

export function buildOrchestralRenderModel(
  project: OrchestralRenderProject,
  featureFlags: OrchestralScoreFeatureFlags,
  options: OrchestralRenderOptions = {}
): OrchestralRenderBuildResult {
  const eligibility = canUseOrchestralScoreRenderer(project, featureFlags, options);
  if (!eligibility.eligible) {
    return { ok: false, eligibility };
  }

  const document = project.orchestralDocument!;
  const mode = options.mode ?? document.layoutSettings.defaultView;
  const pitchDisplay = normalizePitchMode(
    options.pitchDisplay ?? document.layoutSettings.pitchDisplay
  );

  const staves = resolveVisibleStaves(document, project.tracks, {
    ...options,
    mode,
    pitchDisplay,
  });

  const notesByStaff = resolveNotesForRender(
    { orchestralDocument: document, tracks: project.tracks },
    staves
  );

  const stavesWithNotes = staves.map((staff) => ({
    ...staff,
    noteIds: (notesByStaff.get(staff.staffId) ?? []).map((note) => asNoteId(note.id)),
  }));

  const model: OrchestralRenderModel = {
    mode,
    pitchDisplay,
    timeline: document.timeline,
    staves: stavesWithNotes,
    groups: resolveRenderGroups(document, stavesWithNotes),
    scoreEvents: resolveScoreEventsForRender(document),
    revision: buildOrchestralRenderRevision(project, { ...options, mode, pitchDisplay }),
    warnings: eligibility.warnings,
    systemEngravingMeta: buildSystemEngravingMetaMaps(document),
  };

  return { ok: true, model, eligibility };
}

export function resolveScoreRendererMode(
  project: OrchestralRenderProject,
  featureFlags: OrchestralScoreFeatureFlags,
  options: OrchestralRenderOptions = {}
): ScoreRendererModeResolution {
  const eligibility = canUseOrchestralScoreRenderer(project, featureFlags, options);
  if (featureFlags.useOrchestralScoreRenderer && eligibility.eligible) {
    return { mode: "orchestral", eligibility };
  }
  return { mode: "legacy", eligibility };
}
