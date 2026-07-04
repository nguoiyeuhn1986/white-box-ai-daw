import { HarmonicRecommendationEngine } from "@/harmony";
import { applyHarmonicRecommendation as applyHarmonicPatch } from "@/lib/applyHarmonicRecommendation";
import {
  buildActionSummary,
  buildReasonBullets,
  cardTitleForSuggestion,
  categoryForHarmonicRec,
  categoryForKind,
  confidenceFromStars,
  measureRangeForKind,
} from "@/lib/aiSuggestionMetadata";
import {
  applyAiSuggestion,
  compositionFingerprint,
  generateAiSuggestions,
  type AiSuggestionsInput,
  type SuggestionApplyState,
} from "@/lib/aiSuggestions";
import type {
  AiSuggestion,
  AiSuggestionApplyKind,
  AiSuggestionBeforeAfter,
  AiSuggestionCompareSnapshot,
} from "@/types/aiSuggestions";
import type { HarmonicRecommendation } from "@/harmony/harmonicRecommendation/types";
import type { Tracks, MixerLevels } from "@/types/music";

const DISPLAY_TITLES: Partial<Record<AiSuggestionApplyKind, string>> = {
  improve_cadence: "Strong Cadence",
  strong_cadence: "Strong Cadence",
  improve_transition: "Better Modulation",
  better_modulation: "Better Modulation",
  reduce_brass_density: "Improve Brass Balance",
  increase_orchestral_contrast: "Improve Brass Balance",
  improve_brass_balance: "Improve Brass Balance",
  delay_percussion: "Delay Climax",
  delay_climax: "Delay Climax",
  borrow_iv_chord: "Borrow iv chord",
  strengthen_climax: "Strengthen Climax",
  avoid_excessive_repetition: "Vary Repetition",
};

const STAR_BY_KIND: Partial<Record<AiSuggestionApplyKind, number>> = {
  strong_cadence: 5,
  improve_cadence: 5,
  better_modulation: 4,
  improve_transition: 4,
  improve_brass_balance: 4,
  reduce_brass_density: 4,
  increase_orchestral_contrast: 4,
  delay_climax: 3,
  delay_percussion: 3,
  borrow_iv_chord: 5,
  strengthen_climax: 4,
  avoid_excessive_repetition: 3,
};

function normalizeKind(kind: AiSuggestionApplyKind): AiSuggestionApplyKind {
  const map: Partial<Record<AiSuggestionApplyKind, AiSuggestionApplyKind>> = {
    strong_cadence: "improve_cadence",
    better_modulation: "improve_transition",
    improve_brass_balance: "reduce_brass_density",
    delay_climax: "delay_percussion",
  };
  return map[kind] ?? kind;
}

function previewForKind(kind: AiSuggestionApplyKind, input: AiSuggestionsInput): string {
  const key = input.globalSettings.key;
  switch (normalizeKind(kind)) {
    case "improve_cadence":
      return `Dominant → tonic cadence on final measures (${key})`;
    case "improve_transition":
      return "Insert bridge chord between distant harmonic areas";
    case "reduce_brass_density":
      return "Thin brass layer · rebalance mixer toward strings";
    case "increase_orchestral_contrast":
      return "Widen mixer spread · strings up, brass down";
    case "delay_percussion":
      return "Shift percussion entrance +1 measure";
    case "borrow_iv_chord":
      return `Borrowed minor iv color in ${key} major area`;
    case "strengthen_climax":
      return "Boost velocities in final 25% of the score";
    case "avoid_excessive_repetition":
      return "Transpose repeated 4-note motif up a whole step";
    default:
      return "Targeted orchestration / harmony adjustment";
  }
}

