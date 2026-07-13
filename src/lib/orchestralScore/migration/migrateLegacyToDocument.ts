import type {
  DerivedScorePosition,
  IntegrityFlags,
  LegacyGlobalGrid,
  NoteTimelineMigrationAuditEntry,
  TimelineMigrationAudit,
} from "@/types/legacyTimelineMigration";
import type {
  OrchestralScoreDocument,
  ProjectId,
} from "@/types/orchestralScore";
import { asNoteId, asProjectId } from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { PersistedScoreProject } from "@/types/persistedScoreProject";
import {
  hashLegacyScoreEvents,
  materializeScopedScoreEvents,
} from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import { contentHash, stableHash } from "@/lib/orchestralScore/id/hashIds";
import {
  backfillNoteIds,
  collectAllNotes,
  maxLegacyBeat,
} from "@/lib/orchestralScore/migration/backfillNoteIds";
import { migrateNoteTimelineEntry } from "@/lib/orchestralScore/migration/detectTimelineConflict";
import {
  buildEffectiveMeterMap,
  frozenLegacyGrid,
  maxEventMeasureIndex,
  migrateScoreEventTimeline,
} from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { buildMigrationTimeline, computeRequiredMeasureCount } from "@/lib/orchestralScore/timeline/buildTimeline";
import { buildInitialNoteRouting } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  buildIntegrityFlags,
  derivedPositionsFromAudit,
} from "@/lib/orchestralScore/validation/integrityCheck";
import { defaultLayoutFeatureFlags } from "@/lib/orchestralScore/featureFlags";
import { assertValidMigrationOutput } from "@/lib/orchestralScore/validation/validateMigration";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import {
  cloneCrossStaffPlacementState,
  emptyCrossStaffPlacementState,
} from "@/types/crossStaffPlacement";
import {
  cloneCrossStaffBeamState,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import {
  cloneTieRelationState,
  emptyTieRelationState,
} from "@/types/notationTie";
import {
  cloneSlurRelationState,
  emptySlurRelationState,
} from "@/types/notationSlur";
import {
  cloneTupletGroupState,
  emptyTupletGroupState,
} from "@/types/notationTuplet";
import {
  cloneBeamOverrideState,
  emptyBeamOverrideState,
} from "@/types/beamOverride";
import {
  cloneExpressiveMarkState,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import {
  clonePerformanceMarkState,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import type { VoiceRoutingState } from "@/lib/notation/voices/types";

export type MigrationInput = {
  tracks: Tracks;
  scoreEvents: ScoreEventsState;
  timeSignature: string;
  title?: string;
  composer?: string;
  projectId?: ProjectId;
};

export type MigrationOutput = {
  project: PersistedScoreProject;
  tracks: Tracks;
  derivedScorePositions: Record<string, DerivedScorePosition>;
  integrityFlags: IntegrityFlags;
};

function resolveProjectId(input: MigrationInput): ProjectId {
  if (input.projectId) return input.projectId;
  return asProjectId(stableHash("white-box-default-project", input.title ?? "Untitled"));
}

/** Preserve 2F.3 fields across remigration; default empty for legacy projects. */
function preservePhase2F3DocumentFields(
  existing?: Partial<PersistedScoreProject>
): Pick<
  OrchestralScoreDocument,
  "voiceRouting" | "crossStaffPlacements" | "crossStaffBeams"
> {
  const prior = existing?.orchestralDocument;
  const voiceRouting: VoiceRoutingState = prior?.voiceRouting
    ? {
        assignments: Object.fromEntries(
          Object.entries(prior.voiceRouting.assignments).map(([id, assignment]) => [
            id,
            { ...assignment },
          ])
        ),
      }
    : emptyVoiceRoutingState();
  return {
    voiceRouting,
    crossStaffPlacements: prior?.crossStaffPlacements
      ? cloneCrossStaffPlacementState(prior.crossStaffPlacements)
      : emptyCrossStaffPlacementState(),
    crossStaffBeams: prior?.crossStaffBeams
      ? cloneCrossStaffBeamState(prior.crossStaffBeams)
      : emptyCrossStaffBeamState(),
  };
}

/** Preserve 2F.4A relation maps across remigration; default empty for legacy projects. */
function preservePhase2F4DocumentFields(
  existing?: Partial<PersistedScoreProject>
): Pick<
  OrchestralScoreDocument,
  "ties" | "slurs" | "tuplets" | "beamOverrides"
> {
  const prior = existing?.orchestralDocument;
  return {
    ties: prior?.ties
      ? cloneTieRelationState(prior.ties)
      : emptyTieRelationState(),
    slurs: prior?.slurs
      ? cloneSlurRelationState(prior.slurs)
      : emptySlurRelationState(),
    tuplets: prior?.tuplets
      ? cloneTupletGroupState(prior.tuplets)
      : emptyTupletGroupState(),
    beamOverrides: prior?.beamOverrides
      ? cloneBeamOverrideState(prior.beamOverrides)
      : emptyBeamOverrideState(),
  };
}

/** Preserve 2F.5A expressive marks across remigration; default empty for legacy. */
function preservePhase2F5DocumentFields(
  existing?: Partial<PersistedScoreProject>
): Pick<OrchestralScoreDocument, "expressiveMarks"> {
  const prior = existing?.orchestralDocument;
  return {
    expressiveMarks: prior?.expressiveMarks
      ? cloneExpressiveMarkState(prior.expressiveMarks)
      : emptyExpressiveMarkState(),
  };
}

/** Preserve 2F.6A performance marks across remigration; default empty for legacy. */
function preservePhase2F6DocumentFields(
  existing?: Partial<PersistedScoreProject>
): Pick<OrchestralScoreDocument, "performanceMarks"> {
  const prior = existing?.orchestralDocument;
  return {
    performanceMarks: prior?.performanceMarks
      ? clonePerformanceMarkState(prior.performanceMarks)
      : emptyPerformanceMarkState(),
  };
}

export function migrateLegacyToPersistedProject(
  input: MigrationInput,
  existing?: Partial<PersistedScoreProject>
): MigrationOutput {
  const projectId = existing?.orchestralDocument?.id ?? resolveProjectId(input);

  if (
    existing?.orchestralDocument &&
    existing.timelineMigrationAudit &&
    existing.orchestralDocument.schemaVersion === 1 &&
    existing.timelineMigrationAudit.contentHash ===
      contentHash({
        tracks: input.tracks,
        scoreEvents: input.scoreEvents,
        timeSignature: input.timeSignature,
      })
  ) {
    const revision = hashLegacyScoreEvents(input.scoreEvents);
    const document =
      existing.orchestralDocument.scoreEventsRevision === revision
        ? existing.orchestralDocument
        : {
            ...existing.orchestralDocument,
            scoreEvents: materializeScopedScoreEvents(
              input.scoreEvents,
              existing.orchestralDocument.timeline,
              existing.orchestralDocument.staves[0]!.id
            ),
            scoreEventsRevision: revision,
          };

    const noteIdResult = backfillNoteIds(input.tracks, projectId);
    return assertValidMigrationOutput({
      project: {
        schemaVersion: 1,
        orchestralDocument: document,
        tracks: noteIdResult.tracks,
        scoreEvents: input.scoreEvents,
        measureChords: existing.measureChords ?? {},
        globalSettings: existing.globalSettings!,
        timeSignature: input.timeSignature,
        timelineMigrationAudit: existing.timelineMigrationAudit,
        derivedScorePositions: existing.derivedScorePositions,
        integrityFlags: existing.integrityFlags,
      },
      tracks: noteIdResult.tracks,
      derivedScorePositions: existing.derivedScorePositions ?? {},
      integrityFlags: existing.integrityFlags ?? buildIntegrityFlags({
        noteEntries: existing.timelineMigrationAudit.noteEntries,
        document,
        tracks: noteIdResult.tracks,
      }),
    });
  }

  const noteIdResult = backfillNoteIds(input.tracks, projectId);
  const tracks = noteIdResult.tracks;
  const grid: LegacyGlobalGrid = frozenLegacyGrid(input.timeSignature);

  const measureCount = computeRequiredMeasureCount({
    maxNoteBeat: maxLegacyBeat(tracks),
    measureBeats: grid.measureBeats,
    maxEventMeasureIndex: maxEventMeasureIndex(input.scoreEvents),
  });

  const timeline = buildMigrationTimeline(projectId, measureCount);
  const meterMap = buildEffectiveMeterMap(
    timeline,
    input.scoreEvents,
    input.timeSignature
  );

  const template = buildSymphonyStandardTemplate(projectId);
  const defaultStaff = template.staves[0]!.id;

  const noteEntries: NoteTimelineMigrationAuditEntry[] = [];
  for (const note of collectAllNotes(tracks)) {
    const entry = migrateNoteTimelineEntry({
      noteId: asNoteId(note.id),
      legacyTime: note.time,
      legacyDuration: note.duration,
      grid,
      timeline,
      meterMap,
    });
    noteEntries.push({
      noteId: asNoteId(note.id),
      legacyTime: note.time,
      legacyDuration: note.duration,
      derived: entry.derived,
      rhythmRationalization: entry.rhythmRationalization,
      conflict: entry.conflict ?? undefined,
    });
  }

  const eventEntries = migrateScoreEventTimeline(input.scoreEvents, timeline);
  const scoreEventsRevision = hashLegacyScoreEvents(input.scoreEvents);
  const phase2f3 = preservePhase2F3DocumentFields(existing);
  const phase2f4 = preservePhase2F4DocumentFields(existing);
  const phase2f5 = preservePhase2F5DocumentFields(existing);
  const phase2f6 = preservePhase2F6DocumentFields(existing);

  const draftDocument: OrchestralScoreDocument = {
    schemaVersion: 1,
    id: projectId,
    title: input.title ?? "Untitled Score",
    composer: input.composer,
    timeline,
    instruments: template.instruments,
    staves: template.staves,
    groups: template.groups,
    staffTrackMappings: template.mappings,
    layoutSettings: {
      hideEmptyStaves: true,
      showAllStaves: false,
      staffSpacing: 8,
      systemSpacing: 12,
      pageMargins: { top: 40, right: 40, bottom: 40, left: 40 },
      defaultView: "fullScore",
      scrollMode: "page",
      pitchDisplay: "concert",
      activeTemplateId: "symphonyStandard",
      ...defaultLayoutFeatureFlags(),
    },
    scoreEvents: materializeScopedScoreEvents(
      input.scoreEvents,
      timeline,
      defaultStaff
    ),
    scoreEventsRevision,
    noteRouting: buildInitialNoteRouting(tracks, {
      instruments: template.instruments,
      staves: template.staves,
      staffTrackMappings: template.mappings,
    }),
    voiceRouting: phase2f3.voiceRouting,
    crossStaffPlacements: phase2f3.crossStaffPlacements,
    crossStaffBeams: phase2f3.crossStaffBeams,
    ties: phase2f4.ties,
    slurs: phase2f4.slurs,
    tuplets: phase2f4.tuplets,
    beamOverrides: phase2f4.beamOverrides,
    expressiveMarks: phase2f5.expressiveMarks,
    performanceMarks: phase2f6.performanceMarks,
    retiredMeasureIds: [],
  };

  const contentFingerprint = contentHash({
    tracks,
    scoreEvents: input.scoreEvents,
    timeSignature: input.timeSignature,
  });

  const timelineMigrationAudit: TimelineMigrationAudit = {
    migrationVersion: 1,
    migratedAt: new Date().toISOString(),
    legacyGrid: grid,
    noteEntries,
    eventEntries,
    noteIdEntries: noteIdResult.audit,
    contentHash: contentFingerprint,
  };

  const derivedScorePositions = derivedPositionsFromAudit(timelineMigrationAudit);
  const integrityFlags = buildIntegrityFlags({
    noteEntries,
    document: draftDocument,
    tracks,
  });

  const project: PersistedScoreProject = {
    schemaVersion: 1,
    orchestralDocument: draftDocument,
    tracks,
    scoreEvents: input.scoreEvents,
    measureChords: existing?.measureChords ?? {},
    globalSettings: existing?.globalSettings ?? {
      tempo: 120,
      key: "C",
      density: 80,
      year: 2024,
      style: "symphonic",
    },
    timeSignature: input.timeSignature,
    timelineMigrationAudit,
    derivedScorePositions,
    integrityFlags,
  };

  return assertValidMigrationOutput({
    project,
    tracks,
    derivedScorePositions,
    integrityFlags,
  });
}
