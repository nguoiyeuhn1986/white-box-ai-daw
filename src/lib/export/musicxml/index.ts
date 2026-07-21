/**
 * Phase 7.2 — Public MusicXML export module surface.
 */

export {
  MUSICXML_VERSION,
  MUSICXML_DOCTYPE,
  MUSICXML_MIME_TYPE,
  MUSICXML_FILE_EXTENSION,
  MAX_MUSICXML_DIVISIONS,
} from "./xml/constants";

export {
  escapeXmlText,
  escapeXmlAttr,
  serializeXmlDocument,
  elementNode,
  textNode,
  type XmlNode,
} from "./xml/writer";

export type {
  MusicXmlExportProjection,
  MusicXmlScorePartProjection,
  MusicXmlPartProjection,
  MusicXmlMeasureProjection,
  MusicXmlNoteProjection,
  MusicXmlPitchProjection,
  MusicXmlAttributesProjection,
  MusicXmlDirectionProjection,
} from "./types";

export {
  beatsToRational,
  computeDivisionsFromRationals,
  encodeBeatDuration,
  collectBeatRationalsFromNumbers,
} from "./duration";

export {
  pitchProjectionFromSpelling,
  resolveExportPitch,
  transposeProjectionFromTransposition,
  keyToFifths,
  clefToMusicXml,
} from "./pitch";

export {
  projectMusicXmlExport,
  musicXmlExportProjector,
} from "./projectMusicXmlExport";

export {
  serializeMusicXml,
  serializeMusicXmlString,
  projectionToXmlNode,
  musicXmlExportSerializer,
} from "./serializeMusicXml";

export {
  isWellFormedXml,
  validateMusicXmlOutput,
  validateMusicXmlSchema,
} from "./validateMusicXml";

export { validateMusicXmlProjection } from "./validateMusicXmlProjection";
export { exportMusicXmlFromSnapshot, type MusicXmlExportResult } from "./exportMusicXml";
