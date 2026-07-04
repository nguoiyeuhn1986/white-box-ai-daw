import {
  CircleOfFifthsEngine,
  HarmonicTensionEngine,
  HarmonicRecommendationEngine,
  KeySignatureEngine,
  ModulationEngine,
  RomanNumeralEngine,
  VoiceLeadingAfterTranspositionEngine,
} from "@/harmony";
import type { HarmonySystemId } from "@/harmony/types";
import { buildHarmonicTimeline } from "@/lib/harmonicTimeline";
import { generateHarmonization } from "@/lib/generateHarmonization";
import type {
  CircleOfFifthsSlot,
  HarmonySuggestion,
  HarmonySuggestionAction,
  HarmonyTimelineFrameworkSnapshot,
  H10HarmonySystemOption,
  SuggestedModulation,
  VoiceLeadingStatus,
} from "@/types/harmonyTimelineFramework";
import type { Note, Tracks } from "@/types/music";

export const H10_HARMONY_SYSTEMS: H10HarmonySystemOption[] = [
  { id: "classical_common_practice", label: "Classical" },
  { id: "jazz", label: "Jazz" },
  { id: "modal", label: "Impressionism" },
  { id: "asian_vietnamese", label: "Vietnamese Bac" },
  { id: "asian_japanese", label: "Japanese Yo" },
  { id: "asian_arabic", label: "Maqam Rast" },
];

const DEFAULT_PROGRESSION = ["I", "IV", "V", "I"] as const;

export const NEXT_SUGGESTION_CHIP_LABELS: Record<
  HarmonySuggestionAction,
  string
> = {
  secondary_dominant: "Secondary Dominant",
  modal_interchange: "Modal Interchange",
  borrow_iv: "Borrowed Chord",
  delay_cadence: "Delay Cadence",
};

const CHURCH_MODE_LABELS: Record<"major" | "minor", string> = {
  major: "Ionian",
  minor: "Aeolian",
};

export interface HarmonyTimelineFrameworkInput {
  key: string;
  harmonySystemId: HarmonySystemId;
  measureChords: Record<number, string>;
  tracks: Tracks;
  timeSignature: string;
  activeMeasure?: number | null;
}

function romanCore(roman: string): string {
  return roman.replace(/(maj7|m7|dim7|hdim7|°7|7|Δ|sus4|sus2).*$/i, "").trim();
}

function romansFromMeasureChords(
  measureChords: Record<number, string>,
  key: string,
  rn: RomanNumeralEngine
): string[] {
  const measures = Object.keys(measureChords)
    .map(Number)
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => a - b);

  if (measures.length === 0) return [];

  return measures.map((m) => {
    const chord = measureChords[m];
    return rn.analyzeChordSymbol(chord, key).roman;
  });
}

function chordSymbolsFromMeasureChords(
  measureChords: Record<number, string>
): string[] {
  const measures = Object.keys(measureChords)
    .map(Number)
    .filter((n) => !Number.isNaN(n))
    .sort((a, b) => a - b);

  return measures
    .map((m) => measureChords[m]?.trim())
    .filter((c): c is string => Boolean(c));
}

export function modeLabelForKey(
  key: string,
  harmonySystemId: HarmonySystemId
): string {
  const cof = new CircleOfFifthsEngine();
  const parsed = cof.parseKey(cof.formatKey(cof.parseKey(key)));

  if (harmonySystemId === "modal") {
    return parsed.mode === "major" ? "Lydian / Ionian" : "Dorian / Aeolian";
  }

  return CHURCH_MODE_LABELS[parsed.mode];
}

export function buildNextSuggestionChips(
  suggestions: HarmonySuggestion[]
): string[] {
  const priority: HarmonySuggestionAction[] = [
    "secondary_dominant",
    "modal_interchange",
    "borrow_iv",
  ];

  const chips: string[] = [];
  for (const action of priority) {
    const match = suggestions.find((s) => s.action === action);
    if (match) chips.push(NEXT_SUGGESTION_CHIP_LABELS[action]);
  }

  if (chips.length === 0 && suggestions.length > 0) {
    chips.push(NEXT_SUGGESTION_CHIP_LABELS[suggestions[0].action]);
  }

  return chips;
}

export function detectCadenceLabel(romans: string[]): string {
  if (romans.length < 2) return "—";

  const prev = romanCore(romans[romans.length - 2] ?? "");
  const curr = romanCore(romans[romans.length - 1] ?? "");

  if (/^V/i.test(prev) && /^I$/i.test(curr)) return "PAC";
  if (/^V/i.test(prev) && /^vi$/i.test(curr)) return "Deceptive";
  if (/^IV/i.test(prev) && /^I$/i.test(curr)) return "Plagal";
  if (/^V/i.test(curr)) return "Half";
  return "—";
}

