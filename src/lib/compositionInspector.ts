import { RomanNumeralEngine } from "@/harmony";
import { formatFunctionCode } from "@/lib/chordTimelineDisplay";
import {
  buildContextAiSuggestions,
  cadenceAtMeasure,
  chordExtensionsLabel,
  chordResolutionLabel,
  developmentMapLabel,
  enharmonicLabel,
  keyAreasInRange,
  measureVoiceLeadingScore,
  movementProgressLabel,
  movementThemeCount,
  noteMidiLabel,
  notePlaybackLabel,
  analyzePhraseIntelligence,
  parallelMotionLabel,
  tensionCurveLabel,
  themeLibraryMatch,
  themeTypeLabel,
  themeVariationCount,
  uniqueInstrumentsInRange,
} from "@/lib/inspectorContextAnalysis";
import { detectCadenceLabel } from "@/lib/harmonyTimelineFramework";
import { parseTimeSignature, getMeasureCount } from "@/lib/notationUtils";
import {
  formatTimeSignatureParts,
  getEffectiveKeyAt,
  getEffectiveScoreValuesAt,
  scoreEventRangeBlocks,
} from "@/lib/scoreEvents";
import { findProjectNode, findProjectParent, collectMovements } from "@/lib/projectExplorerTree";
import { measureEndForNode } from "@/lib/projectExplorerMeasure";
import { mapSelectionToInspectorContext, deriveScoreSelection } from "@/lib/inspectorSelectionMapping";
import { selectionTypeToContextKind, parseMeasureId } from "@/lib/scoreSelection";
import { buildSymphonyDashboard, formatScoreDuration } from "@/lib/symphonyDashboard";
import { ACCENT, scoreColor } from "@/lib/designTokens";
import { stageCompletion } from "@/lib/workflowProgress";
import type {
  CompositionInspectorInput,
  CompositionInspectorSnapshot,
  InspectorActionCapabilities,
  InspectorContextKind,
  InspectorFieldDef,
  InstrumentationStatus,
} from "@/types/compositionInspector";
import type { Note, TrackFamily } from "@/types/music";
import type { ProjectNode } from "@/types/projectExplorer";
import type { ScoreSelection } from "@/types/scoreSelection";
import type { TieRelation, TieRelationState } from "@/types/notationTie";
import type { SlurRelation, SlurRelationState } from "@/types/notationSlur";
import type {
  TupletGroup,
  TupletGroupState,
} from "@/types/notationTuplet";
import type { BeamOverrideState } from "@/types/beamOverride";
import { describeSelectedRelation } from "@/lib/notation/relations/notationRelationSelectionCommands";
import { formatTupletRatio } from "@/lib/notation/tupletRatios";
import {
  articulationTargetNoteIds,
  emptyExpressiveMarkState,
  SUPPORTED_ARTICULATION_KINDS,
  type ArticulationKind,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  emptyPerformanceMarkState,
  type PerformanceMarkState,
} from "@/types/performanceMarks";
import {
  canCommitCompositionInspectorEdit,
  canCommitFullScoreInspectorNoteEdit,
  canCommitFullScoreInspectorRelationEdit,
  canCommitFullScoreInspectorExpressiveEdit,
  canCommitFullScoreInspectorHairpinExpressionEdit,
  canCommitFullScoreInspectorPerformanceEdit,
} from "@/lib/fullScoreInteraction/readOnlyMutationPolicy";
import { rationalToBeatInMeasure } from "@/lib/notation/expressive/dynamicRender";
import {
  buildMixedMarkInspectorFields,
} from "@/lib/fullScoreMultiScopeMarks/mixedInspectorValues";

function applyFullScoreReadOnlyInspectorFields(
  fields: InspectorFieldDef[]
): InspectorFieldDef[] {
  return fields.map((f) =>
    f.editable ? { ...f, editable: false, editTarget: undefined } : f
  );
}

/** Keep only allowlisted note fields editable on Full Score (Phase 3D.7). */
function applyFullScoreAllowlistedInspectorFields(
  fields: InspectorFieldDef[]
): InspectorFieldDef[] {
  return fields.map((f) => {
    if (!f.editable) return f;
    if (canCommitFullScoreInspectorNoteEdit("full", f.id)) return f;
    if (canCommitFullScoreInspectorRelationEdit("full", f.id)) return f;
    if (canCommitFullScoreInspectorExpressiveEdit("full", f.id)) return f;
    if (canCommitFullScoreInspectorHairpinExpressionEdit("full", f.id)) return f;
    if (canCommitFullScoreInspectorPerformanceEdit("full", f.id)) return f;
    return { ...f, editable: false, editTarget: undefined };
  });
}

function findArticulationsForSelection(
  marks: ExpressiveMarkState | null | undefined,
  selectedNoteIds: readonly string[]
): { kinds: ArticulationKind[]; placement: MarkPlacement | null } {
  if (!marks || selectedNoteIds.length === 0) {
    return { kinds: [], placement: null };
  }
  const selected = new Set(selectedNoteIds.map(String));
  const kinds: ArticulationKind[] = [];
  let placement: MarkPlacement | null = null;
  for (const mark of Object.values(marks.articulations)) {
    if (
      !articulationTargetNoteIds(mark.target).some((id) => selected.has(id))
    ) {
      continue;
    }
    if (!kinds.includes(mark.kind)) kinds.push(mark.kind);
    placement = mark.placement;
  }
  kinds.sort(
    (a, b) =>
      SUPPORTED_ARTICULATION_KINDS.indexOf(a) -
      SUPPORTED_ARTICULATION_KINDS.indexOf(b)
  );
  return { kinds, placement };
}

function findTieForSelection(
  ties: TieRelationState | null | undefined,
  selectedNoteIds: readonly string[]
): TieRelation | null {
  if (!ties || selectedNoteIds.length === 0) return null;
  const selected = new Set(selectedNoteIds.map(String));
  for (const tie of Object.values(ties.ties)) {
    if (
      selected.has(String(tie.fromNoteId)) ||
      selected.has(String(tie.toNoteId))
    ) {
      return tie;
    }
  }
  return null;
}

function findSlurForSelection(
  slurs: SlurRelationState | null | undefined,
  selectedNoteIds: readonly string[]
): SlurRelation | null {
  if (!slurs || selectedNoteIds.length === 0) return null;
  const selected = new Set(selectedNoteIds.map(String));
  for (const slur of Object.values(slurs.slurs)) {
    if (
      selected.has(String(slur.startNoteId)) ||
      selected.has(String(slur.endNoteId))
    ) {
      return slur;
    }
  }
  return null;
}

function findTupletForSelection(
  tuplets: TupletGroupState | null | undefined,
  selectedNoteIds: readonly string[]
): TupletGroup | null {
  if (!tuplets || selectedNoteIds.length === 0) return null;
  const selected = new Set(selectedNoteIds.map(String));
  for (const tuplet of Object.values(tuplets.tuplets)) {
    if (tuplet.noteIds.some((noteId) => selected.has(String(noteId)))) {
      return tuplet;
    }
  }
  return null;
}

const rn = new RomanNumeralEngine();

