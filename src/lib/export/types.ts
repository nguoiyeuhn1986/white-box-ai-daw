/**
 * Phase 7.1 — Canonical export snapshot and request contracts.
 */

import type { AppliedGenerationProvenance } from "@/lib/fullScoreGeneration/applyTypes";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type {
  EngravingDirective,
  LayoutProfile,
  PageTemplate,
} from "@/lib/engravingLayoutEditing/types";
import type {
  InstrumentDefinition,
  InstrumentId,
  MeasureId,
  NoteId,
  OrchestralScoreDocument,
  ScoreGroup,
  ScoreLayoutSettings,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import type { Tracks, TrackFamily } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { ExportDiagnostic } from "./diagnostics";
import type { ExportRequestId, ExportSnapshotId } from "./identity";

export type ScoreExportFormat =
  | "musicxml"
  | "compressedMusicxml"
  | "midi"
  | "pdf"
  | "publicationPackage";

export type ScoreExportScope =
  | { type: "fullScore" }
  | { type: "currentPart"; partDefinitionId: PartDefinitionId }
  | { type: "partSet"; partDefinitionIds: readonly PartDefinitionId[] }
  | {
      type: "measureRange";
      startMeasureId: MeasureId;
      endMeasureId: MeasureId;
      surface:
        | { type: "fullScore" }
        | { type: "part"; partDefinitionId: PartDefinitionId };
    };

export type ExportDestinationDescriptor =
  | { readonly kind: "memory" }
  | { readonly kind: "browserDownload"; readonly filenameHint: string }
  | { readonly kind: "filePath"; readonly path: string };

export type MidiExportInterpretationMode =
  | "notationAccurate"
  | "performanceInterpreted";

export type MidiExportTrackPolicy =
  | "partDefinition"
  | "instrument"
  | "canonicalTrack";

export type MidiExportOptions = {
  readonly interpretationMode?: MidiExportInterpretationMode;
  readonly trackPolicy?: MidiExportTrackPolicy;
  readonly portableMappingProfileId?: string;
  readonly reservePercussionChannel?: boolean;
};

export type PdfExportOptions = {
  readonly layoutProfileId?: string;
  readonly pageTemplateId?: string;
  readonly embedFonts?: boolean;
  readonly deterministicDate?: string;
};

export type ScoreExportOptions = {
  readonly pitchDisplay?: "concert" | "written";
  readonly includeHiddenStaves?: boolean;
  readonly includeGenerationProvenance?: boolean;
  readonly midi?: MidiExportOptions;
  readonly pdf?: PdfExportOptions;
};

export type ScoreExportRequest = {
  readonly id: ExportRequestId;
  readonly documentId: string;
  readonly expectedRevision: number;
  readonly format: ScoreExportFormat;
  readonly scope: ScoreExportScope;
  readonly options: ScoreExportOptions;
  readonly destination: ExportDestinationDescriptor;
};

export type ExportScoreMetadataSnapshot = {
  readonly title: string;
  readonly composer?: string;
  readonly documentId: string;
  readonly timeSignature: string;
  readonly tempoWord?: string;
  readonly globalTempo: number;
  readonly globalKey: string;
};

export type ExportMeasureSnapshot = {
  readonly id: MeasureId;
  readonly order: number;
  readonly implicit: boolean;
  readonly timeSignature?: { readonly numerator: number; readonly denominator: number };
};

export type ExportTimelineSnapshot = {
  readonly measures: readonly ExportMeasureSnapshot[];
  readonly retiredMeasureIds: readonly MeasureId[];
};

export type ExportInstrumentSnapshot = {
  readonly id: InstrumentId;
  readonly templateKey: string;
  readonly displayName: string;
  readonly shortName: string;
  readonly family: InstrumentDefinition["family"];
  readonly scoreOrder: number;
  readonly visible: boolean;
  readonly legacyTrackId?: string;
};

export type ExportPartCuePolicySnapshot = {
  readonly enabled: boolean;
  readonly showLabels?: boolean;
};

export type ExportPartMultimeasureRestPolicySnapshot = {
  readonly enabled: boolean;
};

export type ExportPartInstrumentChangePolicySnapshot = {
  readonly showLabels: boolean;
  readonly showCautionary?: boolean;
};

export type ExportPartDefinitionSnapshot = {
  readonly id: PartDefinitionId;
  readonly name: string;
  readonly shortName?: string;
  readonly instrumentIds: readonly InstrumentId[];
  readonly staffIds: readonly StaffId[];
  readonly pitchMode: "written" | "concert";
  readonly layoutProfileId: string;
  readonly ordering: number;
  readonly cuePolicy: ExportPartCuePolicySnapshot;
  readonly multimeasureRestPolicy: ExportPartMultimeasureRestPolicySnapshot;
  readonly instrumentChangePolicy: ExportPartInstrumentChangePolicySnapshot;
};

export type ExportNoteSnapshot = {
  readonly id: NoteId;
  readonly pitch: string;
  readonly duration: number;
  readonly velocity: number;
  readonly time: number;
  readonly instrumentId: InstrumentId;
  readonly trackFamily: TrackFamily;
  readonly staffClef?: import("@/types/music").NotationStaffClef;
  readonly percussionSoundId?: string;
};

export type ExportNotationSnapshot = {
  readonly notes: readonly ExportNoteSnapshot[];
  readonly ties?: import("@/types/notationTie").TieRelationState;
  readonly slurs?: import("@/types/notationSlur").SlurRelationState;
  readonly tuplets?: import("@/types/notationTuplet").TupletGroupState;
  readonly beamOverrides?: import("@/types/beamOverride").BeamOverrideState;
  readonly expressiveMarks?: ExpressiveMarkState;
  readonly performanceMarks?: PerformanceMarkState;
  readonly noteRouting: NoteRoutingState;
  readonly voiceRouting?: import("@/lib/notation/voices/types").VoiceRoutingState;
  readonly crossStaffPlacements?: import("@/types/crossStaffPlacement").CrossStaffPlacementState;
  readonly crossStaffBeams?: import("@/types/crossStaffBeam").CrossStaffBeamState;
};

export type ExportOrchestralSemanticSnapshot = {
  readonly groups: readonly ScoreGroup[];
  readonly staves: readonly StaffDefinition[];
  readonly staffTrackMappings: readonly StaffTrackMapping[];
  readonly divisiStructures?: readonly import("@/lib/instrumentTopology/divisiTypes").DivisiStructure[];
  readonly instrumentDoublings?: readonly import("@/lib/instrumentTopology/doublingChangeTypes").InstrumentDoublingDefinition[];
  readonly instrumentChanges?: readonly import("@/lib/instrumentTopology/doublingChangeTypes").InstrumentChangeEvent[];
  readonly cueDirectives?: readonly import("@/lib/instrumentTopology/cueDirectiveTypes").CueDirective[];
  readonly condensingGroups?: readonly import("@/lib/instrumentTopology/condensingTypes").CondensingGroup[];
  readonly percussionMaps?: readonly import("@/lib/instrumentTopology/percussionMapTypes").PercussionMap[];
  readonly instrumentTranspositionPolicies?: readonly import("@/lib/instrumentTopology/staffPolicyTypes").InstrumentTranspositionPolicyRecord[];
  readonly staffClefPolicies?: readonly import("@/lib/instrumentTopology/staffPolicyTypes").StaffClefPolicyRecord[];
  readonly staffTypePolicies?: readonly import("@/lib/instrumentTopology/staffPolicyTypes").StaffTypePolicyRecord[];
};

export type ExportEngravingDirectiveSnapshot = {
  readonly layoutProfiles: readonly LayoutProfile[];
  readonly engravingDirectives: readonly EngravingDirective[];
  readonly pageTemplates: readonly PageTemplate[];
  readonly layoutSettings: ScoreLayoutSettings;
};

export type ExportGenerationProvenanceSnapshot = {
  readonly byNoteId: Readonly<Record<string, AppliedGenerationProvenance>>;
};

export type ResolvedExportScope = {
  readonly requestScope: ScoreExportScope;
  readonly surface: "fullScore" | "currentPart";
  readonly instrumentIds: readonly InstrumentId[];
  readonly staffIds: readonly StaffId[];
  readonly partDefinitionIds: readonly PartDefinitionId[];
  readonly measureIds: readonly MeasureId[];
  readonly layoutProfileIds: readonly string[];
};

export type CanonicalExportSnapshot = {
  readonly id: ExportSnapshotId;
  readonly documentId: string;
  readonly sourceRevision: number;
  readonly sourceFingerprint: string;
  readonly createdFromRequestId: ExportRequestId;
  readonly scope: ResolvedExportScope;
  readonly metadata: ExportScoreMetadataSnapshot;
  readonly timeline: ExportTimelineSnapshot;
  readonly instruments: readonly ExportInstrumentSnapshot[];
  readonly parts: readonly ExportPartDefinitionSnapshot[];
  readonly measures: readonly ExportMeasureSnapshot[];
  readonly notation: ExportNotationSnapshot;
  readonly scoreEvents: ScoreEventsState;
  readonly orchestralSemantics: ExportOrchestralSemanticSnapshot;
  readonly engravingDirectives: ExportEngravingDirectiveSnapshot;
  readonly generationProvenance?: ExportGenerationProvenanceSnapshot;
};

/**
 * Immutable adapter input — deliberately constructed from persisted project data.
 * Must not be a live Zustand store reference.
 */
export type ExportDocumentInput = {
  readonly document: OrchestralScoreDocument;
  readonly tracks: Tracks;
  readonly scoreEvents: ScoreEventsState;
  readonly scoreRevision: number;
  readonly timeSignature: string;
  readonly tempoWord?: string;
  readonly globalTempo: number;
  readonly globalKey: string;
  readonly generationProvenance?: Readonly<Record<string, AppliedGenerationProvenance>>;
};

export type BuildCanonicalExportSnapshotInput = {
  readonly source: ExportDocumentInput;
  readonly request: ScoreExportRequest;
};

export type BuildCanonicalExportSnapshotResult = {
  readonly snapshot: CanonicalExportSnapshot | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type ExportSerializedArtifact = {
  readonly format: ScoreExportFormat;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly filenameHint: string;
};

export type ExportSerializationContext = {
  readonly request: ScoreExportRequest;
  readonly snapshot: CanonicalExportSnapshot;
};

export type ExportWriteResult = {
  readonly ok: boolean;
  readonly destination: ExportDestinationDescriptor;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type ExportArtifactDescriptor = {
  readonly role: "primary" | "manifest" | "attachment";
  readonly format: ScoreExportFormat;
  readonly filenameHint: string;
  readonly byteLength: number;
};

export type ExportManifest = {
  readonly requestId: ExportRequestId;
  readonly snapshotId: ExportSnapshotId;
  readonly sourceRevision: number;
  readonly sourceFingerprint: string;
  readonly artifacts: readonly ExportArtifactDescriptor[];
};

export type ExportProjectionResult<TProjection> = {
  readonly projection: TProjection | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export interface ScoreExportProjector<TProjection> {
  project(
    snapshot: CanonicalExportSnapshot,
    request: ScoreExportRequest
  ): ExportProjectionResult<TProjection>;
}

export interface ScoreExportSerializer<TProjection> {
  serialize(
    projection: TProjection,
    context: ExportSerializationContext
  ): Promise<ExportSerializedArtifact>;
}

export interface ExportFileWriter {
  write(
    artifact: ExportSerializedArtifact,
    destination: ExportDestinationDescriptor
  ): Promise<ExportWriteResult>;
}

export type ExportJobResult =
  | {
      readonly status: "completed";
      readonly requestId: ExportRequestId;
      readonly snapshotId: ExportSnapshotId;
      readonly artifacts: readonly ExportArtifactDescriptor[];
      readonly manifest?: ExportManifest;
      readonly diagnostics: readonly ExportDiagnostic[];
    }
  | {
      readonly status: "cancelled";
      readonly requestId: ExportRequestId;
      readonly diagnostics: readonly ExportDiagnostic[];
    }
  | {
      readonly status: "rejected" | "failed";
      readonly requestId: ExportRequestId;
      readonly diagnostics: readonly ExportDiagnostic[];
    };

export const SUPPORTED_SCORE_EXPORT_FORMATS: readonly ScoreExportFormat[] =
  Object.freeze([
    "musicxml",
    "compressedMusicxml",
    "midi",
    "pdf",
    "publicationPackage",
  ]);
