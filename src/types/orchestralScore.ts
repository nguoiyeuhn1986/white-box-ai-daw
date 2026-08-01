/** Branded stable IDs — never derived from display names */
export type ProjectId = string & { readonly __brand: "ProjectId" };
export type MeasureId = string & { readonly __brand: "MeasureId" };
export type NoteId = string & { readonly __brand: "NoteId" };
export type InstrumentId = string & { readonly __brand: "InstrumentId" };
export type StaffId = string & { readonly __brand: "StaffId" };
export type TrackId = string & { readonly __brand: "TrackId" };
export type PartId = string & { readonly __brand: "PartId" };
export type GroupId = string & { readonly __brand: "GroupId" };
export type ScoreEventId = string & { readonly __brand: "ScoreEventId" };
export type VoiceId = string & { readonly __brand: "VoiceId" };
export type SystemId = string & { readonly __brand: "SystemId" };
/** Layout profile identity — never derived from display name or array index. */
export type LayoutProfileId = string & { readonly __brand: "LayoutProfileId" };
/** Engraving directive identity — opaque and stable across rename/reorder. */
export type EngravingDirectiveId = string & {
  readonly __brand: "EngravingDirectiveId";
};
/** Optional page-template reference for a layout profile. */
export type PageTemplateId = string & { readonly __brand: "PageTemplateId" };

export type InstrumentFamily =
  | "strings"
  | "woodwinds"
  | "brass"
  | "percussion"
  | "keyboard"
  | "choir"
  | "other";

export type ClefType = "treble" | "bass" | "alto" | "tenor" | "percussion";

export type Transposition = {
  direction: "writtenToConcert";
  chromaticSemitones: number;
  diatonicSteps: number;
  displayName: string;
  keySignatureFifthsOffset: number;
  displayOctaveShift?: -2 | -1 | 0 | 1 | 2;
};

export type InstrumentStaffRole =
  | "main"
  | "upper"
  | "lower"
  | "percussion"
  | "auxiliary"
  | "ossia"
  | "divisi";

export type InstrumentStaffTemplate = {
  staffIndex: number;
  defaultClef: ClefType;
  /**
   * Physical staff role within the instrument.
   * `auxiliary` / `ossia` are Phase 3H.4 explicit extras — never auto-divisi.
   * `divisi` is Phase 3H.5 — only via CREATE_DIVISI_STRUCTURE_V1.
   */
  role: InstrumentStaffRole;
};

export type InstrumentDefinition = {
  id: InstrumentId;
  templateKey: string;
  displayName: string;
  shortName: string;
  family: InstrumentFamily;
  scoreOrder: number;
  staffTemplates: InstrumentStaffTemplate[];
  transposition?: Transposition;
  supportsDivisi: boolean;
  supportsMultipleVoices: boolean;
  /**
   * Phase 2F.6B — explicit piano pedal notation eligibility.
   * Do not infer from storageFamily; only instruments with this flag
   * (or legacy piano templateKey when undefined) accept pedal spans.
   */
  supportsPedalNotation?: boolean;
  visible: boolean;
  legacyTrackId?: string;
};

export type StaffDefinition = {
  id: StaffId;
  instrumentId: InstrumentId;
  staffIndex: number;
  defaultClef: ClefType;
  visible: boolean;
  showEmptyStaff: boolean;
  /**
   * Phase 3H.7 — engraving staff-type policy.
   * Absent on legacy documents; resolve via staff-type policy helpers.
   */
  staffType?: import("@/lib/instrumentTopology/types").StaffType;
};

export type ScoreGroupConnector = "bracket" | "brace" | "none";

export type ScoreGroupBarlinePolicy = "none" | "group";

/** @deprecated Legacy persisted shape — prefer connector + barlinePolicy */
export type ScoreGroupKind = "brace" | "bracket" | "barline";

export type ScoreGroup = {
  id: GroupId;
  staffIds: StaffId[];
  name: string;
  connector: ScoreGroupConnector;
  barlinePolicy: ScoreGroupBarlinePolicy;
  family?: InstrumentFamily;
  /** @deprecated Legacy alias for name */
  label?: string;
  /** @deprecated Legacy persisted shape — normalized via normalizeScoreGroup() */
  kind?: ScoreGroupKind;
};

