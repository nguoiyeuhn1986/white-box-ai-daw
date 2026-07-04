import type { ProjectNode } from "@/types/projectExplorer";
import type { Tracks } from "@/types/music";

export type InspectorContextKind =
  | "note"
  | "chord"
  | "phrase"
  | "theme"
  | "movement"
  | "section"
  | "symphony";

export type InspectorFieldEditKind = "text" | "number" | "toggle";

export type InspectorFieldEditTarget =
  | { type: "note"; property: "pitch" | "velocity" | "dynamic" | "accent" | "duration" }
  | { type: "chord"; property: "symbol" }
  | { type: "leitmotif" };

export interface InspectorFieldDef {
  id: string;
  label: string;
  value: string;
  accent?: string;
  editable?: boolean;
  copyable?: boolean;
  editKind?: InspectorFieldEditKind;
  editTarget?: InspectorFieldEditTarget;
}

/** @deprecated use InspectorFieldDef */
export interface CompositionInspectorField {
  label: string;
  value: string;
  accent?: string;
}

export interface InspectorAiSuggestion {
  id: string;
  title: string;
  detail: string;
}

export interface InspectorScores {
  harmony?: number;
  counterpoint?: number;
  complexity?: number;
}

export interface CompositionInspectorSnapshot {
  title: string;
  nodeType: ProjectNode["type"] | "motif" | "phrase";
  nodeId: string | null;
  contextKind: InspectorContextKind;
  contextLabel: string;
  fields: InspectorFieldDef[];
  harmonyScore: number;
  aiSuggestions: InspectorAiSuggestion[];
  scores?: InspectorScores;
  tensionCurve?: string;
}

export interface CompositionInspectorInput {
  projectTree: ProjectNode;
  selectedProjectNodeId: string | null;
  selectedNoteIds: string[];
  activeTrack: import("@/types/music").TrackFamily;
  activeMeasure: number | null;
  tracks: Tracks;
  globalSettings: { key: string; tempo: number };
  measureChords: Record<number, string>;
  timeSignature: string;
  aiPrompt: string;
  leitmotif: string | null;
  step: import("@/types/music").WorkflowStep;
  harmonySystemId?: import("@/harmony/types").HarmonySystemId;
  themeLibrary: import("@/types/themeLibrary").ThemeLibraryEntry[];
  tempoWord: import("@/lib/tempoOptions").TempoWord;
  validationIssues: import("@/types/music").ValidationIssue[];
  scoreEvents?: import("@/types/scoreEvents").ScoreEventsState;
}

export type InstrumentationStatus = "Complete" | "In progress" | "Pending";