function enrichBaseSuggestion(
  raw: Omit<AiSuggestion, "category" | "measureRange" | "confidence" | "actionSummary" | "reasonBullets"> & {
    kind: AiSuggestionApplyKind;
  },
  input: AiSuggestionsInput
): AiSuggestion {
  const title = DISPLAY_TITLES[raw.kind] ?? raw.title;
  const stars = STAR_BY_KIND[raw.kind] ?? raw.stars ?? 4;
  const preview = raw.preview || previewForKind(raw.kind, input);
  const explain = raw.explain || `${raw.reason} ${raw.expectedImprovement}`.trim();
  const measureRange = measureRangeForKind(raw.kind, input);
  const category = categoryForKind(raw.kind);
  const confidence = confidenceFromStars(stars);
  const actionSummary = buildActionSummary(raw.kind, measureRange, input, undefined, title);
  const reasonBullets = buildReasonBullets(raw.reason, raw.expectedImprovement, undefined, raw.kind);
  return {
    id: raw.id,
    kind: raw.kind,
    category,
    title: cardTitleForSuggestion(raw.kind, undefined, title),
    actionSummary,
    measureRange,
    confidence,
    stars,
    preview,
    explain,
    reason: raw.reason,
    reasonBullets,
    expectedImprovement: raw.expectedImprovement,
    harmonicRec: raw.harmonicRec,
    beforeAfter: raw.beforeAfter,
  };
}

function enrichHarmonicSuggestion(
  rec: HarmonicRecommendation,
  kind: AiSuggestionApplyKind,
  input: AiSuggestionsInput,
  stars: number,
  preview: string
): AiSuggestion {
  const measureRange = measureRangeForKind(kind, input, rec);
  const category = categoryForHarmonicRec(rec);
  const confidence = Math.min(100, Math.max(stars * 20, rec.priority));
  const reason = rec.reasonEn;
  const expectedImprovement = rec.titleVi || rec.titleEn;
  const actionSummary = buildActionSummary(kind, measureRange, input, rec);
  const reasonBullets = buildReasonBullets(reason, expectedImprovement, rec, kind);
  return {
    id: `harmonic-${rec.id}`,
    kind,
    category,
    title: cardTitleForSuggestion(kind, rec, rec.titleEn),
    actionSummary,
    measureRange,
    confidence,
    stars,
    preview,
    explain: rec.reasonEn,
    reason,
    reasonBullets,
    expectedImprovement,
    harmonicRec: rec,
  };
}

function recToSuggestion(
  rec: HarmonicRecommendation,
  input: AiSuggestionsInput
): AiSuggestion | null {
  if (rec.patch?.action === "info_only") return null;

  let kind: AiSuggestionApplyKind = "better_modulation";
  let title = rec.titleEn;
  let stars = Math.max(3, Math.min(5, Math.round(rec.priority / 20)));

  if (rec.category === "cadence") {
    kind = "strong_cadence";
    title = "Strong Cadence";
    stars = Math.max(4, stars);
  } else if (rec.category === "modulation") {
    kind = "better_modulation";
    title = "Better Modulation";
  } else if (
    rec.category === "reharmonization" &&
    /iv|borrow|minor/i.test(`${rec.titleEn} ${rec.roman ?? ""} ${rec.chord ?? ""}`)
  ) {
    kind = "borrow_iv_chord";
    title = "Borrow iv chord";
    stars = 5;
  } else   if (rec.category === "next_chord") {
    kind = "strong_cadence";
    title = "Suggested harmonic action";
    stars = Math.max(4, stars);
  }

  const preview =
    rec.chord && rec.measure !== undefined
      ? `${rec.chord} at m${rec.measure + 1}${rec.roman ? ` (${rec.roman})` : ""}`
      : rec.targetKey
        ? `Modulate toward ${rec.targetKey}`
        : previewForKind(kind, input);

  return enrichHarmonicSuggestion(rec, kind, input, stars, preview);
}