const CONTEXT_LABELS: Record<InspectorContextKind, string> = {
  none: "None",
  note: "Note",
  rest: "Rest",
  chord: "Chord",
  measure: "Measure",
  phrase: "Phrase",
  theme: "Theme",
  movement: "Movement",
  track: "Track",
  range: "Range",
  section: "Section",
  symphony: "Symphony",
  tie: "Tie",
  slur: "Slur",
  tuplet: "Tuplet",
  beam: "Beam",
  articulationMark: "Articulation",
  dynamicMark: "Dynamic",
  hairpin: "Hairpin",
  expressionText: "Expression text",
  pedalMark: "Pedal",
  ottavaMark: "Ottava",
  tremoloMark: "Tremolo",
  arpeggioMark: "Arpeggio",
  glissandoMark: "Glissando",
};

function field(
  id: string,
  label: string,
  value: string,
  opts?: Partial<InspectorFieldDef>
): InspectorFieldDef {
  return {
    id,
    label,
    value,
    copyable: true,
    ...opts,
  };
}

function formatKeyLabel(key: string): string {
  if (key.endsWith("m")) return `${key.slice(0, -1)} minor`;
  return `${key} major`;
}

function cadenceInRange(
  measureChords: Record<number, string>,
  start: number,
  end: number,
  key: string
): string {
  const entries = Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord && e.measure >= start && e.measure <= end)
    .sort((a, b) => a.measure - b.measure);

  if (entries.length < 2) return "—";

  const romans = entries.slice(-4).map((e) => {
    try {
      return rn.analyzeChordSymbol(e.chord, key).roman;
    } catch {
      return e.chord;
    }
  });

  return detectCadenceLabel(romans);
}

function instrumentationStatus(input: CompositionInspectorInput): InstrumentationStatus {
  const { complete, progress } = stageCompletion("ORCHESTRATION", {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });

  if (complete) return "Complete";
  if (progress > 0) return "In progress";
  return "Pending";
}

function instrumentationAccent(status: InstrumentationStatus): string | undefined {
  switch (status) {
    case "Complete":
      return ACCENT.success;
    case "In progress":
      return ACCENT.warning;
    default:
      return undefined;
  }
}

function resolveInspectorNode(
  tree: ProjectNode,
  selectedId: string | null,
  themeLibrary?: CompositionInspectorInput["themeLibrary"]
): ProjectNode {
  if (selectedId?.startsWith("draft-")) {
    const draftId = selectedId.slice("draft-".length);
    const entry = themeLibrary?.find((e) => e.id === draftId);
    return {
      id: selectedId,
      name: entry?.name ?? "AI Draft",
      type: "motif",
      measureStart: 0,
      measureEnd: Math.max(0, (entry?.measureCount ?? 4) - 1),
      children: [],
      meta: { colorTag: "#7c3aed" },
    };
  }

  if (selectedId) {
    const found = findProjectNode(tree, selectedId);
    if (found) return found;
  }
  const themeB = findProjectNode(tree, "theme-b");
  if (themeB) return themeB;
  return tree;
}

function findNoteById(
  tracks: CompositionInspectorInput["tracks"],
  activeTrack: TrackFamily,
  noteId: string
): { note: Note; track: TrackFamily } | null {
  const direct = tracks[activeTrack].find((n) => n.id === noteId);
  if (direct) return { note: direct, track: activeTrack };
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    const hit = tracks[family].find((n) => n.id === noteId);
    if (hit) return { note: hit, track: family };
  }
  return null;
}

function noteArticulationLabel(
  note: Note,
  marks?: ExpressiveMarkState | null
): string {
  const fromMarks = findArticulationsForSelection(marks, [note.id]);
  if (fromMarks.kinds.length > 0) {
    return fromMarks.kinds
      .map((kind) => kind.charAt(0).toUpperCase() + kind.slice(1))
      .join(" · ");
  }
  const parts: string[] = [];
  if (note.dotted) parts.push("Dotted");
  if (note.dynamic) parts.push(note.dynamic);
  if (parts.length === 0) return "—";
  return parts.join(" · ");
}

function chordInversionLabel(chord: string): string {
  if (chord.includes("/")) {
    return `Figured · ${chord.split("/")[1]?.trim() ?? "inv."}`;
  }
  return "Root position";
}

function motifFromRange(
  tracks: CompositionInspectorInput["tracks"],
  start: number,
  end: number,
  measureBeats: number
): string {
  const pitches: string[] = [];
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    for (const note of tracks[family]) {
      if (note.velocity <= 0) continue;
      const measure = Math.floor(note.time / measureBeats);
      if (measure >= start && measure <= end) pitches.push(note.pitch);
    }
  }
  if (pitches.length === 0) return "—";
  return pitches.slice(0, 6).join(" · ");
}

function noteOctaveLabel(pitch: string): string {
  const match = pitch.match(/(\d+)$/);
  return match ? match[1]! : "—";
}

function noteVoiceLabel(_note: Note, _track: TrackFamily): string {
  void _note;
  void _track;
  // Default display until voice routing is surfaced in inspector values.
  return "Voice 1";
}

function microtonalLabel(pitch: string): string {
  if (/quarter|\+|-\d+\/\d+/.test(pitch)) return pitch;
  if (pitch.includes("#") || pitch.includes("b")) return "—";
  return "—";
}

function measureValidationSummary(
  input: CompositionInspectorInput,
  measure: number,
  measureBeats: number
): string {
  const issues = input.validationIssues.filter((issue) => {
    const note = input.tracks[issue.track]?.find((n) => n.id === issue.noteId);
    if (!note) return false;
    return Math.floor(note.time / measureBeats) === measure;
  });
  if (issues.length === 0) return "No validation issues";
  const preview = issues
    .slice(0, 2)
    .map((i) => i.message)
    .join(" · ");
  return `${issues.length} issue${issues.length === 1 ? "" : "s"}: ${preview}`;
}

function resolveInspectorContext(
  input: CompositionInspectorInput,
  _node: ProjectNode
): InspectorContextKind {
  if (
    input.selectedPerformanceMark &&
    input.selectedNoteIds.length === 0
  ) {
    const type = input.selectedPerformanceMark.markType;
    if (type === "pedal") return "pedalMark";
    if (type === "ottava") return "ottavaMark";
    if (type === "tremolo") return "tremoloMark";
    if (type === "arpeggio") return "arpeggioMark";
    return "glissandoMark";
  }
  if (
    (input.selectedExpressiveMark ||
      (input.selectedExpressiveMarks &&
        input.selectedExpressiveMarks.length > 0)) &&
    input.selectedNoteIds.length === 0
  ) {
    const type =
      input.selectedExpressiveMark?.markType ??
      input.selectedExpressiveMarks?.[0]?.markType;
    if (type === "articulation") return "articulationMark";
    if (type === "dynamic") return "dynamicMark";
    if (type === "hairpin") return "hairpin";
    return "expressionText";
  }
  if (
    input.selectedNotationRelation &&
    input.selectedNoteIds.length === 0
  ) {
    return input.selectedNotationRelation.relationType;
  }
  const selection = deriveScoreSelection(input);
  return selectionTypeToContextKind(selection.type);
}

