/**
 * Phase 7.3 — Public Standard MIDI export module surface.
 */

export type {
  MidiExportInterpretationMode,
  MidiExportOptions,
  MidiExportTrackPolicy,
  MidiExportTrackProjection,
  MidiNoteEventProjection,
  MidiTempoMetaEvent,
  MidiTimeSignatureMetaEvent,
  MidiKeySignatureMetaEvent,
  PortableMappingProfile,
  StandardMidiExportProjection,
} from "./types";

export {
  DEFAULT_MIDI_PPQ,
  MAX_MIDI_PPQ,
  beatNumberToTicks,
  beatRationalToTicks,
  computePpqFromRationals,
} from "./ppq";

export {
  resolvePortableMappingProfile,
  listPortableMappingProfiles,
  DEFAULT_PORTABLE_MAPPING_PROFILE,
} from "./portableMapping";

export {
  DeterministicChannelAllocator,
  type ChannelAllocationRequest,
  type ChannelAllocationResult,
} from "./channelAllocation";

export {
  projectStandardMidiExport,
  standardMidiExportProjector,
} from "./projectStandardMidiExport";

export {
  serializeStandardMidi,
  serializeStandardMidiBytes,
  standardMidiExportSerializer,
} from "./serializeStandardMidi";

export {
  parseStandardMidi,
  isValidStandardMidi,
  type ParsedMidiFile,
  type ParsedMidiTrack,
  type ParsedMidiEvent,
} from "./parseStandardMidi";

export { validateStandardMidiProjection } from "./validateStandardMidiProjection";
export {
  exportStandardMidiFromSnapshot,
  type StandardMidiExportResult,
} from "./exportStandardMidi";

export { encodeVlq, decodeVlq } from "./binary/vlq";
export { sortMidiTrackEvents, eventsToDeltaTimes } from "./eventOrdering";
