export type ConductorCommentKind =
  | "theme_too_early"
  | "transition_too_abrupt"
  | "woodwinds_covered"
  | "brass_too_loud"
  | "climax_too_soon"
  | "cadence_weak"
  | "strings_overloaded";

export type ConductorFixKind =
  | "delay_theme_intro"
  | "smooth_transition"
  | "uncover_woodwinds"
  | "balance_brass"
  | "delay_climax"
  | "strengthen_cadence"
  | "thin_strings";

export interface ConductorIssue {
  id: ConductorCommentKind;
  problem: string;
  reason: string;
  suggestedFixes: string[];
  fixKind: ConductorFixKind;
}

export interface ConductorCompareSnapshot {
  problem: string;
  reason: string;
  suggestedFixes: string[];
  chordsBefore: Record<number, string>;
  chordsAfter: Record<number, string>;
  noteCountsBefore: Record<string, number>;
  noteCountsAfter: Record<string, number>;
  mixerBefore: Record<string, number>;
  mixerAfter: Record<string, number>;
  brassDynamicsBefore: string;
  brassDynamicsAfter: string;
}

/** @deprecated Use ConductorIssue */
export interface ConductorComment extends ConductorIssue {
  comment: string;
  fixLabel: string;
}