export type StaffTrackMapping = {
  staffId: StaffId;
  instrumentId: InstrumentId;
  trackId?: TrackId;
  partId?: PartId;
  legacyInstrumentId?: string;
};

export type ScoreLayoutSettings = {
  hideEmptyStaves: boolean;
  showAllStaves: boolean;
  staffSpacing: number;
  systemSpacing: number;
  pageMargins: { top: number; right: number; bottom: number; left: number };
  defaultView: "fullScore" | "currentPart" | "selectedFamily";
  scrollMode: "page" | "continuous";
  /** Concert = sounding; written = instrument transposition display (legacy alias: transposed). */
  pitchDisplay: "concert" | "written";
  activeTemplateId: "symphonyStandard" | "cinematicExpanded";
  /** @deprecated Phase 16.2 compatibility field; production routing ignores it. */
  useOrchestralScoreRenderer?: boolean;
};

export type OrchestralScoreDocument = {
  schemaVersion: 1;
  id: ProjectId;
  title: string;
  composer?: string;
  timeline: import("@/types/scoreTimeline").ScoreTimeline;
  instruments: InstrumentDefinition[];
  staves: StaffDefinition[];
  groups: ScoreGroup[];
  staffTrackMappings: StaffTrackMapping[];
  /**
   * Phase 3H.5 — explicit divisi / unison structures.
   * Absent on legacy documents — treat as empty.
   */
  divisiStructures?: import("@/lib/instrumentTopology/divisiTypes").DivisiStructure[];
  /**
   * Phase 3H.6 — instrument doubling definitions.
   * Absent on legacy documents — treat as empty.
   */
  instrumentDoublings?: import("@/lib/instrumentTopology/doublingChangeTypes").InstrumentDoublingDefinition[];
  /**
   * Phase 3H.6 — timed instrument-change events.
   * Absent on legacy documents — treat as empty.
   */
  instrumentChanges?: import("@/lib/instrumentTopology/doublingChangeTypes").InstrumentChangeEvent[];
  /**
   * Phase 4.5 — cue directives (source references only).
   * Absent on legacy documents — treat as empty. Never stores copied notes.
   */
  cueDirectives?: import("@/lib/instrumentTopology/cueDirectiveTypes").CueDirective[];
  /**
   * Phase 4.6 — part definitions (projections over canonical score content).
   * Absent on legacy documents — treat as empty. Never stores copied notes.
   */
  partDefinitions?: import("@/lib/instrumentTopology/partDefinitionTypes").PartDefinition[];
  /**
   * Phase 4.7 — condensing groups (definitions / planning only).
   * Absent on legacy documents — treat as empty. Never stores condensed notes.
   */
  condensingGroups?: import("@/lib/instrumentTopology/condensingTypes").CondensingGroup[];
  /**
   * Phase 4.8 — percussion notation maps (pitched / unpitched).
   * Absent on legacy documents — treat as empty. Never stores y / MIDI / samples.
   */
  percussionMaps?: import("@/lib/instrumentTopology/percussionMapTypes").PercussionMap[];
  /**
   * Phase 3H.7 — per-instrument transposition display policies.
   * Absent on legacy documents — treat as empty / registry defaults.
   */
  instrumentTranspositionPolicies?: import("@/lib/instrumentTopology/staffPolicyTypes").InstrumentTranspositionPolicyRecord[];
  /**
   * Phase 3H.7 — per-staff default clef policies.
   * Existing clef timeline events remain canonical when present.
   */
  staffClefPolicies?: import("@/lib/instrumentTopology/staffPolicyTypes").StaffClefPolicyRecord[];
  /**
   * Phase 3H.7 — per-staff engraving type policies.
   */
  staffTypePolicies?: import("@/lib/instrumentTopology/staffPolicyTypes").StaffTypePolicyRecord[];
  /**
   * Phase 3J.9 — Layout profiles (Full Score / Current Part). Never copies notes.
   */
  layoutProfiles?: readonly import("@/lib/engravingLayoutEditing").LayoutProfile[];
  /**
   * Phase 3J.9 — Engraving directives (semantic layout only).
   */
  engravingDirectives?: readonly import("@/lib/engravingLayoutEditing").EngravingDirective[];
  /**
   * Phase 3J.9 — Physical page templates (mm). Never pixels/PDF/evaluated page numbers.
   */
  pageTemplates?: readonly import("@/lib/engravingLayoutEditing").PageTemplate[];
  layoutSettings: ScoreLayoutSettings;
  scoreEvents: import("@/types/scoreEventsScoped").ScoreEvent[];
  scoreEventsRevision: string;
  noteRouting: import("@/types/noteRouting").NoteRoutingState;
  /**
   * Optional Phase 2F.3A+ voice membership (separate from staff routing).
   * Absent on legacy schema-1 payloads — treat as empty.
   */
  voiceRouting?: import("@/lib/notation/voices/types").VoiceRoutingState;
  /**
   * Optional Phase 2F.3E+ explicit cross-staff display placements.
   * Separate from voice ownership and baseline NoteStaffAssignment.
   */
  crossStaffPlacements?: import("@/types/crossStaffPlacement").CrossStaffPlacementState;
  /**
   * Optional Phase 2F.3F+ explicit cross-staff beam groups.
   * Never inferred automatically — only explicit create/remove commands.
   */
  crossStaffBeams?: import("@/types/crossStaffBeam").CrossStaffBeamState;
  /**
   * Optional Phase 2F.4A+ explicit ties (duration continuity).
   * Separate model from slurs — never share a type or storage map.
   * Geometry-affecting — included in Full Score system content hash (2F.4G).
   */
  ties?: import("@/types/notationTie").TieRelationState;
  /**
   * Optional Phase 2F.4A+ explicit slurs (phrase curves).
   * Separate model from ties — does not alter duration.
   * Geometry-affecting — included in Full Score system content hash (2F.4G).
   */
  slurs?: import("@/types/notationSlur").SlurRelationState;
  /**
   * Optional Phase 2F.4A+ explicit tuplet groups (rhythmic ratios).
   * Geometry/duration-affecting — included in Full Score system content hash (2F.4G).
   */
  tuplets?: import("@/types/notationTuplet").TupletGroupState;
  /**
   * Optional Phase 2F.4A+ explicit beam / break overrides.
   * Distinct from Phase 2F.3F `crossStaffBeams`, which remains the specialized path.
   * Geometry-affecting — included in Full Score system content hash (2F.4G).
   */
  beamOverrides?: import("@/types/beamOverride").BeamOverrideState;
  /**
   * Optional Phase 2F.5A+ canonical expressive marks
   * (articulations, dynamics, hairpins, expression/technique text).
   * Geometry-affecting — included in Full Score system content hash (2F.5C–G).
   */
  expressiveMarks?: import("@/types/expressiveMarks").ExpressiveMarkState;
  /**
   * Optional Phase 2F.6A+ canonical performance notation
   * (pedal, ottava, tremolo, arpeggio, glissando/portamento).
   * Semantic only — not projected into Full Score system content hash in 2F.6A.
   */
  performanceMarks?: import("@/types/performanceMarks").PerformanceMarkState;
  retiredMeasureIds: MeasureId[];
};

export function asProjectId(id: string): ProjectId {
  return id as ProjectId;
}

export function asMeasureId(id: string): MeasureId {
  return id as MeasureId;
}

export function asNoteId(id: string): NoteId {
  return id as NoteId;
}

export function asInstrumentId(id: string): InstrumentId {
  return id as InstrumentId;
}

export function asStaffId(id: string): StaffId {
  return id as StaffId;
}

export function asTrackId(id: string): TrackId {
  return id as TrackId;
}

export function asScoreEventId(id: string): ScoreEventId {
  return id as ScoreEventId;
}

export function asGroupId(id: string): GroupId {
  return id as GroupId;
}

export function asVoiceId(id: string): VoiceId {
  return id as VoiceId;
}

export function asSystemId(id: string): SystemId {
  return id as SystemId;
}

export function asLayoutProfileId(id: string): LayoutProfileId {
  return id as LayoutProfileId;
}

export function asEngravingDirectiveId(id: string): EngravingDirectiveId {
  return id as EngravingDirectiveId;
}

export function asPageTemplateId(id: string): PageTemplateId {
  return id as PageTemplateId;
}
