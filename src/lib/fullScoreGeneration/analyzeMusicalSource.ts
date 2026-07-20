/**
 * Phase 5.2 — Deterministic musical source analysis.
 *
 * Pure analyzer — describes source material only. No orchestration or mutation.
 */

import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId, NoteId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { TimelineDurationTopology } from "@/lib/structuralEditing";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { computeGenerationSourceFingerprint } from "./fingerprint";
import { canonicalPitchFromSpelling, applyKeyAwareSpelling } from "./pitchProjection";
import { resolveAnalysisConstraints } from "./resolveAnalysisConstraints";
import {
  compareGlobalPositions,
  globalPosition,
  noteEndPosition,
  positionKey,
} from "./analysisTimeline";
import type {
  AnalyzeGenerationSourceResult,
  AnalyzedNote,
  GenerationAnalyzedRange,
  GenerationSourceAnalysis,
  HarmonicSliceAnalysis,
  MelodicLineAnalysis,
  PhraseSegment,
  RhythmicProfile,
  SerializableGenerationAnalysisInput,
  SourceDensityAnalysis,
  SourceRoleCandidate,
  SourceTextureAnalysis,
} from "./analysisTypes";
import type { GenerationAnalysisId } from "./types";

type WorkingNote = AnalyzedNote & {
  globalStart: ReturnType<typeof globalPosition>;
  globalEnd: ReturnType<typeof globalPosition>;
};

function sortNoteIds(ids: readonly NoteId[]): NoteId[] {
  return [...ids].map(String).sort() as NoteId[];
}

function freezeAnalysis(analysis: GenerationSourceAnalysis): GenerationSourceAnalysis {
  return Object.freeze({
    ...analysis,
    range: Object.freeze({
      ...analysis.range,
      measureIds: Object.freeze([...analysis.range.measureIds]),
      noteIds: Object.freeze([...analysis.range.noteIds]),
    }),
    noteInventory: Object.freeze([...analysis.noteInventory]),
    phraseSegments: Object.freeze([...analysis.phraseSegments]),
    melodicLines: Object.freeze([...analysis.melodicLines]),
    harmonicSlices: Object.freeze([...analysis.harmonicSlices]),
    rhythmicProfiles: Object.freeze([...analysis.rhythmicProfiles]),
    bassCandidates: Object.freeze([...analysis.bassCandidates]),
    melodyCandidates: Object.freeze([...analysis.melodyCandidates]),
    innerVoiceCandidates: Object.freeze([...analysis.innerVoiceCandidates]),
    pitchClassInventory: Object.freeze([...analysis.pitchClassInventory]),
    diagnostics: Object.freeze([...analysis.diagnostics]),
  });
}

function reject(
  diagnostics: ReturnType<typeof generationDiagnostic>[]
): AnalyzeGenerationSourceResult {
  return {
    status: "rejected",
    diagnostics: sortGenerationDiagnostics(diagnostics),
  };
}

