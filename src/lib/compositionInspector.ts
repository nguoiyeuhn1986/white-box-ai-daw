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
import { mapSelectionToInspectorContext } from "@/lib/inspectorSelectionMapping";
import { buildSymphonyDashboard, formatScoreDuration } from "@/lib/symphonyDashboard";
import { ACCENT, scoreColor } from "@/lib/designTokens";
import { stageCompletion } from "@/lib/workflowProgress";
import type {
  CompositionInspectorInput,
  CompositionInspectorSnapshot,
  InspectorContextKind,
  InspectorFieldDef,
  InstrumentationStatus,
} from "@/types/compositionInspector";
import type { Note, TrackFamily } from "@/types/music";
import type { ProjectNode } from "@/types/projectExplorer";

const rn = new RomanNumeralEngine();

const CONTEXT_LABELS: Record<InspectorContextKind, string> = {
  note: "Note",
  chord: "Chord",
  phrase: "Phrase",
  theme: "Theme",
  movement: "Movement",
  section: "Section",
  symphony: "Symphony",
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

function noteArticulationLabel(note: Note): string {
  const parts: string[] = [];
  if (note.dotted) parts.push("Dotted");
  if (note.dynamic) parts.push(note.dynamic);
  if (parts.length === 0) return "Legato";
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

function resolveInspectorContext(
  input: CompositionInspectorInput,
  node: ProjectNode
): InspectorContextKind {
  return mapSelectionToInspectorContext(input, node).contextKind;
}

function buildNoteFields(input: CompositionInspectorInput): InspectorFieldDef[] {
  const ids = input.selectedNoteIds;
  if (ids.length === 1) {
    const hit = findNoteById(input.tracks, input.activeTrack, ids[0]!);
    if (!hit) return [field("selection", "Selection", "—")];
    const { note } = hit;
    return [
      field("pitch", "Pitch", note.pitch, {
        accent: ACCENT.control,
        editable: true,
        editKind: "text",
        editTarget: { type: "note", property: "pitch" },
      }),
      field("duration", "Duration", note.writtenDuration
        ? `${note.writtenDuration}${note.dotted ? "." : ""}`
        : `${note.duration} beats`),
      field("velocity", "Velocity", String(note.velocity), {
        editable: true,
        editKind: "number",
        editTarget: { type: "note", property: "velocity" },
      }),
      field("articulation", "Articulation", noteArticulationLabel(note)),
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
      field("midi-playback", "MIDI Playback Settings", `${noteMidiLabel(note.pitch)} · ${notePlaybackLabel(note, input.globalSettings.tempo)}`),
    ];
  }

  return [
    field("selection", "Selection", `${ids.length} notes`),
    field("track", "Track", input.activeTrack),
  ];
}

function buildMeasureScoreContextFields(
  input: CompositionInspectorInput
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
  const fields: InspectorFieldDef[] = [
    field("measure", "Measure", `m${measure + 1}`),
  ];
  if (effective) {
    fields.push(
      field(
        "tempo",
        "Tempo",
        `${effective.tempo.bpm} BPM${effective.tempo.text ? ` · ${effective.tempo.text}` : ""}`
      ),
      field("key", "Key Signature", formatKeyLabel(effective.keySignature.key)),
      field(
        "meter",
        "Time Signature",
        formatTimeSignatureParts(
          effective.timeSignature.numerator,
          effective.timeSignature.denominator
        )
      ),
      field("clef", "Clef", effective.clef.clef),
      field("harmony", "Harmony", chord)
    );
    if (effective.rehearsalMark) {
      fields.push(
        field("rehearsal", "Rehearsal Mark", effective.rehearsalMark.label)
      );
    }
  }
  return fields;
}

function buildChordFields(input: CompositionInspectorInput, key: string): InspectorFieldDef[] {
  const measure = input.activeMeasure ?? 0;
  const effectiveKey = input.scoreEvents
    ? getEffectiveKeyAt(input.scoreEvents, measure, 0, key).key
    : key;
  const contextFields = buildMeasureScoreContextFields(input);
  const chord = input.measureChords[measure]?.trim() ?? "";
  if (!chord) {
    const harmonyField = contextFields.find((f) => f.id === "harmony");
    if (harmonyField) {
      harmonyField.editable = true;
      harmonyField.editKind = "text";
      harmonyField.editTarget = { type: "chord", property: "symbol" };
    }
    return contextFields;
  }

  try {
    const analysis = rn.analyzeChordSymbol(chord, effectiveKey);
    const vlScore = measureVoiceLeadingScore(
      input.tracks,
      measure,
      parseTimeSignature(input.timeSignature).measureBeats,
      effectiveKey
    );
    const detailFields = [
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
      field("resolution", "Expected Resolution", chordResolutionLabel(input.measureChords, measure, effectiveKey)),
      field("enharmonic", "Enharmonic analysis", enharmonicLabel(chord)),
    ];
    return [
      ...contextFields.filter((f) => f.id !== "harmony"),
      ...detailFields,
    ];
  } catch {
    const fallbackFields = [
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
      field("resolution", "Expected Resolution", chordResolutionLabel(input.measureChords, measure, effectiveKey)),
      field("enharmonic", "Enharmonic analysis", enharmonicLabel(chord)),
    ];
    return [
      ...contextFields.filter((f) => f.id !== "harmony"),
      ...fallbackFields,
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

  const tempoMap = sections
    .map((sec, index) => {
      const end = sectionEndMeasure(sections, index, totalMeasures, node);
      return `m${sec.measureStart + 1}–${end + 1}: ${input.globalSettings.tempo} ${input.tempoWord}`;
    })
    .join(" · ");

  const key = input.globalSettings.key || "C";
  const keyMap = sections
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
  if (contextKind === "note") {
    if (input.selectedNoteIds.length === 1) {
      const hit = findNoteById(input.tracks, input.activeTrack, input.selectedNoteIds[0]!);
      return hit?.note.pitch ?? "Note";
    }
    return `${input.selectedNoteIds.length} notes`;
  }
  if (contextKind === "chord") {
    const measure = input.activeMeasure ?? 0;
    const chord = input.measureChords[measure];
    return chord ? `${chord} · m${measure + 1}` : `Measure ${measure + 1}`;
  }
  return node.name;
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

  const contextKind = resolveInspectorContext(input, node);
  let fields: InspectorFieldDef[] = [];
  let scores: CompositionInspectorSnapshot["scores"];
  let tensionCurve: string | undefined;

  switch (contextKind) {
    case "note":
      fields = buildNoteFields(input);
      break;
    case "chord":
      fields = buildChordFields(input, key);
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

  return {
    title: contextTitle(contextKind, node, input),
    nodeType: node.type,
    nodeId: node.id,
    contextKind,
    contextLabel: CONTEXT_LABELS[contextKind],
    fields,
    harmonyScore: harmonyMetric?.score ?? dashboard.qualityMetrics.overallScore,
    aiSuggestions,
    scores,
    tensionCurve,
  };
}