export function generateUnifiedAiSuggestions(
  input: AiSuggestionsInput & { harmonySystemId?: string }
): AiSuggestion[] {
  const base = generateAiSuggestions(input).map((s) =>
    enrichBaseSuggestion(
      {
        id: s.id,
        kind: s.kind,
        title: s.title,
        stars: s.stars,
        preview: s.preview,
        explain: s.explain,
        reason: s.reason,
        expectedImprovement: s.expectedImprovement,
      },
      input
    )
  );

  const engine = new HarmonicRecommendationEngine();
  const copilot = engine.recommend({
    key: input.globalSettings.key,
    harmonySystemId: input.harmonySystemId as never,
    measureChords: input.measureChords,
    tracks: input.tracks,
    activeMeasure: null,
  });

  const harmonic = copilot.recommendations
    .slice(0, 6)
    .map((rec) => recToSuggestion(rec, input))
    .filter((s): s is AiSuggestion => s !== null);

  const merged = new Map<string, AiSuggestion>();
  for (const s of [...base, ...harmonic]) {
    const key = `${s.category}:${s.actionSummary}`;
    const existing = merged.get(key);
    if (!existing || s.confidence > existing.confidence) {
      merged.set(key, s);
    }
  }

  return [...merged.values()]
    .sort((a, b) => b.confidence - a.confidence)
    .map((s) =>
      attachBeforeAfter(s, {
        tracks: input.tracks,
        measureChords: input.measureChords,
        mixerLevels: input.mixerLevels,
        globalSettings: input.globalSettings,
        timeSignature: input.timeSignature,
      })
    );
}

export function applyUnifiedSuggestion(
  suggestion: AiSuggestion,
  state: SuggestionApplyState
): SuggestionApplyState {
  if (suggestion.kind === "borrow_iv_chord") {
    return applyAiSuggestion("borrow_iv_chord", state);
  }
  if (suggestion.harmonicRec) {
    const patched = applyHarmonicPatch(suggestion.harmonicRec, {
      tracks: state.tracks,
      measureChords: state.measureChords,
      globalSettings: state.globalSettings,
    });
    return {
      ...state,
      tracks: patched.tracks,
      measureChords: patched.measureChords,
      globalSettings: patched.globalSettings,
    };
  }
  return applyAiSuggestion(normalizeKind(suggestion.kind), state);
}

function noteCounts(tracks: Tracks): Record<string, number> {
  return {
    strings: tracks.strings.filter((n) => n.velocity > 0).length,
    woodwinds: tracks.woodwinds.filter((n) => n.velocity > 0).length,
    brass: tracks.brass.filter((n) => n.velocity > 0).length,
    percussion: tracks.percussion.filter((n) => n.velocity > 0).length,
  };
}

export function buildSuggestionCompare(
  suggestion: AiSuggestion,
  state: SuggestionApplyState
): AiSuggestionCompareSnapshot {
  const after = applyUnifiedSuggestion(suggestion, state);
  const beforeAfter = buildSuggestionBeforeAfter(suggestion, state);
  return {
    title: suggestion.title,
    preview: beforeAfter
      ? `${beforeAfter.before} → ${beforeAfter.after}`
      : suggestion.preview,
    explain: suggestion.explain,
    chordsBefore: { ...state.measureChords },
    chordsAfter: { ...after.measureChords },
    noteCountsBefore: noteCounts(state.tracks),
    noteCountsAfter: noteCounts(after.tracks),
    mixerBefore: { ...state.mixerLevels },
    mixerAfter: { ...after.mixerLevels },
  };
}

function chordProgressionLine(chords: Record<number, string>, max = 8): string {
  const entries = Object.entries(chords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord)
    .sort((a, b) => a.measure - b.measure)
    .slice(0, max);
  if (entries.length === 0) return "—";
  return entries.map((e) => e.chord).join(" ");
}

function mixerSummary(levels: MixerLevels): string {
  return `str ${levels.strings ?? 0} · ww ${levels.woodwinds ?? 0} · br ${levels.brass ?? 0} · perc ${levels.percussion ?? 0}`;
}