function placementLabel(placement: string): string {
  if (placement === "above") return "Above";
  if (placement === "below") return "Below";
  return "Auto";
}

function buildMixedExpressiveMarkFields(
  input: CompositionInspectorInput,
  selectedMarks: readonly NonNullable<
    CompositionInspectorInput["selectedExpressiveMarks"]
  >[number][]
): InspectorFieldDef[] {
  const markType = selectedMarks[0]?.markType;
  if (
    !markType ||
    selectedMarks.some((m) => m.markType !== markType)
  ) {
    return [
      field("selection", "Selection", `${selectedMarks.length} marks`),
      field("mixed-family", "Family", "Mixed", { editable: false }),
    ];
  }

  const marks = input.expressiveMarks ?? emptyExpressiveMarkState();
  const resolved = selectedMarks
    .map((sel) => {
      if (sel.markType === "articulation") return marks.articulations[sel.markId];
      if (sel.markType === "dynamic") return marks.dynamics[sel.markId];
      if (sel.markType === "hairpin") return marks.hairpins[sel.markId];
      return marks.expressionTexts[sel.markId];
    })
    .filter(Boolean);

  if (resolved.length === 0) {
    return [field("selection", "Selection", "Stale marks")];
  }

  const prefix =
    markType === "articulation"
      ? "art"
      : markType === "dynamic"
        ? "dyn"
        : markType === "hairpin"
          ? "hp"
          : "txt";

  const mixed = buildMixedMarkInspectorFields({
    family: markType,
    fields: [
      {
        id: `${prefix}-kind`,
        label: markType === "expressionText" ? "Category" : "Kind",
        values: resolved.map((m) =>
          m && "kind" in m
            ? String(m.kind)
            : m && "category" in m
              ? String(m.category)
              : "—"
        ),
      },
      {
        id: `${prefix}-placement`,
        label: "Placement",
        values: resolved.map((m) =>
          m && "placement" in m ? placementLabel(String(m.placement)) : "—"
        ),
      },
    ],
  });

  return [
    field("selection", "Selection", `${resolved.length} ${markType} marks`),
    ...mixed.map((row) =>
      field(row.id, row.label, row.value, {
        editable: row.editable,
        editKind: "text",
        editTarget: row.editable
          ? {
              type: "expressiveMark",
              property: row.id.includes("placement") ? "placement" : "kind",
            }
          : undefined,
      })
    ),
  ];
}

function dynamicAnchorLabel(
  mark: NonNullable<
    ReturnType<typeof emptyExpressiveMarkState>["dynamics"][string]
  >
): string {
  const beat = rationalToBeatInMeasure(mark.anchor.position);
  return `${String(mark.anchor.measureId)} · beat ${beat.toFixed(2)} · ${String(mark.anchor.staffId)}`;
}

