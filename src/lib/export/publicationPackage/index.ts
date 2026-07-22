/**
 * Phase 7.7 — Publication metadata and packaging exports.
 */

export {
  asPublicationPackageId,
  asPublicationPackageRequestId,
  derivedPublicationPackageId,
  type PublicationPackageId,
  type PublicationPackageRequestId,
} from "./identity";

export {
  PUBLICATION_PACKAGE_VERSION,
  type CompressedMusicXmlResult,
  type PublicationBundleRequest,
  type PublicationChecksumEntry,
  type PublicationCredit,
  type PublicationCreditRole,
  type PublicationManifestArtifact,
  type PublicationMetadata,
  type PublicationMetadataOverrides,
  type PublicationMetadataPolicy,
  type PublicationMidiTextPolicy,
  type PublicationPackage,
  type PublicationPackageArtifactFormat,
  type PublicationPackageFile,
  type PublicationPackageInput,
  type PublicationPackageManifest,
  type PublicationPackageOptions,
  type PublicationPackageResult,
} from "./types";

export { normalizePublicationMetadata } from "./normalizePublicationMetadata";
export {
  projectMidiTextMetaEvents,
  projectMusicXmlCredits,
  projectPdfCredits,
  sanitizePublicationSurfaceText,
  type ProjectedMusicXmlCredits,
  type ProjectedPdfCredits,
} from "./projectCredits";

export {
  applyMidiPublicationCredits,
  applyMusicXmlPublicationCredits,
  applyPdfPublicationCredits,
} from "./applyPublicationCredits";

export {
  normalizePackageRelativePath,
  rejectDuplicatePackagePaths,
  validatePackagePath,
  type ValidatedPackagePath,
} from "./pathSafety";

export { computeArtifactChecksum, verifyArtifactChecksum } from "./checksum";

export {
  buildDeterministicZipArchive,
  isValidZipArchive,
  readZipEntryNames,
  readZipEntries,
  type DeterministicZipEntry,
} from "./deterministicArchive";

export {
  buildCompressedMusicXmlEntries,
  buildCompressedMusicXmlPackageFile,
  manifestJsonForPackage,
} from "./buildMxlContainer";

export {
  buildPublicationPackageManifest,
  manifestPackageFile,
} from "./buildManifest";

export {
  assemblePublicationBundleArchive,
  preflightReportPackageFile,
  validatePublicationPackageFiles,
} from "./assemblePublicationBundle";

export {
  buildCompressedMusicXmlRequest,
  exportCompressedMusicXml,
} from "./exportCompressedMusicXml";

export { exportPublicationPackage } from "./exportPublicationPackage";

export {
  createInMemoryPublicationDestination,
  createPublicationFileWriter,
  type InMemoryPublicationDestination,
  type PublicationFileWriter,
  type PublicationWriteDestination,
} from "./publicationFileWriter";