function filterNotesBySource(
  input: SerializableGenerationAnalysisInput,
  topology: TimelineDurationTopology
): { notes: WorkingNote[]; range: GenerationAnalyzedRange; diagnostics: ReturnType<typeof generationDiagnostic>[] } {
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];
  const measureOrder = input.measureOrder.map(String);
  const working: WorkingNote[] = [];

  for (const n of input.notes) {
    const pitchInfo = canonicalPitchFromSpelling(n.spelling, input.scoreKey);
    const start = globalPosition(n.measureId, n.position);
    const end = noteEndPosition(start, n.duration, topology);
    const analyzed: WorkingNote = {
      noteId: n.noteId,
      instrumentId: n.instrumentId,
      trackId: n.trackId,
      staffId: n.staffId,
      voiceId: n.voiceId,
      measureId: n.measureId,
      position: normalizeRational(n.position),
      duration: normalizeRational(n.duration),
      endPosition: end.position,
      pitch: pitchInfo.pitch,
      spelling: applyKeyAwareSpelling(pitchInfo.pitch, n.spelling, input.scoreKey),
      pitchClass: pitchInfo.pitchClass,
      registerMidi: pitchInfo.registerMidi,
      sourceNoteIds: Object.freeze([n.noteId]),
      globalStart: start,
      globalEnd: end,
    };
    working.push(analyzed);
  }

  working.sort((a, b) => {
    const c = compareGlobalPositions(a.globalStart, b.globalStart, topology);
    if (c !== 0) return c;
    return String(a.noteId).localeCompare(String(b.noteId));
  });

  let filtered = working;
  const source = input.source;

  if (source.type === "selectedNotes") {
    const allowed = new Set(source.noteIds.map(String));
    filtered = working.filter((n) => allowed.has(String(n.noteId)));
  } else if (source.type === "measureRange") {
    const startIdx = measureOrder.indexOf(String(source.startMeasureId));
    const endIdx = measureOrder.indexOf(String(source.endMeasureId));
    if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_TIMELINE_INVALID,
          "error",
          "Measure-range source is invalid for analysis",
          [String(source.startMeasureId), String(source.endMeasureId)]
        )
      );
    } else {
      const rangeMeasures = new Set(
        measureOrder.slice(startIdx, endIdx + 1)
      );
      filtered = working.filter((n) =>
        rangeMeasures.has(String(n.measureId))
      );
      if (source.instrumentIds?.length) {
        const inst = new Set(source.instrumentIds.map(String));
        filtered = filtered.filter((n) => inst.has(String(n.instrumentId)));
      }
    }
  } else {
    filtered = working.filter((n) => {
      if (n.trackId && !source.trackIds.map(String).includes(String(n.trackId))) {
        return false;
      }
      const afterStart =
        compareGlobalPositions(n.globalStart, source.start, topology) >= 0;
      const beforeEnd =
        compareGlobalPositions(n.globalStart, source.end, topology) < 0;
      return afterStart && beforeEnd;
    });
  }

  if (filtered.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_EMPTY_RANGE,
        "error",
        "No notes in analyzed source range",
        []
      )
    );
  }

  const rangeStart =
    filtered[0]?.globalStart ??
    globalPosition(input.measureOrder[0]!, { numerator: 0, denominator: 1 });
  const rangeEnd =
    filtered[filtered.length - 1]?.globalEnd ??
    globalPosition(
      input.measureOrder[input.measureOrder.length - 1]!,
      { numerator: 0, denominator: 1 }
    );

  const rangeMeasureSet = new Set(filtered.map((n) => String(n.measureId)));
  const range: GenerationAnalyzedRange = Object.freeze({
    start: rangeStart,
    end: rangeEnd,
    measureIds: Object.freeze(
      input.measureOrder.filter((m) => rangeMeasureSet.has(String(m)))
    ),
    noteIds: Object.freeze(sortNoteIds(filtered.map((n) => n.noteId))),
  });

  return { notes: filtered, range, diagnostics };
}

