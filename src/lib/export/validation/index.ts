/**
 * Phase 7.8 — Export validation and round-trip testing exports.
 */

export {
  asExportArtifactId,
  derivedExportArtifactId,
  type ExportArtifactId,
} from "./identity";

export type {
  CrossFormatValidationInput,
  CrossFormatValidationReport,
  ExportCapabilityDowngrade,
  ExportRoundTripReport,
  ExportRoundTripStatus,
  ExportValidationCheck,
  ExportValidationInput,
  ExportValidationReport,
  ExportValidationStatus,
} from "./types";

export {
  parseMusicXmlSubset,
  parseMusicXmlSubsetBytes,
  type ParsedMusicXmlMeasure,
  type ParsedMusicXmlNote,
  type ParsedMusicXmlPart,
  type ParsedMusicXmlSubset,
} from "./parseMusicXmlSubset";

export { normalizeMusicXmlProjection } from "./normalizeMusicXmlProjection";
export { validationCheck, deriveValidationStatus } from "./checks";

export {
  validateMusicXmlStructural,
  compareMusicXmlRoundTrip,
  validateMusicXmlArtifact,
} from "./validateMusicXmlArtifact";

export {
  validateMidiStructural,
  compareMidiRoundTrip,
  validateMidiArtifact,
} from "./validateMidiArtifact";

export {
  validatePdfStructural,
  validatePdfMetadata,
  validatePdfArtifact,
} from "./validatePdfArtifact";

export {
  validateMxlContainer,
  validatePublicationManifest,
  validatePublicationPackageArtifact,
} from "./validatePackageArtifact";

export { validateCrossFormatConsistency } from "./crossFormatConsistency";

export {
  validateExportArtifact,
  validateSerializedExportArtifact,
  validateExportArtifacts,
} from "./validateExportArtifact";

export {
  runRationalPropertyChecks,
  runUnicodePropertyChecks,
  runFilenamePropertyChecks,
  runArchivePathPropertyChecks,
  runLargeMeasurePropertyCheck,
  runManyTrackPropertyCheck,
} from "./propertyTests";
