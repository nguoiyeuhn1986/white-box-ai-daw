import type { ProjectNode } from "@/types/projectExplorer";
import type { Tracks, GlobalSettings } from "@/types/music";
import type { ScoreSelection } from "@/types/scoreSelection";

export type InspectorContextKind =
  | "none"
  | "note"
  | "rest"
  | "chord"
  | "measure"
  | "phrase"
  | "theme"
  | "movement"
  | "track"
  | "range"
  | "section"
  | "symphony"
  | "tie"
  | "slur"
  | "tuplet"
  | "beam"
  | "articulationMark"
  | "dynamicMark"
  | "hairpin"
  | "expressionText"
  | "pedalMark"
  | "ottavaMark"
  | "tremoloMark"
  | "arpeggioMark"
  | "glissandoMark";

export type InspectorFieldEditKind = "text" | "number" | "toggle";

export type InspectorFieldEditTarget =
  | { type: "note"; property: "pitch" | "velocity" | "dynamic" | "accent" | "duration" }
  | { type: "voice"; property: "ordinal" }
  | { type: "tie"; property: "placement" | "remove" }
  | { type: "slur"; property: "placement" | "remove" }
  | { type: "tuplet"; property: "bracket" | "numberDisplay" | "remove" }
  | { type: "beam"; property: "remove" | "restoreAuto" }
  | { type: "articulation"; property: "add" | "remove" | "placement"; kind?: import("@/types/expressiveMarks").ArticulationKind }
  | {
      type: "expressiveMark";
      property:
        | "kind"
        | "placement"
        | "text"
        | "category"
        | "style"
        | "remove";
    }
  | {
      type: "performanceMark";
      property:
        | "kind"
        | "placement"
        | "style"
        | "strokes"
        | "direction"
        | "lineStyle"
        | "text"
        | "spansStaves"
        | "remove";
    }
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
  nodeType: ProjectNode["type"] | "motif" | "phrase" | "note" | "chord" | "measure" | "rest" | "track" | "range";
  nodeId: string | null;
  contextKind: InspectorContextKind;
  contextLabel: string;
  selection: ScoreSelection;
  fields: InspectorFieldDef[];
  harmonyScore: number;
  aiSuggestions: InspectorAiSuggestion[];
  scores?: InspectorScores;
  tensionCurve?: string;
}

export interface InspectorActionCapabilities {
  edit: { enabled: boolean; reason?: string };
  copy: { enabled: boolean; reason?: string };
  undo: { enabled: boolean; reason?: string };
  history: { enabled: boolean; reason?: string };
  explain: { enabled: boolean; reason?: string };
  improve: { enabled: boolean; reason?: string };
}

export interface CompositionInspectorInput {
  projectTree: ProjectNode;
  selectedProjectNodeId: string | null;
  selectedNoteIds: string[];
  activeTrack: import("@/types/music").TrackFamily;
  activeMeasure: number | null;
  tracks: Tracks;
  globalSettings: GlobalSettings;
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
  /** Optional Phase 2F.4B — ties for inspector placement field. */
  ties?: import("@/types/notationTie").TieRelationState | null;
  /** Optional Phase 2F.4C — slurs for inspector placement field. */
  slurs?: import("@/types/notationSlur").SlurRelationState | null;
  /** Optional Phase 2F.4D — tuplets for inspector display fields. */
  tuplets?: import("@/types/notationTuplet").TupletGroupState | null;
  /** Optional Phase 2F.4E — beam overrides for relation inspector. */
  beamOverrides?: import("@/types/beamOverride").BeamOverrideState | null;
  /** Optional Phase 2F.5B — articulations for inspector editing. */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState | null;
  /** Phase 2F.4F — selected notation relation (Current Part). */
  selectedNotationRelation?: import("@/types/notationRelationHit").SelectedNotationRelation | null;
  /** Phase 2F.5F — selected expressive mark (Current Part). */
  selectedExpressiveMark?: import("@/types/expressiveMarkHit").SelectedExpressiveMark | null;
  /**
   * Phase 3G.8 — multi-selected same-family expressive marks for Mixed inspector values.
   * When length > 1 and all share markType, inspector shows common vs Mixed fields.
   */
  selectedExpressiveMarks?: readonly import("@/types/expressiveMarkHit").SelectedExpressiveMark[] | null;
  /** Phase 2F.6G — selected performance mark (Current Part). */
  selectedPerformanceMark?: import("@/types/performanceMarkHit").SelectedPerformanceMark | null;
  /** Phase 2F.6G — performance marks for inspector editing. */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState | null;
  /** Phase 2F.4F — Full Score remains non-editable for relations. */
  layoutMode?: "part" | "full";
}

export type InstrumentationStatus = "Complete" | "In progress" | "Pending";
