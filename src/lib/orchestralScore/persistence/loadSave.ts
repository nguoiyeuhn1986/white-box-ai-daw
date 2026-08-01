import type { GlobalSettings, Tracks } from "@/types/music";
import { emptyTracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type {
  LegacyPersistedScore,
  PersistedScoreProject,
} from "@/types/persistedScoreProject";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type {
  DerivedScorePosition,
  IntegrityFlags,
} from "@/types/legacyTimelineMigration";
import { emptyIntegrityFlags } from "@/types/legacyTimelineMigration";
import { ensureScoreEventsMigrated } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { refreshDerivedOrchestralScoreEvents } from "@/lib/orchestralScore/sync/refreshDerivedOrchestralScoreEvents";
import { validateOrchestralDocument } from "@/lib/orchestralScore/validation/validateDocument";
import {
  MigrationValidationError,
  validatePersistedProject,
} from "@/lib/orchestralScore/validation/validateMigration";
import {
  backupCorruptPersistedPayload,
  logPersistedScoreRecoveryWarning,
} from "@/lib/orchestralScore/persistence/corruptPayloadRecovery";
import { cloneDocumentWithMaterializedScoreGroups } from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import { migrateOrchestralTopologyFields } from "@/lib/fullScoreTopology/migrateOrchestralTopology";
import { migrateEngravingLayoutFields } from "@/lib/fullScoreLayout/migrateEngravingLayoutPersistence";

export type LoadedPersistedProject = {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  tempoWord?: string;
  scoreEvents: ScoreEventsState;
  orchestralDocument: OrchestralScoreDocument | null;
  derivedScorePositions: Record<string, DerivedScorePosition>;
  integrityFlags: IntegrityFlags;
  timelineMigrationAudit: PersistedScoreProject["timelineMigrationAudit"];
};

const DEFAULT_SETTINGS: GlobalSettings = {
  tempo: 120,
  key: "C",
  density: 80,
  year: 2024,
  style: "symphonic",
};

export function parsePersistedScoreRaw(raw: string): LegacyPersistedScore | null {
  try {
    return JSON.parse(raw) as LegacyPersistedScore | PersistedScoreProject;
  } catch {
    return null;
  }
}

export function isPhase1PersistedProject(
  data: LegacyPersistedScore | PersistedScoreProject
): data is PersistedScoreProject {
  return (
    typeof data === "object" &&
    data !== null &&
    "schemaVersion" in data &&
    data.schemaVersion === 1
  );
}

function syncLoadedOrchestralDocument(
  orchestralDocument: OrchestralScoreDocument | null,
  scoreEvents: ScoreEventsState
): OrchestralScoreDocument | null {
  const synced = refreshDerivedOrchestralScoreEvents({
    orchestralDocument,
    scoreEvents,
  }).orchestralDocument;

  if (!synced) return null;
  return cloneDocumentWithMaterializedScoreGroups(
    migrateEngravingLayoutFields(migrateOrchestralTopologyFields(synced))
  );
}

/**
 * Phase 16.2 compatibility adapter. The schema-1 field is accepted on load,
 * but new saves omit it because renderer capability is runtime/UI policy, not
 * musical data. All other document fields are preserved byte-for-byte by this
 * shallow projection (nested canonical values are not rewritten).
 */
function stripDeprecatedRendererCapability(
  document: OrchestralScoreDocument
): OrchestralScoreDocument {
  const {
    useOrchestralScoreRenderer: _deprecated,
    ...persistedLayoutSettings
  } = document.layoutSettings;
  return { ...document, layoutSettings: persistedLayoutSettings };
}

function recoveryReason(error: unknown): string {
  if (error instanceof MigrationValidationError) {
    return error.errors.join("; ");
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Unknown persistence recovery failure";
}

function recoverFromCorruptRaw(
  raw: string,
  reason: string,
  defaults?: Partial<GlobalSettings>
): LoadedPersistedProject {
  backupCorruptPersistedPayload(raw, reason);
  logPersistedScoreRecoveryWarning(`Falling back to empty project: ${reason}`);
  return fallbackLoadedProject(defaults);
}

export function loadPersistedProject(
  raw: string | LegacyPersistedScore | PersistedScoreProject,
  defaults?: Partial<GlobalSettings>
): LoadedPersistedProject {
  if (typeof raw === "string") {
    const parsed = parsePersistedScoreRaw(raw);
    if (!parsed) {
      return recoverFromCorruptRaw(raw, "JSON parse failed", defaults);
    }

    try {
      return loadPersistedProjectFromData(parsed, defaults);
    } catch (error) {
      return recoverFromCorruptRaw(raw, recoveryReason(error), defaults);
    }
  }

  try {
    return loadPersistedProjectFromData(raw, defaults);
  } catch {
    return fallbackLoadedProject(defaults);
  }
}

function loadPersistedProjectFromData(
  data: LegacyPersistedScore | PersistedScoreProject,
  defaults?: Partial<GlobalSettings>
): LoadedPersistedProject {
  const tracks = data.tracks ?? emptyTracks();
  const globalSettings = { ...DEFAULT_SETTINGS, ...defaults, ...data.globalSettings };
  const timeSignature = data.timeSignature ?? "4/4";
  const scoreEvents = ensureScoreEventsMigrated(data.scoreEvents, {
    tempo: globalSettings.tempo,
    key: globalSettings.key,
    timeSignature,
  });

  if (isPhase1PersistedProject(data) && data.orchestralDocument) {
    const validation = validateOrchestralDocument(data.orchestralDocument);
    if (!validation.valid) {
      return migrateFromLegacyPayload({
        tracks,
        globalSettings,
        measureChords: data.measureChords ?? {},
        timeSignature,
        tempoWord: data.tempoWord,
        scoreEvents,
      });
    }

    const migrated = migrateLegacyToPersistedProject(
      { tracks, scoreEvents, timeSignature, title: data.orchestralDocument.title },
      data
    );

    const project = validatePersistedProject(migrated.project);
    if (!project.valid) {
      throw new MigrationValidationError(project.errors);
    }

    const orchestralDocument = syncLoadedOrchestralDocument(
      migrated.project.orchestralDocument ?? null,
      scoreEvents
    );

    return {
      tracks: migrated.tracks,
      globalSettings,
      measureChords: data.measureChords ?? {},
      timeSignature,
      tempoWord: data.tempoWord,
      scoreEvents,
      orchestralDocument,
      derivedScorePositions: migrated.derivedScorePositions,
      integrityFlags: migrated.integrityFlags,
      timelineMigrationAudit: migrated.project.timelineMigrationAudit,
    };
  }

  return migrateFromLegacyPayload({
    tracks,
    globalSettings,
    measureChords: data.measureChords ?? {},
    timeSignature,
    tempoWord: data.tempoWord,
    scoreEvents,
  });
}

function migrateFromLegacyPayload(input: {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  tempoWord?: string;
  scoreEvents: ScoreEventsState;
}): LoadedPersistedProject {
  const migrated = migrateLegacyToPersistedProject({
    tracks: input.tracks,
    scoreEvents: input.scoreEvents,
    timeSignature: input.timeSignature,
  });

  const projectValidation = validatePersistedProject(migrated.project);
  if (!projectValidation.valid) {
    throw new MigrationValidationError(projectValidation.errors);
  }

  return {
    tracks: migrated.tracks,
    globalSettings: input.globalSettings,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    tempoWord: input.tempoWord,
    scoreEvents: input.scoreEvents,
    orchestralDocument: syncLoadedOrchestralDocument(
      migrated.project.orchestralDocument ?? null,
      input.scoreEvents
    ),
    derivedScorePositions: migrated.derivedScorePositions,
    integrityFlags: migrated.integrityFlags,
    timelineMigrationAudit: migrated.project.timelineMigrationAudit,
  };
}

function fallbackLoadedProject(
  defaults?: Partial<GlobalSettings>
): LoadedPersistedProject {
  const globalSettings = { ...DEFAULT_SETTINGS, ...defaults };
  const tracks = emptyTracks();
  const scoreEvents = ensureScoreEventsMigrated(undefined, {
    tempo: globalSettings.tempo,
    key: globalSettings.key,
    timeSignature: "4/4",
  });

  return migrateFromLegacyPayload({
    tracks,
    globalSettings,
    measureChords: {},
    timeSignature: "4/4",
    scoreEvents,
  });
}

export function serializePersistedProject(input: {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  tempoWord?: string;
  scoreEvents: ScoreEventsState;
  orchestralDocument: OrchestralScoreDocument | null;
  derivedScorePositions: Record<string, DerivedScorePosition>;
  integrityFlags: IntegrityFlags;
  timelineMigrationAudit: PersistedScoreProject["timelineMigrationAudit"];
}): PersistedScoreProject {
  const migrated = migrateLegacyToPersistedProject(
    {
      tracks: input.tracks,
      scoreEvents: input.scoreEvents,
      timeSignature: input.timeSignature,
      title: input.orchestralDocument?.title,
      projectId: input.orchestralDocument?.id,
    },
    {
      schemaVersion: 1,
      orchestralDocument: input.orchestralDocument ?? undefined,
      tracks: input.tracks,
      scoreEvents: input.scoreEvents,
      measureChords: input.measureChords,
      globalSettings: input.globalSettings,
      timeSignature: input.timeSignature,
      timelineMigrationAudit: input.timelineMigrationAudit,
      derivedScorePositions: input.derivedScorePositions,
      integrityFlags: input.integrityFlags,
    }
  );

  const document = input.orchestralDocument
    ? stripDeprecatedRendererCapability(
        syncLoadedOrchestralDocument(input.orchestralDocument, input.scoreEvents)!
      )
    : migrated.project.orchestralDocument
      ? stripDeprecatedRendererCapability(migrated.project.orchestralDocument)
      : null;

  const project: PersistedScoreProject = {
    schemaVersion: 1,
    orchestralDocument: document ?? undefined,
    tracks: input.tracks,
    scoreEvents: input.scoreEvents,
    measureChords: input.measureChords,
    globalSettings: input.globalSettings,
    timeSignature: input.timeSignature,
    tempoWord: input.tempoWord,
    timelineMigrationAudit:
      input.timelineMigrationAudit ?? migrated.project.timelineMigrationAudit,
    derivedScorePositions:
      input.derivedScorePositions ?? migrated.derivedScorePositions,
    integrityFlags: input.integrityFlags ?? migrated.integrityFlags,
  };

  const validation = validatePersistedProject(project);
  if (!validation.valid) {
    throw new MigrationValidationError(validation.errors);
  }

  return project;
}

export function safeQuickSavePayload(state: {
  tracks: Tracks;
  globalSettings: GlobalSettings;
  measureChords: Record<number, string>;
  timeSignature: string;
  tempoWord?: string;
  scoreEvents: ScoreEventsState;
  orchestralDocument?: OrchestralScoreDocument | null;
  derivedScorePositions?: Record<string, DerivedScorePosition>;
  integrityFlags?: IntegrityFlags;
  timelineMigrationAudit?: PersistedScoreProject["timelineMigrationAudit"];
}): string {
  try {
    const payload = serializePersistedProject({
      tracks: state.tracks,
      globalSettings: state.globalSettings,
      measureChords: state.measureChords,
      timeSignature: state.timeSignature,
      tempoWord: state.tempoWord,
      scoreEvents: state.scoreEvents,
      orchestralDocument: state.orchestralDocument ?? null,
      derivedScorePositions: state.derivedScorePositions ?? {},
      integrityFlags: state.integrityFlags ?? emptyIntegrityFlags(),
      timelineMigrationAudit: state.timelineMigrationAudit,
    });
    return JSON.stringify(payload);
  } catch (error) {
    logPersistedScoreRecoveryWarning(
      `Quick save fell back to legacy payload: ${recoveryReason(error)}`
    );
    return JSON.stringify({
      tracks: state.tracks,
      globalSettings: state.globalSettings,
      measureChords: state.measureChords,
      timeSignature: state.timeSignature,
      tempoWord: state.tempoWord,
      scoreEvents: state.scoreEvents,
    });
  }
}