export function voiceLeadingStatusFromScore(
  score: number | null
): VoiceLeadingStatus {
  if (score === null) return "unknown";
  if (score >= 85) return "good";
  if (score >= 60) return "fair";
  return "poor";
}

export function voiceLeadingLabelFromStatus(
  status: VoiceLeadingStatus
): string {
  switch (status) {
    case "good":
      return "Good";
    case "fair":
      return "Fair";
    case "poor":
      return "Needs work";
    default:
      return "—";
  }
}

function melodyFromTracks(tracks: Tracks): Note[] {
  return [...tracks.strings]
    .filter((n) => n.velocity > 0)
    .sort((a, b) => a.time - b.time);
}

function analyzeVoiceLeading(
  tracks: Tracks,
  key: string
): { score: number | null; status: VoiceLeadingStatus } {
  const melody = melodyFromTracks(tracks);
  if (melody.length < 2) {
    return { score: null, status: "unknown" };
  }

  const harm = generateHarmonization(melody, key);
  const vl = new VoiceLeadingAfterTranspositionEngine();
  const analysis = vl.analyze(harm, key);
  const status = voiceLeadingStatusFromScore(analysis.score);
  return { score: analysis.score, status };
}

export function buildSuggestedModulations(key: string): SuggestedModulation[] {
  const cof = new CircleOfFifthsEngine();
  const ks = new KeySignatureEngine();
  const mod = new ModulationEngine();
  const rn = new RomanNumeralEngine();
  const normalized = cof.formatKey(cof.parseKey(key));
  const parsed = cof.parseKey(normalized);

  const candidates: SuggestedModulation[] = [];

  const dominant = cof.dominant(normalized);
  candidates.push({
    key: dominant,
    labelEn: ks.getSignature(dominant).labelEn,
    relationship: mod.classifyRelationship(normalized, dominant),
  });

  if (parsed.mode === "major") {
    const relMinor = cof.relativeMinor(normalized);
    candidates.push({
      key: relMinor,
      labelEn: ks.getSignature(relMinor).labelEn,
      relationship: mod.classifyRelationship(normalized, relMinor),
    });

    const iiiKey = cof.formatKey({
      tonic: rn.rootPitchClass("iii", normalized),
      mode: "minor",
    });
    candidates.push({
      key: iiiKey,
      labelEn: ks.getSignature(iiiKey).labelEn,
      relationship: mod.classifyRelationship(normalized, iiiKey),
    });
  } else {
    const relMajor = cof.relativeMajor(normalized);
    candidates.push({
      key: relMajor,
      labelEn: ks.getSignature(relMajor).labelEn,
      relationship: mod.classifyRelationship(normalized, relMajor),
    });

    const IIIKey = cof.formatKey({
      tonic: rn.rootPitchClass("III", normalized, "natural_minor"),
      mode: "major",
    });
    candidates.push({
      key: IIIKey,
      labelEn: ks.getSignature(IIIKey).labelEn,
      relationship: mod.classifyRelationship(normalized, IIIKey),
    });
  }

  const seen = new Set<string>();
  return candidates.filter((c) => {
    if (c.key === normalized || seen.has(c.key)) return false;
    seen.add(c.key);
    return true;
  });
}

export function buildCircleSlots(
  homeKey: string,
  suggestedKeys: string[]
): CircleOfFifthsSlot[] {
  const cof = new CircleOfFifthsEngine();
  const normalized = cof.formatKey(cof.parseKey(homeKey));
  const parsed = cof.parseKey(normalized);
  const activeIndex = cof.circleIndex(parsed);
  const suggested = new Set(suggestedKeys.map((k) => cof.formatKey(cof.parseKey(k))));

  return Array.from({ length: 12 }, (_, circleIndex) => {
    const majorKey = cof.formatKey(cof.keyAtCircleIndex(circleIndex, "major"));
    const minorKey = cof.formatKey(cof.keyAtCircleIndex(circleIndex, "minor"));
    const isActive =
      circleIndex === activeIndex &&
      ((parsed.mode === "major" && majorKey === normalized) ||
        (parsed.mode === "minor" && minorKey === normalized));
    return {
      circleIndex,
      majorKey,
      minorKey,
      isActive,
      isSuggested: suggested.has(majorKey) || suggested.has(minorKey),
    };
  });
}