function groupOnsets(
  notes: WorkingNote[]
): Map<string, WorkingNote[]> {
  const groups = new Map<string, WorkingNote[]>();
  for (const n of notes) {
    const key = positionKey(n.globalStart);
    const list = groups.get(key) ?? [];
    list.push(n);
    groups.set(key, list);
  }
  for (const [k, list] of groups) {
    list.sort((a, b) => {
      const reg = a.registerMidi - b.registerMidi;
      if (reg !== 0) return reg;
      return String(a.noteId).localeCompare(String(b.noteId));
    });
    groups.set(k, list);
  }
  return new Map([...groups.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

function buildHarmonicSlices(
  onsetGroups: Map<string, WorkingNote[]>
): HarmonicSliceAnalysis[] {
  const slices: HarmonicSliceAnalysis[] = [];
  let idx = 0;
  for (const [, group] of onsetGroups) {
    const pitchClasses = [
      ...new Set(group.map((n) => n.pitchClass)),
    ].sort((a, b) => a - b);
    const completeness =
      group.length >= 4
        ? "complete"
        : group.length >= 2
          ? group.length === 3
            ? "ambiguous"
            : "incomplete"
          : "incomplete";
    const confidence =
      group.length === 1
        ? "high"
        : group.length <= 3
          ? "medium"
          : "low";
    slices.push(
      Object.freeze({
        id: `slice-${idx++}`,
        onset: group[0]!.globalStart,
        sourceNoteIds: Object.freeze(sortNoteIds(group.map((n) => n.noteId))),
        pitchClasses: Object.freeze(pitchClasses),
        completeness,
        confidence,
      })
    );
  }
  return slices.sort((a, b) => a.id.localeCompare(b.id));
}

function buildRoleCandidates(
  onsetGroups: Map<string, WorkingNote[]>
): {
  bass: SourceRoleCandidate[];
  melody: SourceRoleCandidate[];
  inner: SourceRoleCandidate[];
  diagnostics: ReturnType<typeof generationDiagnostic>[];
} {
  const bass: SourceRoleCandidate[] = [];
  const melody: SourceRoleCandidate[] = [];
  const inner: SourceRoleCandidate[] = [];
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];
  let bassIdx = 0;
  let melodyIdx = 0;
  let innerIdx = 0;

  for (const [, group] of onsetGroups) {
    const lowest = group[0]!.registerMidi;
    const highest = group[group.length - 1]!.registerMidi;
    const bassNotes = group.filter((n) => n.registerMidi === lowest);
    const melodyNotes = group.filter((n) => n.registerMidi === highest);
    const innerNotes = group.filter(
      (n) => n.registerMidi !== lowest && n.registerMidi !== highest
    );

    if (bassNotes.length > 1) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_BASS_AMBIGUOUS,
          "warning",
          "Multiple bass candidates at same onset",
          sortNoteIds(bassNotes.map((n) => n.noteId)).map(String)
        )
      );
    }
    for (const n of bassNotes) {
      bass.push(
        Object.freeze({
          id: `bass-${bassIdx++}`,
          role: "bass" as const,
          sourceNoteIds: Object.freeze([n.noteId]),
          confidence: bassNotes.length === 1 ? "high" : "medium",
          registerMidi: n.registerMidi,
        })
      );
    }

    if (melodyNotes.length > 1) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_MELODY_AMBIGUOUS,
          "warning",
          "Multiple melody candidates at same onset",
          sortNoteIds(melodyNotes.map((n) => n.noteId)).map(String)
        )
      );
    }
    for (const n of melodyNotes) {
      melody.push(
        Object.freeze({
          id: `melody-${melodyIdx++}`,
          role: "melody" as const,
          sourceNoteIds: Object.freeze([n.noteId]),
          confidence: melodyNotes.length === 1 ? "high" : "medium",
          registerMidi: n.registerMidi,
        })
      );
    }

    for (const n of innerNotes) {
      inner.push(
        Object.freeze({
          id: `inner-${innerIdx++}`,
          role: "innerVoice" as const,
          sourceNoteIds: Object.freeze([n.noteId]),
          confidence: "medium",
          registerMidi: n.registerMidi,
        })
      );
    }

    if (group.length >= 2 && group.length < 3) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_HARMONY_INCOMPLETE,
          "info",
          "Harmonic slice has fewer than three sounding parts",
          sortNoteIds(group.map((n) => n.noteId)).map(String)
        )
      );
    }
  }

  return {
    bass: bass.sort((a, b) => a.id.localeCompare(b.id)),
    melody: melody.sort((a, b) => a.id.localeCompare(b.id)),
    inner: inner.sort((a, b) => a.id.localeCompare(b.id)),
    diagnostics,
  };
}

function buildMelodicLines(
  notes: WorkingNote[],
  topology: TimelineDurationTopology
): {
  lines: MelodicLineAnalysis[];
  diagnostics: ReturnType<typeof generationDiagnostic>[];
} {
  const byVoice = new Map<string, WorkingNote[]>();
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];

  for (const n of notes) {
    const key = `${String(n.staffId)}|${String(n.voiceId ?? "default")}`;
    const list = byVoice.get(key) ?? [];
    list.push(n);
    byVoice.set(key, list);
  }

  const lines: MelodicLineAnalysis[] = [];
  let lineIdx = 0;

  for (const [key, group] of [...byVoice.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  )) {
    if (!group[0]?.voiceId) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_VOICE_AMBIGUOUS,
          "info",
          "Melodic line grouped without explicit voiceId",
          [key]
        )
      );
    }
    group.sort((a, b) =>
      compareGlobalPositions(a.globalStart, b.globalStart, topology)
    );
    let leaps = 0;
    let steps = 0;
    for (let i = 1; i < group.length; i += 1) {
      const delta = Math.abs(
        group[i]!.registerMidi - group[i - 1]!.registerMidi
      );
      if (delta <= 2) steps += 1;
      else leaps += 1;
    }
    const continuity =
      leaps === 0 ? "stepwise" : steps === 0 ? "leap" : "mixed";
    lines.push(
      Object.freeze({
        id: `line-${lineIdx++}`,
        staffId: group[0]!.staffId,
        voiceId: group[0]!.voiceId,
        sourceNoteIds: Object.freeze(sortNoteIds(group.map((n) => n.noteId))),
        continuity,
        confidence: group.length === 1 ? "medium" : "high",
      })
    );
  }

  return { lines, diagnostics };
}

