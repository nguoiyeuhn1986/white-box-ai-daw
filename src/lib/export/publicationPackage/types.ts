/**
 * Phase 7.7 — Publication metadata and packaging contracts.
 */

import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ExportSnapshotId } from "@/lib/export/identity";
import type { CanonicalExportSnapshot, ScoreExportFormat } from "@/lib/export/types";
import type {
  PublicationPackageId,
  PublicationPackageRequestId,
} from "./identity";
import type { PublicationPreflightReport } from "@/lib/export/publicationPreflight";

export type PublicationCreditRole =
  | "composer"
  | "arranger"
  | "orchestrator"
  | "lyricist"
  | "publisher"
  | "custom";

export type PublicationCredit = {
  readonly role: PublicationCreditRole;
  readonly name: string;
  readonly label?: string;
};

export type PublicationMetadata = {
  readonly title: string;
  readonly subtitle?: string;
  readonly movementTitle?: string;
  readonly movementNumber?: string;
  readonly composer?: string;
  readonly arranger?: string;
  readonly orchestrator?: string;
  readonly lyricist?: string;
  readonly copyright?: string;
  readonly publisher?: string;
  readonly workNumber?: string;
  readonly language?: string;
  readonly customCredits?: readonly PublicationCredit[];
};

export type PublicationMetadataOverrides = Partial<PublicationMetadata>;

export type PublicationMetadataPolicy = {
  readonly requireComposer?: boolean;
  readonly requireCopyright?: boolean;
  readonly encodingSoftware?: string;
  readonly encodingDescription?: string;
};

export type PublicationMidiTextPolicy = {
  readonly includeCopyright?: boolean;
  readonly includeTrackNames?: boolean;
};

export type PublicationPackageOptions = {
  readonly reproducibleTimestamp?: string;
  readonly compression?: "store" | "deflate";
};

export type PublicationBundleRequest = {
  readonly id: PublicationPackageRequestId;
  readonly exportSnapshotId: ExportSnapshotId;
  readonly includeFullScorePdf: boolean;
  readonly partDefinitionIds: readonly PartDefinitionId[];
  readonly includeMusicXml?: boolean;
  readonly includeMidi?: boolean;
  readonly includePreflightReport?: boolean;
  readonly metadataOverrides?: PublicationMetadataOverrides;
  readonly metadataPolicy?: PublicationMetadataPolicy;
  readonly packageOptions?: PublicationPackageOptions;
};

export type PublicationPackageArtifactFormat =
  | ScoreExportFormat
  | "manifest"
  | "preflightReport";

export type PublicationChecksumEntry = {
  readonly path: string;
  readonly algorithm: "sha256";
  readonly digest: string;
};

export type PublicationManifestArtifact = {
  readonly relativePath: string;
  readonly format: PublicationPackageArtifactFormat;
  readonly byteLength: number;
  readonly checksum: PublicationChecksumEntry;
};

export type PublicationPackageManifest = {
  readonly packageVersion: string;
  readonly documentId: string;
  readonly sourceRevision: number;
  readonly sourceFingerprint: string;
  readonly workMetadata: PublicationMetadata;
  readonly generatedArtifacts: readonly PublicationManifestArtifact[];
  readonly checksums: readonly PublicationChecksumEntry[];
  readonly createdAt?: string;
};

export type PublicationPackageFile = {
  readonly relativePath: string;
  readonly format: PublicationPackageArtifactFormat;
  readonly bytes: Uint8Array;
  readonly checksum: PublicationChecksumEntry;
};

export type PublicationPackage = {
  readonly id: PublicationPackageId;
  readonly files: readonly PublicationPackageFile[];
  readonly manifest: PublicationPackageManifest;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type PublicationPackageInput = {
  readonly snapshot: CanonicalExportSnapshot;
  readonly request: PublicationBundleRequest;
  readonly preflightReport?: PublicationPreflightReport;
};

export type PublicationPackageResult = {
  readonly package: PublicationPackage | null;
  readonly archive: import("@/lib/export/types").ExportSerializedArtifact | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export type CompressedMusicXmlResult = {
  readonly artifact: import("@/lib/export/types").ExportSerializedArtifact | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export const PUBLICATION_PACKAGE_VERSION = "1.0.0";
