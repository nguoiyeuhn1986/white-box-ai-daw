import type { GlobalSettings, Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type {
  DerivedScorePosition,
  IntegrityFlags,
  TimelineMigrationAudit,
} from "@/types/legacyTimelineMigration";
import type { NoteId } from "@/types/orchestralScore";

export type PersistedScoreProject = {
  schemaVersion: 1;
  orchestralDocument?: OrchestralScoreDocument;
  tracks: Tracks;
  scoreEvents: ScoreEventsState;
  measureChords: Record<number, string>;
  globalSettings: GlobalSettings;
  timeSignature: string;
  tempoWord?: string;
  timelineMigrationAudit?: TimelineMigrationAudit;
  derivedScorePositions?: Record<string, DerivedScorePosition>;
  integrityFlags?: IntegrityFlags;
  /** Phase 6.9 — portable playback configuration (no runtime/device handles). */
  playbackProjectState?: import("@/lib/playback/playbackSurfacePersistence").PersistedPlaybackProjectState;
  /**
   * Phase 8.8 — narrow collaboration metadata only.
   * Presence, auth, transport, clocks, and pending operations never persist.
   */
  collaborationProjectState?: import("@/lib/collaboration").PersistedCollaborationProjectState;
};

/** Legacy save format before Phase 1 */
export type LegacyPersistedScore = {
  tracks?: Tracks;
  globalSettings?: GlobalSettings;
  measureChords?: Record<number, string>;
  timeSignature?: string;
  tempoWord?: string;
  scoreEvents?: ScoreEventsState;
};

export type PersistedProjectMetadata = {
  derivedScorePositions: Record<NoteId, DerivedScorePosition>;
  timelineMigrationAudit: TimelineMigrationAudit;
  integrityFlags: IntegrityFlags;
};
