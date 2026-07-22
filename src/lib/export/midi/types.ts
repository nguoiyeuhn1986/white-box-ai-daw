/**
 * Phase 7.3 — Standard MIDI File export projection types.
 */

import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type {
  MidiExportInterpretationMode,
  MidiExportOptions,
  MidiExportTrackPolicy,
} from "@/lib/export/types";

export type {
  MidiExportInterpretationMode,
  MidiExportOptions,
  MidiExportTrackPolicy,
};

export type PortablePercussionMapping = {
  readonly channel?: number;
  readonly noteNumber: number;
};

export type PortableInstrumentProgramMapping = {
  readonly program: number;
  readonly channel?: number;
};

export type PortableMappingProfile = {
  readonly id: string;
  readonly name: string;
  readonly percussion: Readonly<Record<string, PortablePercussionMapping>>;
  readonly instrumentPrograms?: Readonly<
    Record<string, PortableInstrumentProgramMapping>
  >;
};

export type MidiTempoMetaEvent = {
  readonly tick: number;
  readonly microsecondsPerQuarter: number;
  readonly bpm?: number;
};

export type MidiTimeSignatureMetaEvent = {
  readonly tick: number;
  readonly numerator: number;
  readonly denominator: number;
  readonly clocksPerClick?: number;
  readonly thirtySecondsPerQuarter?: number;
};

export type MidiKeySignatureMetaEvent = {
  readonly tick: number;
  readonly fifths: number;
  readonly mode: "major" | "minor";
};

export type MidiNoteEventProjection = {
  readonly kind: "noteOn" | "noteOff";
  readonly tick: number;
  readonly channel: number;
  readonly pitch: number;
  readonly velocity: number;
  readonly sourceNoteId?: string;
};

export type MidiControlChangeProjection = {
  readonly kind: "controlChange";
  readonly tick: number;
  readonly channel: number;
  readonly controller: number;
  readonly value: number;
};

export type MidiProgramChangeProjection = {
  readonly kind: "programChange";
  readonly tick: number;
  readonly channel: number;
  readonly program: number;
};

export type MidiTrackMetaProjection =
  | { readonly kind: "trackName"; readonly tick: number; readonly name: string }
  | { readonly kind: "copyright"; readonly tick: number; readonly text: string }
  | { readonly kind: "marker"; readonly tick: number; readonly text: string }
  | { readonly kind: "endOfTrack"; readonly tick: number };

export type MidiTrackEventProjection =
  | MidiNoteEventProjection
  | MidiControlChangeProjection
  | MidiProgramChangeProjection
  | MidiTrackMetaProjection;

export type MidiExportTrackProjection = {
  readonly id: string;
  readonly name: string;
  readonly channel: number;
  readonly isPercussion: boolean;
  readonly sourcePartDefinitionId?: string;
  readonly sourceInstrumentIds: readonly string[];
  readonly events: readonly MidiTrackEventProjection[];
};

export type StandardMidiExportProjection = {
  readonly format: 1;
  readonly ticksPerQuarter: number;
  readonly conductorTrack: {
    readonly events: readonly MidiTrackMetaProjection[];
  };
  readonly tracks: readonly MidiExportTrackProjection[];
  readonly tempoEvents: readonly MidiTempoMetaEvent[];
  readonly timeSignatureEvents: readonly MidiTimeSignatureMetaEvent[];
  readonly keySignatureEvents: readonly MidiKeySignatureMetaEvent[];
  readonly diagnostics: readonly ExportDiagnostic[];
};