function buildExpressiveMarkFields(
  input: CompositionInspectorInput
): InspectorFieldDef[] {
  const multi = input.selectedExpressiveMarks?.filter(Boolean) ?? [];
  if (multi.length > 1) {
    return buildMixedExpressiveMarkFields(input, multi);
  }
  const selected = input.selectedExpressiveMark ?? multi[0] ?? null;
  if (!selected) {
    return [field("selection", "Selection", "—")];
  }
  const marks = input.expressiveMarks ?? emptyExpressiveMarkState();
  const edit = {
    editable: true as const,
    editKind: "text" as const,
  };

  if (selected.markType === "articulation") {
    const mark = marks.articulations[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale articulation")];
    return [
      field("art-kind", "Kind", mark.kind, {
        ...edit,
        editTarget: { type: "expressiveMark", property: "kind" },
      }),
      field("art-placement", "Placement", placementLabel(mark.placement), {
        ...edit,
        editTarget: { type: "expressiveMark", property: "placement" },
      }),
      field("art-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "expressiveMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (selected.markType === "dynamic") {
    const mark = marks.dynamics[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale dynamic")];
    return [
      field("dyn-kind", "Kind", mark.kind, {
        ...edit,
        editTarget: { type: "expressiveMark", property: "kind" },
      }),
      field("dyn-anchor", "Anchor", dynamicAnchorLabel(mark)),
      field("dyn-placement", "Placement", placementLabel(mark.placement), {
        ...edit,
        editTarget: { type: "expressiveMark", property: "placement" },
      }),
      field("dyn-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "expressiveMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (selected.markType === "hairpin") {
    const mark = marks.hairpins[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale hairpin")];
    return [
      field("hp-kind", "Kind", mark.kind, {
        ...edit,
        editTarget: { type: "expressiveMark", property: "kind" },
      }),
      field("hp-placement", "Placement", placementLabel(mark.placement), {
        ...edit,
        editTarget: { type: "expressiveMark", property: "placement" },
      }),
      field("hp-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "expressiveMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  const mark = marks.expressionTexts[selected.markId];
  if (!mark) return [field("selection", "Selection", "Stale expression text")];
  return [
    field("txt-text", "Text", mark.text, {
      ...edit,
      editTarget: { type: "expressiveMark", property: "text" },
    }),
    field("txt-category", "Category", mark.category, {
      ...edit,
      editTarget: { type: "expressiveMark", property: "category" },
    }),
    field("txt-placement", "Placement", placementLabel(mark.placement), {
      ...edit,
      editTarget: { type: "expressiveMark", property: "placement" },
    }),
    field("txt-style", "Style", mark.textStyle, {
      ...edit,
      editTarget: { type: "expressiveMark", property: "style" },
    }),
    field("txt-remove", "Remove", "Delete", {
      editable: true,
      editKind: "toggle",
      editTarget: { type: "expressiveMark", property: "remove" },
      copyable: false,
    }),
  ];
}

function buildPerformanceMarkFields(
  input: CompositionInspectorInput
): InspectorFieldDef[] {
  const selected = input.selectedPerformanceMark;
  if (!selected) {
    return [field("selection", "Selection", "—")];
  }
  const marks = input.performanceMarks ?? emptyPerformanceMarkState();
  const edit = {
    editable: true as const,
    editKind: "text" as const,
  };

  if (selected.markType === "pedal") {
    const mark = marks.pedals[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale pedal")];
    return [
      field("pedal-kind", "Kind", mark.kind, {
        ...edit,
        editTarget: { type: "performanceMark", property: "kind" },
      }),
      field("pedal-style", "Style", mark.style, {
        ...edit,
        editTarget: { type: "performanceMark", property: "style" },
      }),
      field("pedal-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "performanceMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (selected.markType === "ottava") {
    const mark = marks.ottavas[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale ottava")];
    return [
      field("ottava-kind", "Kind", mark.kind, {
        ...edit,
        editTarget: { type: "performanceMark", property: "kind" },
      }),
      field("ottava-placement", "Placement", placementLabel(mark.placement), {
        ...edit,
        editTarget: { type: "performanceMark", property: "placement" },
      }),
      field("ottava-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "performanceMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (selected.markType === "tremolo") {
    const mark = marks.tremolos[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale tremolo")];
    return [
      field("tremolo-strokes", "Strokes", String(mark.strokes), {
        ...edit,
        editTarget: { type: "performanceMark", property: "strokes" },
      }),
      field("tremolo-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "performanceMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (selected.markType === "arpeggio") {
    const mark = marks.arpeggios[selected.markId];
    if (!mark) return [field("selection", "Selection", "Stale arpeggio")];
    return [
      field("arp-direction", "Direction", mark.direction, {
        ...edit,
        editTarget: { type: "performanceMark", property: "direction" },
      }),
      field("arp-style", "Style", mark.style, {
        ...edit,
        editTarget: { type: "performanceMark", property: "style" },
      }),
      field("arp-spans", "Spans staves", mark.spansStaves ? "Yes" : "No", {
        ...edit,
        editTarget: { type: "performanceMark", property: "spansStaves" },
      }),
      field("arp-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "performanceMark", property: "remove" },
        copyable: false,
      }),
    ];
  }

  const mark = marks.glissandos[selected.markId];
  if (!mark) return [field("selection", "Selection", "Stale glissando")];
  return [
    field("gliss-kind", "Kind", mark.kind, {
      ...edit,
      editTarget: { type: "performanceMark", property: "kind" },
    }),
    field("gliss-line", "Line style", mark.lineStyle, {
      ...edit,
      editTarget: { type: "performanceMark", property: "lineStyle" },
    }),
    field("gliss-text", "Text", mark.text, {
      ...edit,
      editTarget: { type: "performanceMark", property: "text" },
    }),
    field("gliss-remove", "Remove", "Delete", {
      editable: true,
      editKind: "toggle",
      editTarget: { type: "performanceMark", property: "remove" },
      copyable: false,
    }),
  ];
}

function buildRelationFields(input: CompositionInspectorInput): InspectorFieldDef[] {
  const selected = input.selectedNotationRelation;
  if (!selected) {
    return [field("selection", "Selection", "—")];
  }

  const described = describeSelectedRelation(selected, {
    ties: input.ties,
    slurs: input.slurs,
    tuplets: input.tuplets,
    beamOverrides: input.beamOverrides,
  });
  if (!described) {
    return [field("selection", "Selection", "Stale relation")];
  }

  if (described.relationType === "tie") {
    return [
      field(
        "tie-placement",
        "Placement",
        described.placement === "auto"
          ? "Auto"
          : described.placement === "above"
            ? "Above"
            : "Below",
        {
          editable: true,
          editKind: "text",
          editTarget: { type: "tie", property: "placement" },
        }
      ),
      field("tie-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "tie", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (described.relationType === "slur") {
    return [
      field(
        "slur-placement",
        "Placement",
        described.placement === "auto"
          ? "Auto"
          : described.placement === "above"
            ? "Above"
            : "Below",
        {
          editable: true,
          editKind: "text",
          editTarget: { type: "slur", property: "placement" },
        }
      ),
      field("slur-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "slur", property: "remove" },
        copyable: false,
      }),
    ];
  }

  if (described.relationType === "tuplet") {
    return [
      field("tuplet-ratio", "Ratio", described.ratio ?? "—"),
      field(
        "tuplet-bracket",
        "Bracket",
        described.bracket === "auto"
          ? "Auto"
          : described.bracket === "show"
            ? "Show"
            : "Hide",
        {
          editable: true,
          editKind: "text",
          editTarget: { type: "tuplet", property: "bracket" },
        }
      ),
      field(
        "tuplet-number",
        "Number display",
        described.numberDisplay === "number" ? "Number" : "Ratio",
        {
          editable: true,
          editKind: "text",
          editTarget: { type: "tuplet", property: "numberDisplay" },
        }
      ),
      field("tuplet-remove", "Remove", "Delete", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "tuplet", property: "remove" },
        copyable: false,
      }),
    ];
  }

  return [
    field(
      "beam-mode",
      "Mode",
      described.beamMode === "break" ? "Break" : "Join"
    ),
    field("beam-remove", "Remove", "Delete override", {
      editable: true,
      editKind: "toggle",
      editTarget: { type: "beam", property: "remove" },
      copyable: false,
    }),
    field("beam-restore", "Restore automatic", "Restore", {
      editable: true,
      editKind: "toggle",
      editTarget: { type: "beam", property: "restoreAuto" },
      copyable: false,
    }),
  ];
}

function buildNoteFields(input: CompositionInspectorInput): InspectorFieldDef[] {
  const ids = input.selectedNoteIds;
  if (ids.length === 1) {
    const hit = findNoteById(input.tracks, input.activeTrack, ids[0]!);
    if (!hit) return [field("selection", "Selection", "—")];
    const { note, track } = hit;
    const fields: InspectorFieldDef[] = [
      field("pitch", "Pitch", note.pitch, {
        accent: ACCENT.control,
        editable: true,
        editKind: "text",
        editTarget: { type: "note", property: "pitch" },
      }),
      field("octave", "Octave", noteOctaveLabel(note.pitch)),
      field(
        "duration",
        "Duration",
        note.writtenDuration
          ? `${note.writtenDuration}${note.dotted ? "." : ""}`
          : `${note.duration} beats`,
        {
          editable: true,
          editKind: "text",
          editTarget: { type: "note", property: "duration" },
        }
      ),
      field("voice", "Voice", noteVoiceLabel(note, track), {
        editable: true,
        editKind: "number",
        editTarget: { type: "voice", property: "ordinal" },
      }),
    ];

    const tie = findTieForSelection(input.ties, ids);
    if (tie) {
      fields.push(
        field(
          "tie-placement",
          "Tie",
          tie.placement === "auto"
            ? "Auto"
            : tie.placement === "above"
              ? "Above"
              : "Below",
          {
            editable: true,
            editKind: "text",
            editTarget: { type: "tie", property: "placement" },
          }
        )
      );
    }

    const slur = findSlurForSelection(input.slurs, ids);
    if (slur) {
      fields.push(
        field(
          "slur-placement",
          "Slur",
          slur.placement === "auto"
            ? "Auto"
            : slur.placement === "above"
              ? "Above"
              : "Below",
          {
            editable: true,
            editKind: "text",
            editTarget: { type: "slur", property: "placement" },
          }
        )
      );
    }

    const tuplet = findTupletForSelection(input.tuplets, ids);
    if (tuplet) {
      fields.push(
        field(
          "tuplet-ratio",
          "Tuplet",
          formatTupletRatio({
            actualNotes: tuplet.actualNotes,
            normalNotes: tuplet.normalNotes,
          })
        ),
        field(
          "tuplet-bracket",
          "Tuplet Bracket",
          tuplet.bracket === "auto"
            ? "Auto"
            : tuplet.bracket === "show"
              ? "Show"
              : "Hide",
          {
            editable: true,
            editKind: "text",
            editTarget: { type: "tuplet", property: "bracket" },
          }
        ),
        field(
          "tuplet-number",
          "Tuplet Number",
          tuplet.numberDisplay === "number" ? "Number" : "Ratio",
          {
            editable: true,
            editKind: "text",
            editTarget: { type: "tuplet", property: "numberDisplay" },
          }
        )
      );
    }

    fields.push(
      field("velocity", "Playback Velocity", String(note.velocity), {
        editable: true,
        editKind: "number",
        editTarget: { type: "note", property: "velocity" },
      }),
      field(
        "articulation",
        "Articulation",
        noteArticulationLabel(note, input.expressiveMarks)
      )
    );

    if (input.layoutMode === "part") {
      const art = findArticulationsForSelection(
        input.expressiveMarks ?? emptyExpressiveMarkState(),
        ids
      );
      for (const kind of SUPPORTED_ARTICULATION_KINDS) {
        const present = art.kinds.includes(kind);
        fields.push(
          field(
            `articulation-${kind}`,
            kind.charAt(0).toUpperCase() + kind.slice(1),
            present ? "On" : "Off",
            {
              editable: true,
              editKind: "toggle",
              editTarget: {
                type: "articulation",
                property: present ? "remove" : "add",
                kind,
              },
            }
          )
        );
      }
      if (art.kinds.length > 0) {
        fields.push(
          field(
            "articulation-placement",
            "Articulation Placement",
            art.placement === "above"
              ? "Above"
              : art.placement === "below"
                ? "Below"
                : "Auto",
            {
              editable: true,
              editKind: "text",
              editTarget: { type: "articulation", property: "placement" },
            }
          )
        );
      }
    }

    fields.push(
      field("dynamics", "Dynamics", note.dynamic ?? "mf", {
        editable: true,
        editKind: "text",
        editTarget: { type: "note", property: "dynamic" },
      }),
      field("accent", "Accent", note.accent ? "Marcato" : "—", {
        editable: true,
        editKind: "toggle",
        editTarget: { type: "note", property: "accent" },
      }),
      field("microtonal", "Microtonal Alteration", microtonalLabel(note.pitch)),
      field("enharmonic", "Enharmonic Spelling", enharmonicLabel(note.pitch)),
      field(
        "midi-playback",
        "MIDI Playback",
        `${noteMidiLabel(note.pitch)} · ${notePlaybackLabel(note, input.globalSettings.tempo)}`
      )
    );
    return fields;
  }

  return [
    field("selection", "Selection", `${ids.length} notes`),
    ...(input.layoutMode === "full"
      ? buildFullScoreMixedNoteFields(input, ids)
      : [field("track", "Track", input.activeTrack)]),
  ];
}

function uniqueOrMixed(values: string[]): string {
  const uniq = [...new Set(values)];
  if (uniq.length === 0) return "—";
  if (uniq.length === 1) return uniq[0]!;
  return "Mixed";
}

function buildFullScoreMixedNoteFields(
  input: CompositionInspectorInput,
  ids: readonly string[]
): InspectorFieldDef[] {
  const notes = ids
    .map((id) => findNoteById(input.tracks, input.activeTrack, id)?.note)
    .filter((n): n is NonNullable<typeof n> => Boolean(n));
  if (notes.length === 0) return [field("track", "Track", input.activeTrack)];

  const pitch = uniqueOrMixed(notes.map((n) => n.pitch));
  const duration = uniqueOrMixed(
    notes.map((n) =>
      n.writtenDuration
        ? `${n.writtenDuration}${n.dotted ? "." : ""}`
        : `${n.duration} beats`
    )
  );
  const voice = uniqueOrMixed(
    notes.map((n) => {
      const hit = findNoteById(input.tracks, input.activeTrack, n.id);
      return hit ? noteVoiceLabel(n, hit.track) : "—";
    })
  );

  return [
    field("pitch", "Pitch", pitch, {
      accent: ACCENT.control,
      editable: pitch !== "Mixed",
      editKind: "text",
      editTarget: { type: "note", property: "pitch" },
    }),
    field("duration", "Duration", duration, {
      editable: duration !== "Mixed",
      editKind: "text",
      editTarget: { type: "note", property: "duration" },
    }),
    field("voice", "Voice", voice, {
      editable: voice !== "Mixed",
      editKind: "number",
      editTarget: { type: "voice", property: "ordinal" },
    }),
  ];
}

function buildRestFields(input: CompositionInspectorInput): InspectorFieldDef[] {
  const ids = input.selectedNoteIds;
  if (ids.length === 1) {
    const hit = findNoteById(input.tracks, input.activeTrack, ids[0]!);
    if (!hit) return [field("selection", "Selection", "—")];
    const { note, track } = hit;
    const { measureBeats } = parseTimeSignature(input.timeSignature);
    const measure = Math.floor(note.time / measureBeats);
    return [
      field("type", "Type", "Rest"),
      field(
        "duration",
        "Duration",
        note.writtenDuration
          ? `${note.writtenDuration}${note.dotted ? "." : ""}`
          : `${note.duration} beats`
      ),
      field("voice", "Voice", noteVoiceLabel(note, track), {
        editable: true,
        editKind: "number",
        editTarget: { type: "voice", property: "ordinal" },
      }),
      field("measure", "Measure", `m${measure + 1}`),
      field("position", "Beat", String((note.time % measureBeats).toFixed(2))),
    ];
  }
  return [
    field("selection", "Selection", `${ids.length} rests`),
    field("track", "Track", input.activeTrack),
  ];
}

function buildMeasureFields(
  input: CompositionInspectorInput,
  measureBeats: number
): InspectorFieldDef[] {
  const measure = input.activeMeasure ?? 0;
  const effective = input.scoreEvents
    ? getEffectiveScoreValuesAt(input.scoreEvents, measure, 0, {
        tempo: input.globalSettings.tempo,
        key: input.globalSettings.key,
        timeSignature: input.timeSignature,
      })
    : null;
  const chord = input.measureChords[measure]?.trim() ?? "—";
  const fields: InspectorFieldDef[] = [field("measure", "Measure", `m${measure + 1}`)];

  fields.push(
    field(
      "tempo",
      "Effective Tempo",
      effective
        ? `${effective.tempo.bpm} BPM${effective.tempo.text ? ` · ${effective.tempo.text}` : ""}`
        : `${input.globalSettings.tempo} BPM`
    ),
    field(
      "key",
      "Effective Key",
      effective
        ? formatKeyLabel(effective.keySignature.key)
        : formatKeyLabel(input.globalSettings.key)
    ),
    field(
      "meter",
      "Effective Meter",
      effective
        ? formatTimeSignatureParts(
            effective.timeSignature.numerator,
            effective.timeSignature.denominator
          )
        : input.timeSignature
    ),
    field("clef", "Clef", effective?.clef.clef ?? "treble"),
    field("barline", "Barline", measure === 0 ? "Double (start)" : "Single"),
    field("harmony", "Local Harmony", chord, {
      editable: true,
      editKind: "text",
      editTarget: { type: "chord", property: "symbol" },
    })
  );

  if (effective?.rehearsalMark) {
    fields.push(field("rehearsal", "Rehearsal Mark", effective.rehearsalMark.label));
  }

  fields.push(
    field(
      "validation",
      "AI Validation Summary",
      measureValidationSummary(input, measure, measureBeats)
    )
  );

  return fields;
}

function buildMeasureScoreContextFields(
  input: CompositionInspectorInput
): InspectorFieldDef[] {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  return buildMeasureFields(input, measureBeats);
}

function buildChordFields(input: CompositionInspectorInput, key: string): InspectorFieldDef[] {
  const measure = input.activeMeasure ?? 0;
  const effectiveKey = input.scoreEvents
    ? getEffectiveKeyAt(input.scoreEvents, measure, 0, key).key
    : key;
  const chord = input.measureChords[measure]?.trim() ?? "";
  const { measureBeats } = parseTimeSignature(input.timeSignature);

  if (!chord) {
    return [
      field("measure", "Measure", `m${measure + 1}`),
      field("chord", "Chord Name", "—", {
        editable: true,
        editKind: "text",
        editTarget: { type: "chord", property: "symbol" },
      }),
    ];
  }

  const parallelWarning = parallelMotionLabel(
    input.tracks,
    measure,
    measure,
    measureBeats
  );

  try {
    const analysis = rn.analyzeChordSymbol(chord, effectiveKey);
    const vlScore = measureVoiceLeadingScore(
      input.tracks,
      measure,
      measureBeats,
      effectiveKey
    );
    return [
      field("chord", "Chord Name", chord, {
        accent: ACCENT.control,
        editable: true,
        editKind: "text",
        editTarget: { type: "chord", property: "symbol" },
      }),
      field("roman", "Roman Numeral", analysis.roman || "—"),
      field("function", "Harmonic Function", formatFunctionCode(analysis.function)),
      field("inversion", "Inversion", chordInversionLabel(chord)),
      field("extensions", "Extensions", chordExtensionsLabel(chord)),
      field("cadence", "Cadence Role", cadenceAtMeasure(input.measureChords, measure, effectiveKey)),
      field("voice-leading-score", "Voice-leading Score", String(vlScore), {
        accent: scoreColor(vlScore, "neutral"),
      }),
      field("parallel-motion", "Parallel Motion", parallelWarning, {
        accent: parallelWarning.includes("detected") ? ACCENT.warning : undefined,
      }),
      field("resolution", "Expected Resolution", chordResolutionLabel(input.measureChords, measure, effectiveKey)),
      field("enharmonic", "Enharmonic analysis", enharmonicLabel(chord)),
    ];
  } catch {
    return [
      field("chord", "Chord Name", chord, {
        editable: true,
        editKind: "text",
        editTarget: { type: "chord", property: "symbol" },
      }),
      field("roman", "Roman Numeral", "—"),
      field("function", "Harmonic Function", "—"),
      field("inversion", "Inversion", chordInversionLabel(chord)),
      field("extensions", "Extensions", chordExtensionsLabel(chord)),
      field("cadence", "Cadence Role", cadenceAtMeasure(input.measureChords, measure, effectiveKey)),
      field("voice-leading-score", "Voice-leading Score", "—"),
      field("parallel-motion", "Parallel Motion", parallelWarning),
      field("resolution", "Expected Resolution", chordResolutionLabel(input.measureChords, measure, effectiveKey)),
      field("enharmonic", "Enharmonic analysis", enharmonicLabel(chord)),
    ];
  }
}

function buildPhraseFields(
  input: CompositionInspectorInput,
  node: ProjectNode,
  measureEnd: number,
  key: string,
  measureBeats: number
): { fields: InspectorFieldDef[]; scores: CompositionInspectorSnapshot["scores"]; tensionCurve: string } {
  const length = Math.max(1, measureEnd - node.measureStart + 1);
  const analysis = analyzePhraseIntelligence(
    input.tracks,
    input.measureChords,
    input.timeSignature,
    input.themeLibrary,
    input.leitmotif,
    input.harmonySystemId,
    input.globalSettings,
    input.tempoWord,
    node.measureStart,
    measureEnd,
    measureBeats
  );
  const tensionCurve = tensionCurveLabel(
    input.measureChords,
    node.measureStart,
    measureEnd,
    key
  );

  return {
    fields: [
      field("length", "Length", `${length} measure${length === 1 ? "" : "s"}`),
      field("motif", "Motif Source", input.leitmotif?.trim() || motifFromRange(input.tracks, node.measureStart, measureEnd, measureBeats), {
        editable: true,
        editKind: "text",
        editTarget: { type: "leitmotif" },
      }),
      field("cadence", "Cadence", cadenceInRange(input.measureChords, node.measureStart, measureEnd, key)),
      field("harmony-score", "Harmony Score", String(analysis.harmonyScore), {
        accent: scoreColor(analysis.harmonyScore, "harmony"),
      }),
      field("counterpoint-score", "Counterpoint Score", String(analysis.counterpointScore), {
        accent: scoreColor(analysis.counterpointScore, "neutral"),
      }),
      field("tension-level", "Tension Level", `${analysis.tensionLevel}/100`),
      field("tension-curve", "Tension Curve", tensionCurve),
      field(
        "orchestration",
        "Orchestration Coverage",
        uniqueInstrumentsInRange(input.tracks, node.measureStart, measureEnd, measureBeats)
      ),
    ],
    scores: {
      harmony: analysis.harmonyScore,
      counterpoint: analysis.counterpointScore,
      complexity: analysis.complexity,
    },
    tensionCurve,
  };
}

function buildThemeFields(
  input: CompositionInspectorInput,
  node: ProjectNode,
  measureEnd: number,
  measureBeats: number,
  key: string
): InspectorFieldDef[] {
  const entry = themeLibraryMatch(input.themeLibrary, node);
  const length = Math.max(1, measureEnd - node.measureStart + 1);

  return [
    field("theme-type", "Theme Type", themeTypeLabel(node, entry)),
    field("transformation", "Transformation", entry?.aiGoal?.replace(/_/g, " ") ?? "Original"),
    field("variation-count", "Variation Count", String(themeVariationCount(input.themeLibrary, entry))),
    field("instrumentation", "Instrumentation", uniqueInstrumentsInRange(input.tracks, node.measureStart, measureEnd, measureBeats)),
    field("key-areas", "Key Areas", keyAreasInRange(input.measureChords, node.measureStart, measureEnd, key)),
    field("development-map", "Development Map", developmentMapLabel(node)),
    field("length", "Length", `${length} measure${length === 1 ? "" : "s"}`),
    field("cadence", "Cadence", cadenceInRange(input.measureChords, node.measureStart, measureEnd, key)),
  ];
}

function sectionEndMeasure(
  siblings: ProjectNode[],
  index: number,
  totalMeasures: number,
  movement?: ProjectNode
): number {
  const next = siblings[index + 1];
  if (next) return Math.max(0, next.measureStart - 1);
  if (movement) {
    const movIndex = movement.children.indexOf(siblings[index]!);
    const nextMovSibling = movement.children[movIndex + 1];
    if (nextMovSibling) return nextMovSibling.measureStart - 1;
  }
  return totalMeasures - 1;
}

function buildMovementFields(
  input: CompositionInspectorInput,
  node: ProjectNode,
  totalMeasures: number,
  instrumentation: InstrumentationStatus
): InspectorFieldDef[] {
  const sections = node.children.filter((c) => c.type === "section");
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const movEnd = measureEndForNode(input.projectTree, node, totalMeasures);
  const movBeats = Math.max(1, (movEnd - node.measureStart + 1) * measureBeats);
  const key = input.globalSettings.key || "C";

  const tempoMap = input.scoreEvents?.tempoEvents.length
    ? scoreEventRangeBlocks(
        input.scoreEvents.tempoEvents,
        totalMeasures,
        (event) => `m${parseMeasureId(event.position.measureId) + 1}: ${event.bpm}`,
        (event) => String(event.bpm),
        "",
        "Tempo"
      )
        .map((block) => block.label)
        .join(" · ")
    : sections
        .map((sec, index) => {
          const end = sectionEndMeasure(sections, index, totalMeasures, node);
          return `m${sec.measureStart + 1}–${end + 1}: ${input.globalSettings.tempo} ${input.tempoWord}`;
        })
        .join(" · ");

  const keyMap = input.scoreEvents?.keySignatureEvents.length
    ? scoreEventRangeBlocks(
        input.scoreEvents.keySignatureEvents,
        totalMeasures,
        (event) => `${event.key} @ m${parseMeasureId(event.position.measureId) + 1}`,
        (event) => event.key,
        "",
        "Key"
      )
        .map((block) => block.label)
        .join(" · ")
    : sections
        .map((sec, index) => {
          const end = sectionEndMeasure(sections, index, totalMeasures, node);
          const cadence = cadenceInRange(input.measureChords, sec.measureStart, end, key);
          return `${sec.name}: ${formatKeyLabel(key)}${cadence !== "—" ? ` (${cadence})` : ""}`;
        })
        .join(" · ");

  return [
    field("tempo-map", "Tempo Map", tempoMap || `${input.globalSettings.tempo} ${input.tempoWord}`),
    field("key-map", "Key Map", keyMap || formatKeyLabel(key)),
    field("duration", "Duration", formatScoreDuration(movBeats, input.timeSignature)),
    field("sections", "Number of Sections", String(sections.length)),
    field("themes", "Themes", String(movementThemeCount(node))),
    field("instrumentation", "Instrumentation Coverage", instrumentation, {
      accent: instrumentationAccent(instrumentation),
    }),
    field("progress", "Composition Progress", movementProgressLabel(input.step)),
  ];
}

function buildRangeFields(input: CompositionInspectorInput): InspectorFieldDef[] {
  const selection = deriveScoreSelection(input);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const start = selection.range
    ? parseMeasureId(selection.range.startMeasureId)
    : 0;
  const end = selection.range ? parseMeasureId(selection.range.endMeasureId) : start;
  const length = Math.max(1, end - start + 1);
  const key = input.globalSettings.key || "C";

  return [
    field("selection", "Selection", `${selection.ids.length} notes`),
    field("range", "Measure Range", `m${start + 1}–${end + 1}`),
    field("length", "Length", `${length} measure${length === 1 ? "" : "s"}`),
    field(
      "instrumentation",
      "Instrumentation",
      uniqueInstrumentsInRange(input.tracks, start, end, measureBeats)
    ),
    field("cadence", "Cadence", cadenceInRange(input.measureChords, start, end, key)),
    field(
      "parallel-motion",
      "Parallel Motion",
      parallelMotionLabel(input.tracks, start, end, measureBeats)
    ),
  ];
}

function buildTrackFields(input: CompositionInspectorInput): InspectorFieldDef[] {
  const track = input.activeTrack;
  const notes = input.tracks[track].filter((n) => n.velocity > 0);
  const instruments = new Set(notes.map((n) => n.instrument));
  return [
    field("track", "Track", track),
    field("notes", "Note Count", String(notes.length)),
    field("instruments", "Instruments", instruments.size ? [...instruments].join(", ") : "—"),
    field("family", "Orchestra Family", track.charAt(0).toUpperCase() + track.slice(1)),
  ];
}

function buildNoneFields(): InspectorFieldDef[] {
  return [
    field("hint", "Selection", "Select a note, measure, or project item"),
    field("tip", "Tip", "Click the score, Chord Timeline, or Project Explorer"),
  ];
}

function buildSectionFields(
  length: number,
  key: string,
  cadence: string,
  durationValue: string,
  instrumentation: InstrumentationStatus
): InspectorFieldDef[] {
  return [
    field("length", "Length", `${length} measure${length === 1 ? "" : "s"}`),
    field("duration", "Duration", durationValue),
    field("key", "Key", formatKeyLabel(key), { accent: ACCENT.success }),
    field("cadence", "Cadence", cadence),
    field("instrumentation", "Instrumentation", instrumentation, {
      accent: instrumentationAccent(instrumentation),
    }),
  ];
}

function contextTitle(
  contextKind: InspectorContextKind,
  node: ProjectNode,
  input: CompositionInspectorInput
): string {
  if (contextKind === "note" || contextKind === "rest") {
    if (input.selectedNoteIds.length === 1) {
      const hit = findNoteById(input.tracks, input.activeTrack, input.selectedNoteIds[0]!);
      if (contextKind === "rest") return `Rest · m${input.activeMeasure != null ? input.activeMeasure + 1 : "?"}`;
      return hit?.note.pitch ?? "Note";
    }
    return `${input.selectedNoteIds.length} ${contextKind === "rest" ? "rests" : "notes"}`;
  }
  if (contextKind === "chord") {
    const measure = input.activeMeasure ?? 0;
    const chord = input.measureChords[measure];
    return chord ? `${chord} · m${measure + 1}` : `Measure ${measure + 1}`;
  }
  if (contextKind === "measure") {
    const measure = input.activeMeasure ?? 0;
    return `Measure ${measure + 1}`;
  }
  if (contextKind === "range") {
    const selection = deriveScoreSelection(input);
    if (selection.range) {
      const start = parseMeasureId(selection.range.startMeasureId);
      const end = parseMeasureId(selection.range.endMeasureId);
      return `Range · m${start + 1}–${end + 1}`;
    }
    return `${input.selectedNoteIds.length} notes`;
  }
  if (contextKind === "track") {
    return `${input.activeTrack.charAt(0).toUpperCase()}${input.activeTrack.slice(1)} track`;
  }
  if (contextKind === "none") {
    return "No selection";
  }
  if (
    contextKind === "tie" ||
    contextKind === "slur" ||
    contextKind === "tuplet" ||
    contextKind === "beam"
  ) {
    const described = input.selectedNotationRelation
      ? describeSelectedRelation(input.selectedNotationRelation, {
          ties: input.ties,
          slurs: input.slurs,
          tuplets: input.tuplets,
          beamOverrides: input.beamOverrides,
        })
      : null;
    return described?.title ?? CONTEXT_LABELS[contextKind];
  }
  if (
    contextKind === "articulationMark" ||
    contextKind === "dynamicMark" ||
    contextKind === "hairpin" ||
    contextKind === "expressionText" ||
    contextKind === "pedalMark" ||
    contextKind === "ottavaMark" ||
    contextKind === "tremoloMark" ||
    contextKind === "arpeggioMark" ||
    contextKind === "glissandoMark"
  ) {
    return CONTEXT_LABELS[contextKind];
  }
  return node.name;
}

export function buildInspectorActionCapabilities(
  contextKind: InspectorContextKind,
  options: {
    historyPastLength: number;
    editableFieldCount: number;
    layoutMode?: "part" | "full";
  }
): InspectorActionCapabilities {
  const hasContext = contextKind !== "none";
  const fullScoreReadOnly =
    options.layoutMode === "full"
      ? options.editableFieldCount === 0
      : !canCommitCompositionInspectorEdit(options.layoutMode);
  const canEdit =
    !fullScoreReadOnly && options.editableFieldCount > 0;
  const canUndo = options.layoutMode !== "full" && !fullScoreReadOnly && options.historyPastLength > 0;
  const canImprove =
    options.layoutMode !== "full" &&
    !fullScoreReadOnly &&
    contextKind !== "none" &&
    contextKind !== "track";

  return {
    edit: canEdit
      ? { enabled: true }
      : {
          enabled: false,
          reason:
            options.layoutMode === "full" && options.editableFieldCount === 0
              ? "No allowlisted Full Score fields for this selection"
              : fullScoreReadOnly
                ? "Full Score is read-only"
                : "No editable fields for this selection",
        },
    copy: hasContext
      ? { enabled: true }
      : { enabled: false, reason: "Select an object to copy its properties" },
    undo: canUndo
      ? { enabled: true }
      : {
          enabled: false,
          reason:
            options.layoutMode === "full"
              ? "Full Score undo uses score history chrome"
              : fullScoreReadOnly
                ? "Full Score is read-only"
                : "Nothing to undo",
        },
    history: hasContext
      ? { enabled: true }
      : { enabled: false, reason: "Inspector history appears after edits" },
    explain: hasContext
      ? { enabled: true }
      : { enabled: false, reason: "Select an object to explain" },
    improve: canImprove
      ? { enabled: true }
      : {
          enabled: false,
          reason:
            options.layoutMode === "full"
              ? "AI improve is not available in Full Score yet"
              : fullScoreReadOnly
                ? "Full Score is read-only"
                : contextKind === "track"
                  ? "AI improve is not available for track overview"
                  : "Select a score object to improve",
        },
  };
}

export { mapSelectionToInspectorContext, selectionContextFromInput } from "@/lib/inspectorSelectionMapping";

export function buildCompositionInspector(
  input: CompositionInspectorInput
): CompositionInspectorSnapshot {
  const node = resolveInspectorNode(
    input.projectTree,
    input.selectedProjectNodeId,
    input.themeLibrary
  );
  const key =
    input.scoreEvents && input.activeMeasure != null
      ? getEffectiveKeyAt(
          input.scoreEvents,
          input.activeMeasure,
          0,
          input.globalSettings.key || "C"
        ).key
      : input.globalSettings.key || "C";
  const strings = input.tracks.strings.filter((n) => n.velocity > 0);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const totalMeasures = Math.max(1, getMeasureCount(strings, measureBeats, 8));
  const measureEnd = measureEndForNode(input.projectTree, node, totalMeasures);
  const length = Math.max(1, measureEnd - node.measureStart + 1);
  const cadence = cadenceInRange(input.measureChords, node.measureStart, measureEnd, key);
  const instrumentation = instrumentationStatus(input);

  const dashboard = buildSymphonyDashboard({
    projectTree: input.projectTree,
    selectedProjectNodeId: node.id,
    tracks: input.tracks,
    globalSettings: input.globalSettings,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    tempoWord: input.tempoWord,
    leitmotif: input.leitmotif,
    themeLibrary: input.themeLibrary,
    harmonySystemId: input.harmonySystemId,
    aiPrompt: input.aiPrompt,
    step: input.step,
    validationIssues: input.validationIssues,
  });

  const harmonyMetric = dashboard.qualityMetrics.metrics.find((m) => m.id === "harmony");
  const counterpointMetric = dashboard.qualityMetrics.metrics.find((m) => m.id === "counterpoint");

  const sectionBeats = length * measureBeats;
  const durationValue =
    node.type === "symphony"
      ? dashboard.durationLabel
      : formatScoreDuration(sectionBeats, input.timeSignature);

  const selection = deriveScoreSelection(input);
  const contextKind = resolveInspectorContext(input, node);
  let fields: InspectorFieldDef[] = [];
  let scores: CompositionInspectorSnapshot["scores"];
  let tensionCurve: string | undefined;

  switch (contextKind) {
    case "note":
      fields = buildNoteFields(input);
      break;
    case "rest":
      fields = buildRestFields(input);
      break;
    case "tie":
    case "slur":
    case "tuplet":
    case "beam":
      fields = buildRelationFields(input);
      break;
    case "articulationMark":
    case "dynamicMark":
    case "hairpin":
    case "expressionText":
      fields = buildExpressiveMarkFields(input);
      break;
    case "pedalMark":
    case "ottavaMark":
    case "tremoloMark":
    case "arpeggioMark":
    case "glissandoMark":
      fields = buildPerformanceMarkFields(input);
      break;
    case "chord":
      fields = buildChordFields(input, key);
      break;
    case "measure":
      fields = buildMeasureFields(input, measureBeats);
      break;
    case "range":
      fields =
        input.layoutMode === "full" && input.selectedNoteIds.length > 0
          ? buildNoteFields(input)
          : buildRangeFields(input);
      break;
    case "track":
      fields = buildTrackFields(input);
      break;
    case "none":
      fields = buildNoneFields();
      break;
    case "phrase": {
      const phrase = buildPhraseFields(input, node, measureEnd, key, measureBeats);
      fields = phrase.fields;
      scores = phrase.scores;
      tensionCurve = phrase.tensionCurve;
      break;
    }
    case "theme":
      fields = buildThemeFields(input, node, measureEnd, measureBeats, key);
      break;
    case "movement":
      fields = buildMovementFields(input, node, totalMeasures, instrumentation);
      break;
    case "symphony":
    case "section":
    default:
      fields = buildSectionFields(length, key, cadence, durationValue, instrumentation);
      if (contextKind === "symphony" || contextKind === "section") {
        fields.push(
          field("harmony-score", "Harmony Score", String(harmonyMetric?.score ?? dashboard.qualityMetrics.overallScore), {
            accent: scoreColor(harmonyMetric?.score ?? dashboard.qualityMetrics.overallScore, "harmony"),
          })
        );
      }
      break;
  }

  const aiSuggestions = buildContextAiSuggestions(contextKind, scores ?? {
    harmony: harmonyMetric?.score,
    counterpoint: counterpointMetric?.score,
  });

  if (contextKind === "note" && aiSuggestions.length > 0) {
    fields.push(
      field("ai-suggestions", "AI Suggestions", aiSuggestions.map((s) => s.title).join(" · "))
    );
  }

  if (contextKind === "chord" && aiSuggestions.length > 0) {
    fields.push(
      field("ai-improve", "Improve with AI", aiSuggestions[0]!.title)
    );
  }

  if (input.layoutMode === "full") {
    fields = applyFullScoreAllowlistedInspectorFields(fields);
  } else if (!canCommitCompositionInspectorEdit(input.layoutMode)) {
    fields = applyFullScoreReadOnlyInspectorFields(fields);
  }

  return {
    title: contextTitle(contextKind, node, input),
    nodeType: node.type,
    nodeId: node.id,
    contextKind,
    contextLabel: CONTEXT_LABELS[contextKind],
    selection,
    fields,
    harmonyScore: harmonyMetric?.score ?? dashboard.qualityMetrics.overallScore,
    aiSuggestions,
    scores,
    tensionCurve,
  };
}