export function detectSustainedContinuity(notes: WorkingNote[]): WorkingNote[] {
  const sustained: WorkingNote[] = [];
  const byVoiceStaff = new Map<string, WorkingNote[]>();
  for (const n of notes) {
    const key = `${String(n.staffId)}|${String(n.voiceId ?? "default")}|${n.pitchClass}`;
    const list = byVoiceStaff.get(key) ?? [];
    list.push(n);
    byVoiceStaff.set(key, list);
  }
  for (const group of byVoiceStaff.values()) {
    group.sort((a, b) =>
      String(a.noteId).localeCompare(String(b.noteId))
    );
    for (let i = 1; i < group.length; i += 1) {
      const prev = group[i - 1]!;
      const curr = group[i]!;
      if (
        prev.pitchClass === curr.pitchClass &&
        compareRational(prev.endPosition, curr.position) >= 0
      ) {
        sustained.push(curr);
      }
    }
  }
  return sustained;
}

function buildPhraseSegments(
  notes: WorkingNote[],
  input: SerializableGenerationAnalysisInput,
  topology: TimelineDurationTopology
): PhraseSegment[] {
  const segments: PhraseSegment[] = [];
  if (notes.length === 0) return segments;

  const gapThreshold: Rational = { numerator: 1, denominator: 2 };
  let segIdx = 0;
  let segStart = notes[0]!.globalStart;
  let segNotes: NoteId[] = [notes[0]!.noteId];

  for (let i = 1; i < notes.length; i += 1) {
    const prev = notes[i - 1]!;
    const curr = notes[i]!;
    const gap = normalizeRational({
      numerator:
        curr.globalStart.position.numerator * prev.globalEnd.position.denominator -
        prev.globalEnd.position.numerator * curr.globalStart.position.denominator,
      denominator:
        curr.globalStart.position.denominator *
        prev.globalEnd.position.denominator,
    });
    const sameMeasure =
      String(prev.measureId) === String(curr.measureId);
    const silenceGap =
      sameMeasure && compareRational(gap, gapThreshold) >= 0;

    const cadenceHit = (input.cadenceMarkers ?? []).some((c) => {
      if (String(c.measureId) !== String(prev.measureId)) return false;
      const afterPrevStart =
        compareRational(c.position, prev.position) >= 0;
      const beforePrevEnd =
        compareRational(c.position, prev.endPosition) <= 0;
      const inGapAfterPrev =
        compareRational(c.position, prev.endPosition) >= 0 &&
        compareGlobalPositions(
          globalPosition(c.measureId, c.position),
          curr.globalStart,
          topology
        ) <= 0;
      return (afterPrevStart && beforePrevEnd) || inGapAfterPrev;
    });

    if (silenceGap || cadenceHit) {
      segments.push(
        Object.freeze({
          id: `phrase-${segIdx++}`,
          start: segStart,
          end: prev.globalEnd,
          sourceNoteIds: Object.freeze(sortNoteIds(segNotes)),
          boundaryKind: cadenceHit ? "cadence" : "silence",
          confidence: cadenceHit ? "high" : "medium",
        })
      );
      segStart = curr.globalStart;
      segNotes = [curr.noteId];
    } else {
      segNotes.push(curr.noteId);
    }
  }

  const last = notes[notes.length - 1]!;
  segments.push(
    Object.freeze({
      id: `phrase-${segIdx++}`,
      start: segStart,
      end: last.globalEnd,
      sourceNoteIds: Object.freeze(sortNoteIds(segNotes)),
      boundaryKind: "rangeEnd",
      confidence: "high",
    })
  );

  void topology;
  return segments.sort((a, b) => a.id.localeCompare(b.id));
}

