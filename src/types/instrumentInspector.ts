export type InstrumentRegisterStatus =
  | "Comfortable"
  | "High"
  | "Low"
  | "Out of range"
  | "—";

export type InstrumentRole =
  | "Melody"
  | "Countermelody"
  | "Harmony"
  | "Bass"
  | "Pad"
  | "Percussion"
  | "—";

export type InstrumentVoice =
  | "Top"
  | "Upper"
  | "Middle"
  | "Lower"
  | "Bottom"
  | "—";

export interface InstrumentInspectorSnapshot {
  instrumentId: string;
  label: string;
  family: string;
  icon?: string;
  rangeLabel: string;
  currentRegister: InstrumentRegisterStatus;
  dynamics: string;
  articulation: string;
  role: InstrumentRole;
  voice: InstrumentVoice;
  noteCount: number;
  avgPitch: string | null;
  hint: string;
}
