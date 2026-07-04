import type { TrackFamily } from "@/types/music";

/** Canonical orchestral part identifier (instrument id today, extensible to custom parts). */
export type PartId = string;

export interface ScorePart {
  id: PartId;
  label: string;
  family: TrackFamily;
  /** Notes assigned to this part only */
  noteCount: number;
  muted: boolean;
  solo: boolean;
  recordEnabled: boolean;
}

export interface ScoreModel {
  parts: ScorePart[];
  totalNoteCount: number;
  measureSpan: { start: number; end: number };
}

/** Editing scope derived from explorer + part selection — drives contextual editors. */
export interface EditScope {
  /** Selected form node (movement, section, phrase, sketch, draft) */
  nodeId: string | null;
  nodeLabel: string | null;
  nodeType: string | null;
  measureStart: number;
  measureEnd: number;
  /** When set, notation/score filters to this part */
  activePartId: PartId | null;
  activePartLabel: string | null;
  /** Human-readable scope for status bar / banner */
  summary: string;
}

export const EMPTY_EDIT_SCOPE: EditScope = {
  nodeId: null,
  nodeLabel: null,
  nodeType: null,
  measureStart: 0,
  measureEnd: Infinity,
  activePartId: null,
  activePartLabel: null,
  summary: "Full score",
};