function buildRhythmicProfiles(
  notes: WorkingNote[],
  measureOrder: readonly MeasureId[],
  topology: TimelineDurationTopology
): RhythmicProfile[] {
  const profiles: RhythmicProfile[] = [];
  for (const measureId of measureOrder) {
    const inMeasure = notes.filter(
      (n) => String(n.measureId) === String(measureId)
    );
    if (inMeasure.length === 0) continue;
    const onsetCount = new Set(
      inMeasure.map((n) => positionKey(n.globalStart))
    ).size;
    let totalNum = 0;
    let totalDen = 1;
    for (const n of inMeasure) {
      totalNum =
        totalNum * n.duration.denominator +
        n.duration.numerator * totalDen;
      totalDen *= n.duration.denominator;
    }
    const totalDuration = normalizeRational({
      numerator: totalNum,
      denominator: totalDen,
    });
    const entry = topology.measures.find(
      (m) => String(m.measureId) === String(measureId)
    );
    const measureLen = entry?.duration ?? { numerator: 1, denominator: 1 };
    const restNum =
      measureLen.numerator * totalDuration.denominator -
      totalDuration.numerator * measureLen.denominator;
    const restFraction = normalizeRational({
      numerator: Math.max(0, restNum),
      denominator: measureLen.denominator * totalDuration.denominator,
    });
    const activity =
      onsetCount <= 1 ? "sparse" : onsetCount <= 4 ? "moderate" : "dense";
    profiles.push(
      Object.freeze({
        measureId,
        onsetCount,
        totalDuration,
        restFraction,
        activity,
      })
    );
  }
  return profiles;
}

function buildDensityProfile(notes: WorkingNote[]): SourceDensityAnalysis {
  const notesPerMeasure: Record<string, number> = {};
  for (const n of notes) {
    const k = String(n.measureId);
    notesPerMeasure[k] = (notesPerMeasure[k] ?? 0) + 1;
  }
  const sortedKeys = Object.keys(notesPerMeasure).sort();
  const sortedMap: Record<string, number> = {};
  for (const k of sortedKeys) sortedMap[k] = notesPerMeasure[k]!;

  const onsetGroups = new Map<string, number>();
  for (const n of notes) {
    const k = positionKey(n.globalStart);
    onsetGroups.set(k, (onsetGroups.get(k) ?? 0) + 1);
  }
  const peaks = [...onsetGroups.values()];
  const peakSimultaneous = peaks.length ? Math.max(...peaks) : 0;
  const avgNum = peaks.reduce((a, b) => a + b, 0);
  const averageSimultaneous = normalizeRational({
    numerator: avgNum,
    denominator: Math.max(1, peaks.length),
  });

  return Object.freeze({
    notesPerMeasure: Object.freeze(sortedMap),
    peakSimultaneous,
    averageSimultaneous,
  });
}

function buildTextureProfile(
  onsetGroups: Map<string, WorkingNote[]>
): SourceTextureAnalysis {
  const sizes = [...onsetGroups.values()].map((g) => g.length);
  const peak = sizes.length ? Math.max(...sizes) : 0;
  const allNotes = [...onsetGroups.values()].flat();
  const voices = new Set(
    allNotes.map((n) => `${String(n.staffId)}|${String(n.voiceId ?? "x")}`)
  ).size;
  const staves = new Set(allNotes.map((n) => String(n.staffId))).size;

  let kind: SourceTextureAnalysis["kind"] = "mixed";
  if (peak <= 1 && voices <= 1) kind = "monophonic";
  else if (peak <= 1 && voices >= 2) kind = "polyphonic";
  else if (peak >= 2 && staves >= 2) kind = "polyphonic";
  else if (peak === 2) kind = "melodyAccompaniment";
  else if (peak >= 3 && voices <= 2) kind = "homophonic";
  else if (peak >= 2 && voices >= 2) kind = "polyphonic";

  return Object.freeze({
    kind,
    simultaneousPeak: peak,
    confidence: peak <= 1 ? "high" : peak <= 3 ? "medium" : "low",
  });
}

function buildRegisterProfile(notes: WorkingNote[]) {
  const midis = notes.map((n) => n.registerMidi);
  const minMidi = Math.min(...midis);
  const maxMidi = Math.max(...midis);
  const sum = midis.reduce((a, b) => a + b, 0);
  return Object.freeze({
    minMidi,
    maxMidi,
    meanMidi: normalizeRational({
      numerator: sum,
      denominator: Math.max(1, midis.length),
    }),
  });
}

function assertProvenance(
  analysis: Omit<GenerationSourceAnalysis, "diagnostics">
): ReturnType<typeof generationDiagnostic>[] {
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];
  const check = (ids: readonly NoteId[], label: string, entityId: string) => {
    if (!ids.length) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_PROVENANCE_MISSING,
          "error",
          `${label} missing source note provenance`,
          [entityId]
        )
      );
    }
  };

  for (const p of analysis.phraseSegments) {
    check(p.sourceNoteIds, "Phrase segment", p.id);
  }
  for (const l of analysis.melodicLines) {
    check(l.sourceNoteIds, "Melodic line", l.id);
  }
  for (const s of analysis.harmonicSlices) {
    check(s.sourceNoteIds, "Harmonic slice", s.id);
    if (s.completeness === "incomplete" && s.pitchClasses.length < 2) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_HARMONY_INCOMPLETE,
          "info",
          "Harmonic slice marked incomplete",
          [s.id]
        )
      );
    }
  }
  for (const c of [
    ...analysis.bassCandidates,
    ...analysis.melodyCandidates,
    ...analysis.innerVoiceCandidates,
  ]) {
    check(c.sourceNoteIds, "Role candidate", c.id);
  }
  for (const n of analysis.noteInventory) {
    check(n.sourceNoteIds, "Analyzed note", String(n.noteId));
  }

  return diagnostics;
}

