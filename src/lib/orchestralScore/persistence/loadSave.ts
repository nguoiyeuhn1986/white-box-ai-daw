import type { GlobalSettings, Tracks } from "@/types/music";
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
import { regenerateDocumentScoreEventsIfNeeded } from "@/lib/orchestralScore/adapters/scoreEventsMaterialize";
import { validateOrchestralDocument } from "@/lib/orchestralScore/validation/validateDocument";
import { emptyTracks } from "@/types/music";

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

export function loadPersistedProject(
  raw: string | LegacyPersistedScore | PersistedScoreProject,
  defaults?: Partial<GlobalSettings>
): LoadedPersistedProject {
  const data =
    typeof raw === "string" ? parsePersistedScoreRaw(raw) : raw;

  if (!data) {
    return fallbackLoadedProject(defaults);
  }

  const tracks = data.tracks ?? emptyTracks();
  const globalSettings = { ...DEFAULT_SETTINGS, ...defaults, ...data.globalSettings };
  const timeSignature = data.timeSignature ?? "4/4";
  const scoreEvents = ensureScoreEventsMigrated(data.scoreEvents, {
    tempo: globalSettings.tempo,
    key: globalSettings.key,
    timeSignature,
  });

  try {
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

      const document = regenerateDocumentScoreEventsIfNeeded(
        migrated.project.orchestralDocument!,
        scoreEvents,
        migrated.project.orchestralDocument!.timeline
      );

      return {
        tracks: migrated.tracks,
        globalSettings,
        measureChords: data.measureChords ?? {},
        timeSignature,
        tempoWord: data.tempoWord,
        scoreEvents,
        orchestralDocument: document,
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
  } catch {
    return fallbackLoadedProject(defaults);
  }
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

  return {
    tracks: migrated.tracks,
    globalSettings: input.globalSettings,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    tempoWord: input.tempoWord,
    scoreEvents: input.scoreEvents,
    orchestralDocument: migrated.project.orchestralDocument ?? null,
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
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents,
    timeSignature: "4/4",
  });

  return {
    tracks: migrated.tracks,
    globalSettings,
    measureChords: {},
    timeSignature: "4/4",
    scoreEvents,
    orchestralDocument: migrated.project.orchestralDocument ?? null,
    derivedScorePositions: migrated.derivedScorePositions,
    integrityFlags: migrated.integrityFlags,
    timelineMigrationAudit: migrated.project.timelineMigrationAudit,
  };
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
    ? regenerateDocumentScoreEventsIfNeeded(
        input.orchestralDocument,
        input.scoreEvents,
        input.orchestralDocument.timeline
      )
    : migrated.project.orchestralDocument;

  return {
    schemaVersion: 1,
    orchestralDocument: document,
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
  } catch {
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
