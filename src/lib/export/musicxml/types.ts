/**
 * Phase 7.2 — Semantic MusicXML export projection (not raw XML strings).
 */

import type { ExportDiagnostic } from "@/lib/export/diagnostics";

export type MusicXmlWorkProjection = {
  readonly workTitle?: string;
  readonly movementTitle?: string;
  readonly movementNumber?: string;
};

export type MusicXmlIdentificationProjection = {
  readonly title?: string;
  readonly composer?: string;
  readonly arranger?: string;
  readonly lyricist?: string;
  readonly rights?: string;
  readonly encodingDescription?: string;
  readonly encodingSoftware?: string;
  readonly encodingDate?: string;
};

export type MusicXmlDefaultsProjection = {
  readonly scaling?: { readonly millimeters: number; readonly tenths: number };
};

export type MusicXmlMidiInstrumentProjection = {
  readonly id: string;
  readonly name?: string;
};

export type MusicXmlScoreInstrumentProjection = {
  readonly id: string;
  readonly instrumentName: string;
};

export type MusicXmlTransposeProjection = {
  readonly diatonic?: number;
  readonly chromatic: number;
  readonly octaveChange?: number;
};

export type MusicXmlScorePartProjection = {
  readonly id: string;
  readonly partName: string;
  readonly partAbbreviation?: string;
  readonly scoreInstruments: readonly MusicXmlScoreInstrumentProjection[];
  readonly midiInstruments: readonly MusicXmlMidiInstrumentProjection[];
  readonly transpose?: MusicXmlTransposeProjection;
  readonly sourcePartDefinitionId?: string;
  readonly sourceInstrumentIds: readonly string[];
};

export type MusicXmlPitchProjection =
  | {
      readonly kind: "pitched";
      readonly step: string;
      readonly alter?: number;
      readonly octave: number;
    }
  | {
      readonly kind: "unpitched";
      readonly displayStep: string;
      readonly displayOctave: number;
      readonly instrumentId?: string;
    };

export type MusicXmlTimeModificationProjection = {
  readonly actualNotes: number;
  readonly normalNotes: number;
};

export type MusicXmlTieProjection = {
  readonly type: "start" | "stop";
};

export type MusicXmlSlurProjection = {
  readonly type: "start" | "stop" | "continue";
  readonly number: number;
};

export type MusicXmlBeamProjection = {
  readonly number: number;
  readonly type: "begin" | "continue" | "end" | "forward hook" | "backward hook";
};

export type MusicXmlArticulationProjection = {
  readonly kind: string;
};

export type MusicXmlDynamicProjection = {
  readonly kind: string;
};

export type MusicXmlWedgeProjection = {
  readonly type: "crescendo" | "diminuendo" | "stop";
  readonly number?: number;
};

export type MusicXmlDirectionWordsProjection = {
  readonly text: string;
  readonly placement?: "above" | "below";
};

export type MusicXmlPedalProjection = {
  readonly type: "start" | "stop" | "change";
  readonly line?: boolean;
};

export type MusicXmlOttavaProjection = {
  readonly type: "8va" | "8vb" | "15ma" | "15mb";
  readonly size?: number;
};

export type MusicXmlTremoloProjection = {
  readonly strokes: number;
  readonly type?: "single" | "start" | "stop";
};

export type MusicXmlArpeggiateProjection = {
  readonly direction?: "up" | "down";
  readonly nonArpeggiate?: boolean;
};

export type MusicXmlGlissandoProjection = {
  readonly type: "start" | "stop";
  readonly text?: string;
};

export type MusicXmlSlideProjection = {
  readonly type: "start" | "stop";
  readonly text?: string;
};

export type MusicXmlNotationsProjection = {
  readonly tied?: readonly MusicXmlTieProjection[];
  readonly slur?: readonly MusicXmlSlurProjection[];
  readonly articulations?: readonly MusicXmlArticulationProjection[];
  readonly dynamics?: readonly MusicXmlDynamicProjection[];
  readonly wedge?: MusicXmlWedgeProjection;
  readonly words?: MusicXmlDirectionWordsProjection;
  readonly pedal?: MusicXmlPedalProjection;
  readonly ottava?: MusicXmlOttavaProjection;
  readonly tremolo?: MusicXmlTremoloProjection;
  readonly arpeggiate?: MusicXmlArpeggiateProjection;
  readonly glissando?: readonly MusicXmlGlissandoProjection[];
  readonly slide?: readonly MusicXmlSlideProjection[];
  readonly tuplet?: {
    readonly type: "start" | "stop";
    readonly bracket?: boolean;
    readonly showNumber?: "actual" | "both" | "none";
  };
};

export type MusicXmlNoteProjection = {
  readonly sourceNoteId?: string;
  readonly chord?: boolean;
  readonly rest?: boolean;
  readonly derivedRest?: boolean;
  readonly voice?: number;
  readonly staff?: number;
  readonly pitch?: MusicXmlPitchProjection;
  readonly duration: number;
  readonly type?: string;
  readonly dots?: number;
  readonly stem?: "up" | "down";
  readonly notehead?: string;
  readonly tie?: readonly MusicXmlTieProjection[];
  readonly notations?: MusicXmlNotationsProjection;
  readonly timeModification?: MusicXmlTimeModificationProjection;
  readonly beams?: readonly MusicXmlBeamProjection[];
  readonly grace?: { readonly slash?: boolean };
};

export type MusicXmlAttributesProjection = {
  readonly divisions?: number;
  readonly key?: { readonly fifths: number; readonly mode?: string };
  readonly time?: {
    readonly beats: number;
    readonly beatType: number;
    readonly symbol?: string;
  };
  readonly clefs?: readonly {
    readonly number?: number;
    readonly sign: string;
    readonly line?: number;
  }[];
  readonly staves?: number;
  readonly transpose?: MusicXmlTransposeProjection;
};

export type MusicXmlDirectionProjection = {
  readonly placement?: "above" | "below";
  readonly soundTempo?: number;
  readonly metronome?: {
    readonly beatUnit: string;
    readonly perMinute: number;
    readonly dotted?: boolean;
  };
  readonly words?: string;
  readonly dynamics?: string;
  readonly wedge?: MusicXmlWedgeProjection;
  readonly pedal?: MusicXmlPedalProjection;
  readonly ottava?: MusicXmlOttavaProjection;
  readonly sectionText?: string;
};

export type MusicXmlBarlineProjection = {
  readonly location: "left" | "right" | "middle";
  readonly barStyle?: string;
  readonly repeat?: { readonly direction: "forward" | "backward" };
};

export type MusicXmlMeasureProjection = {
  readonly number: string;
  readonly implicit?: boolean;
  readonly width?: number;
  readonly newSystem?: boolean;
  readonly newPage?: boolean;
  readonly attributes?: MusicXmlAttributesProjection;
  readonly directions?: readonly MusicXmlDirectionProjection[];
  readonly notes?: readonly MusicXmlNoteProjection[];
  readonly barlines?: readonly MusicXmlBarlineProjection[];
};

export type MusicXmlPartProjection = {
  readonly id: string;
  readonly measures: readonly MusicXmlMeasureProjection[];
};

export type MusicXmlExportProjection = {
  readonly version: string;
  readonly work: MusicXmlWorkProjection;
  readonly identification: MusicXmlIdentificationProjection;
  readonly defaults?: MusicXmlDefaultsProjection;
  readonly partList: readonly MusicXmlScorePartProjection[];
  readonly parts: readonly MusicXmlPartProjection[];
  readonly diagnostics: readonly ExportDiagnostic[];
};