export function analyzeGenerationSource(args: {
  input: SerializableGenerationAnalysisInput;
  topology: TimelineDurationTopology;
  analysisId: GenerationAnalysisId;
}): AnalyzeGenerationSourceResult {
  const { input, topology, analysisId } = args;
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];

  const expectedFp = computeGenerationSourceFingerprint(input.source, {
    documentId: input.documentId,
    expectedRevision: input.expectedRevision,
    seed: input.seed,
  });
  if (input.sourceFingerprint !== expectedFp) {
    return reject([
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ANALYSIS_SOURCE_STALE,
        "error",
        "Source fingerprint does not match recomputed scope identity",
        [input.sourceFingerprint, expectedFp]
      ),
    ]);
  }

  const constraintsResult = resolveAnalysisConstraints(input.constraints);
  diagnostics.push(...constraintsResult.diagnostics);
  if (!constraintsResult.ok || !constraintsResult.constraints) {
    return reject(diagnostics);
  }

  const { notes, range, diagnostics: filterDiag } = filterNotesBySource(
    input,
    topology
  );
  diagnostics.push(...filterDiag);
  if (notes.length === 0) {
    return reject(diagnostics);
  }

  const onsetGroups = groupOnsets(notes);
  const harmonicSlices = buildHarmonicSlices(onsetGroups);
  const roleCandidates = buildRoleCandidates(onsetGroups);
  diagnostics.push(...roleCandidates.diagnostics);

  const melodic = buildMelodicLines(notes, topology);
  diagnostics.push(...melodic.diagnostics);

  void detectSustainedContinuity(notes);

  const phraseSegments = buildPhraseSegments(notes, input, topology);
  const rhythmicProfiles = buildRhythmicProfiles(
    notes,
    input.measureOrder,
    topology
  );
  const densityProfile = buildDensityProfile(notes);
  const textureProfile = buildTextureProfile(onsetGroups);
  const registerProfile = buildRegisterProfile(notes);
  const pitchClassInventory = Object.freeze(
    [...new Set(notes.map((n) => n.pitchClass))].sort((a, b) => a - b)
  );

  const noteInventory: AnalyzedNote[] = notes.map((n) =>
    Object.freeze({
      noteId: n.noteId,
      instrumentId: n.instrumentId,
      trackId: n.trackId,
      staffId: n.staffId,
      voiceId: n.voiceId,
      measureId: n.measureId,
      position: n.position,
      duration: n.duration,
      endPosition: n.endPosition,
      pitch: n.pitch,
      spelling: n.spelling,
      pitchClass: n.pitchClass,
      registerMidi: n.registerMidi,
      sourceNoteIds: n.sourceNoteIds,
    })
  );

  const partial: Omit<GenerationSourceAnalysis, "diagnostics"> = {
    id: analysisId,
    requestId: input.requestId,
    sourceFingerprint: input.sourceFingerprint,
    range,
    noteInventory,
    phraseSegments,
    melodicLines: melodic.lines,
    harmonicSlices,
    rhythmicProfiles,
    bassCandidates: roleCandidates.bass,
    melodyCandidates: roleCandidates.melody,
    innerVoiceCandidates: roleCandidates.inner,
    textureProfile,
    densityProfile,
    pitchClassInventory,
    registerProfile,
    constraints: constraintsResult.constraints,
  };

  diagnostics.push(...assertProvenance(partial));

  const analysis = freezeAnalysis({
    ...partial,
    diagnostics: sortGenerationDiagnostics(diagnostics),
  });

  return { status: "success", analysis };
}

export function serializeGenerationAnalysis(
  analysis: GenerationSourceAnalysis
): string {
  return JSON.stringify(analysis, (_, v) =>
    typeof v === "object" && v !== null && "numerator" in v && "denominator" in v
      ? `${v.numerator}/${v.denominator}`
      : v
  );
}