function avgClimaxVelocity(tracks: Tracks): number {
  const notes = [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
  if (notes.length === 0) return 0;
  const start = Math.min(...notes.map((n) => n.time));
  const end = Math.max(...notes.map((n) => n.time + n.duration));
  const threshold = start + (end - start) * 0.75;
  const climax = notes.filter((n) => n.time >= threshold);
  if (climax.length === 0) return 0;
  return Math.round(climax.reduce((s, n) => s + n.velocity, 0) / climax.length);
}

function earliestPercBeat(tracks: Tracks): number | null {
  const hits = tracks.percussion.filter((n) => n.velocity > 0);
  if (hits.length === 0) return null;
  return Math.min(...hits.map((n) => n.time));
}

function pitchedCount(tracks: Tracks, family: keyof Tracks): number {
  return tracks[family].filter((n) => n.velocity > 0).length;
}

export function buildSuggestionBeforeAfter(
  suggestion: AiSuggestion,
  state: SuggestionApplyState
): AiSuggestionBeforeAfter | undefined {
  const after = applyUnifiedSuggestion(suggestion, state);
  const kind = normalizeKind(suggestion.kind);

  if (suggestion.harmonicRec?.chord && suggestion.harmonicRec.measure !== undefined) {
    return {
      label: "Chords",
      before: chordProgressionLine(state.measureChords),
      after: chordProgressionLine(after.measureChords),
    };
  }

  switch (kind) {
    case "borrow_iv_chord":
    case "improve_cadence":
    case "improve_transition":
    case "better_modulation":
      return {
        label: "Chords",
        before: chordProgressionLine(state.measureChords),
        after: chordProgressionLine(after.measureChords),
      };
    case "increase_orchestral_contrast":
    case "reduce_brass_density":
    case "improve_brass_balance":
      return {
        label: "Mixer",
        before: mixerSummary(state.mixerLevels),
        after: mixerSummary(after.mixerLevels),
      };
    case "strengthen_climax":
      return {
        label: "Dynamics",
        before: `climax avg vel ${avgClimaxVelocity(state.tracks)}`,
        after: `climax avg vel ${avgClimaxVelocity(after.tracks)}`,
      };
    case "delay_percussion":
    case "delay_climax": {
      const beforeBeat = earliestPercBeat(state.tracks);
      const afterBeat = earliestPercBeat(after.tracks);
      return {
        label: "Percussion",
        before: beforeBeat !== null ? `enters beat ${beforeBeat.toFixed(1)}` : "no percussion",
        after: afterBeat !== null ? `enters beat ${afterBeat.toFixed(1)}` : "no percussion",
      };
    }
    case "avoid_excessive_repetition": {
      const motif = state.tracks.strings
        .filter((n) => n.velocity > 0)
        .sort((a, b) => a.time - b.time)
        .slice(0, 4)
        .map((n) => n.pitch)
        .join(" ");
      const afterMotif = after.tracks.strings
        .filter((n) => n.velocity > 0)
        .sort((a, b) => a.time - b.time)
        .slice(4, 8)
        .map((n) => n.pitch)
        .join(" ");
      return {
        label: "Motif",
        before: motif || "—",
        after: afterMotif ? `${motif} → ${afterMotif}` : motif || "—",
      };
    }
    default:
      if (pitchedCount(state.tracks, "brass") !== pitchedCount(after.tracks, "brass")) {
        return {
          label: "Orchestration",
          before: `brass ${pitchedCount(state.tracks, "brass")} notes`,
          after: `brass ${pitchedCount(after.tracks, "brass")} notes`,
        };
      }
      return undefined;
  }
}

function attachBeforeAfter(
  suggestion: AiSuggestion,
  state: SuggestionApplyState
): AiSuggestion {
  const beforeAfter = buildSuggestionBeforeAfter(suggestion, state);
  if (!beforeAfter) return suggestion;
  return { ...suggestion, beforeAfter };
}

export function enrichSuggestionsWithBeforeAfter(
  suggestions: AiSuggestion[],
  state: SuggestionApplyState
): AiSuggestion[] {
  return suggestions.map((s) => attachBeforeAfter(s, state));
}

export { compositionFingerprint };