export function buildHarmonySuggestions(
  key: string,
  romans: string[]
): HarmonySuggestion[] {
  const cof = new CircleOfFifthsEngine();
  const parsed = cof.parseKey(key);
  const parallel =
    parsed.mode === "major"
      ? cof.formatKey({ tonic: parsed.tonic, mode: "minor" })
      : cof.formatKey({ tonic: parsed.tonic, mode: "major" });

  const cores = romans.map(romanCore);
  const hasSecondaryDominant = cores.some((r) => /^V\/|^vii°?\/V/i.test(r));
  const hasBorrowedIv = cores.some((r) => /^iv$/i.test(r));

  const suggestions: HarmonySuggestion[] = [];

  if (!hasSecondaryDominant) {
    suggestions.push({
      label: "Add Secondary Dominant",
      action: "secondary_dominant",
      detail: "Insert V/V before the dominant (e.g. D7 → G → C)",
    });
  }

  suggestions.push({
    label: "Use Modal Interchange",
    action: "modal_interchange",
    detail: `Borrow chords from parallel ${parallel}`,
  });

  if (!hasBorrowedIv && parsed.mode === "major") {
    suggestions.push({
      label: "Borrow iv chord",
      action: "borrow_iv",
      detail: `Borrow iv from ${parallel} for color before cadence`,
    });
  }

  const cadence = detectCadenceLabel(romans);
  if (cadence === "PAC" || cadence === "Plagal") {
    suggestions.push({
      label: "Delay Cadence",
      action: "delay_cadence",
      detail: "Extend with ii–V or deceptive motion before final tonic",
    });
  } else if (suggestions.length < 4) {
    suggestions.push({
      label: "Delay Cadence",
      action: "delay_cadence",
      detail: "Hold dominant longer or use half cadence",
    });
  }

  return suggestions.slice(0, 4);
}

function currentModulationLabel(
  input: HarmonyTimelineFrameworkInput
): string {
  const timeline = buildHarmonicTimeline({
    tracks: input.tracks,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    homeKey: input.key,
  });

  const modEvent = [...timeline.events]
    .reverse()
    .find((e) => e.type === "modulation" || e.type === "key_change");

  if (!modEvent) return "None";
  return modEvent.detail ?? modEvent.label ?? "None";
}

function systemLabel(id: HarmonySystemId): string {
  return H10_HARMONY_SYSTEMS.find((s) => s.id === id)?.label ?? id;
}

/** Snapshot H10 — gom H4–H9 cho Harmony Timeline UI. */
export function buildHarmonyTimelineFrameworkSnapshot(
  input: HarmonyTimelineFrameworkInput
): HarmonyTimelineFrameworkSnapshot {
  const ks = new KeySignatureEngine();
  const rn = new RomanNumeralEngine();
  const cof = new CircleOfFifthsEngine();

  const key = cof.formatKey(cof.parseKey(input.key));
  const keyLabel = ks.getSignature(key).labelEn;
  const modeLabel = modeLabelForKey(key, input.harmonySystemId);

  let timelineRomans = romansFromMeasureChords(
    input.measureChords,
    key,
    rn
  );
  const chordSymbols = chordSymbolsFromMeasureChords(input.measureChords);
  if (timelineRomans.length === 0) {
    timelineRomans = [...DEFAULT_PROGRESSION];
  }

  const suggestedModulations = buildSuggestedModulations(key);
  const voiceLeading = analyzeVoiceLeading(input.tracks, key);
  const status = voiceLeading.status;
  const suggestions = buildHarmonySuggestions(key, timelineRomans);
  const nextSuggestionChips = buildNextSuggestionChips(suggestions);
  const tension = new HarmonicTensionEngine().analyze({
    key,
    measureChords: input.measureChords,
    harmonySystemId: input.harmonySystemId,
  });
  const copilot = new HarmonicRecommendationEngine().recommend({
    key,
    harmonySystemId: input.harmonySystemId,
    measureChords: input.measureChords,
    tracks: input.tracks,
    activeMeasure: input.activeMeasure,
  });

  return {
    key,
    keyLabel,
    modeLabel,
    harmonySystemId: input.harmonySystemId,
    harmonySystemLabel: systemLabel(input.harmonySystemId),
    alternativeSystems: H10_HARMONY_SYSTEMS,
    timelineRomans,
    timelineDisplay: timelineRomans.join(" → "),
    chordTimelineDisplay:
      chordSymbols.length > 0 ? chordSymbols.join(" · ") : "—",
    cadenceLabel: detectCadenceLabel(timelineRomans),
    currentModulation: currentModulationLabel(input),
    suggestedModulations,
    circleSlots: buildCircleSlots(
      key,
      suggestedModulations.map((s) => s.key)
    ),
    romanNumeralsDisplay: timelineRomans.join(" "),
    nextSuggestionChips,
    voiceLeadingStatus: status,
    voiceLeadingScore: voiceLeading.score,
    voiceLeadingLabel: voiceLeadingLabelFromStatus(status),
    suggestions,
    tension,
    copilot,
  };
}
