import { analyzeTheme } from "@/lib/analyzeTheme";
import {
  applyAiSuggestion,
  type AiSuggestionsInput,
  type SuggestionApplyState,
} from "@/lib/aiSuggestions";
import { velocityToDynamic } from "@/lib/instrumentInspector";
import { parseTimeSignature } from "@/lib/notationUtils";
import type { Note, Tracks } from "@/types/music";
import type {
  ConductorCommentKind,
  ConductorCompareSnapshot,
  ConductorFixKind,
  ConductorIssue,
} from "@/types/aiConductor";

const DOMINANT_BY_TONIC: Record<string, string> = {
  C: "G",
  G: "D",
  D: "A",
  A: "E",
  E: "B",
  B: "F#",
  F: "C",
  Bb: "F",
  Eb: "Bb",
  Ab: "Eb",
  Am: "E",
  Em: "B",
  Bm: "F#",
  Dm: "A",
  Gm: "D",
  Cm: "G",
};

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function familyCount(tracks: Tracks, family: keyof Tracks): number {
  return tracks[family].filter((n) => n.velocity > 0).length;
}

function chordEntries(measureChords: Record<number, string>) {
  return Object.entries(measureChords)
    .map(([m, c]) => ({ measure: Number(m), chord: c.trim() }))
    .filter((e) => e.chord)
    .sort((a, b) => a.measure - b.measure);
}

function hasAuthenticCadence(
  measureChords: Record<number, string>,
  detectedKey: string
): boolean {
  const entries = chordEntries(measureChords);
  if (entries.length < 2) return false;
  const tonic = detectedKey.replace("m", "");
  const dominant = DOMINANT_BY_TONIC[detectedKey] ?? DOMINANT_BY_TONIC[tonic] ?? "G";
  const last = entries[entries.length - 1].chord.toUpperCase();
  const prev = entries[entries.length - 2].chord.toUpperCase();
  return (
    prev.startsWith(dominant.toUpperCase()) &&
    last.startsWith(tonic.toUpperCase())
  );
}

function abruptTransition(measureChords: Record<number, string>): boolean {
  const entries = chordEntries(measureChords);
  if (entries.length < 2) return false;
  for (let i = 1; i < entries.length; i++) {
    const a = entries[i - 1].chord.charAt(0).toUpperCase();
    const b = entries[i].chord.charAt(0).toUpperCase();
    if (a !== b && !entries[i].chord.includes("7")) return true;
  }
  return false;
}

function themeIntroducedEarly(tracks: Tracks, measureBeats: number): boolean {
  const strings = tracks.strings.filter((n) => n.velocity > 0);
  if (strings.length < 6) return false;
  const inFirstMeasure = strings.filter((n) => n.time < measureBeats);
  return inFirstMeasure.length >= 4;
}

function brassShare(input: AiSuggestionsInput): number {
  const total = allPitched(input.tracks).length || 1;
  return familyCount(input.tracks, "brass") / total;
}

function woodwindsCoveredByBrass(input: AiSuggestionsInput): boolean {
  const wood = brassShare(input);
  const woodwindsShare =
    familyCount(input.tracks, "woodwinds") / (allPitched(input.tracks).length || 1);
  return (
    wood > woodwindsShare &&
    wood >= 0.2 &&
    input.mixerLevels.brass > input.mixerLevels.woodwinds + 12
  );
}

function brassTooLoud(input: AiSuggestionsInput): boolean {
  const brassNotes = input.tracks.brass.filter((n) => n.velocity > 0);
  if (brassNotes.length === 0) return false;
  const avg =
    brassNotes.reduce((s, n) => s + n.velocity, 0) / brassNotes.length;
  return (
    avg >= 82 ||
    (brassShare(input) >= 0.22 && input.mixerLevels.brass > 72)
  );
}

function climaxTooSoon(tracks: Tracks): boolean {
  const notes = allPitched(tracks);
  if (notes.length < 6) return false;
  const start = Math.min(...notes.map((n) => n.time));
  const end = Math.max(...notes.map((n) => n.time + n.duration));
  const span = end - start;
  if (span <= 0) return false;
  const loud = notes.filter((n) => n.velocity >= 88);
  if (loud.length === 0) return false;
  const peakTime =
    loud.reduce((best, n) => (n.velocity > best.velocity ? n : best), loud[0])
      .time - start;
  return peakTime / span < 0.45;
}

function stringsOverloaded(input: AiSuggestionsInput): boolean {
  const total = allPitched(input.tracks).length || 1;
  const share = familyCount(input.tracks, "strings") / total;
  return share > 0.48 || (share > 0.38 && input.mixerLevels.strings > 85);
}

function avgBrassVelocity(tracks: Tracks): number {
  const brass = tracks.brass.filter((n) => n.velocity > 0);
  if (brass.length === 0) return 0;
  return brass.reduce((s, n) => s + n.velocity, 0) / brass.length;
}

function noteCounts(tracks: Tracks): Record<string, number> {
  return {
    strings: familyCount(tracks, "strings"),
    woodwinds: familyCount(tracks, "woodwinds"),
    brass: familyCount(tracks, "brass"),
    percussion: familyCount(tracks, "percussion"),
  };
}

const ISSUE_META: Record<
  ConductorCommentKind,
  Omit<ConductorIssue, "id">
> = {
  theme_too_early: {
    problem: "Theme introduced too early",
    reason: "Listener has no setup before the main idea",
    suggestedFixes: ["Delay strings entry one measure", "Add an introductory bar"],
    fixKind: "delay_theme_intro",
  },
  transition_too_abrupt: {
    problem: "Transition too abrupt",
    reason: "Harmonic motion jumps without a pivot chord",
    suggestedFixes: ["Insert ii–V link", "Add passing dominant"],
    fixKind: "smooth_transition",
  },
  woodwinds_covered: {
    problem: "Brass too loud",
    reason: "Masks woodwinds",
    suggestedFixes: ["Reduce Horn to mf", "Delay Trumpets"],
    fixKind: "uncover_woodwinds",
  },
  brass_too_loud: {
    problem: "Brass too loud",
    reason: "Overpowers the ensemble balance",
    suggestedFixes: ["Reduce Horn to mf", "Lower brass mixer level"],
    fixKind: "balance_brass",
  },
  climax_too_soon: {
    problem: "Climax arrives too soon",
    reason: "Peak energy leaves nowhere to grow",
    suggestedFixes: ["Delay loud entries", "Soften early peaks"],
    fixKind: "delay_climax",
  },
  cadence_weak: {
    problem: "Cadence feels weak",
    reason: "Final progression lacks authentic V–I resolution",
    suggestedFixes: ["Strengthen dominant", "Resolve to tonic"],
    fixKind: "strengthen_cadence",
  },
  strings_overloaded: {
    problem: "Strings overloaded",
    reason: "Too much density in the string section",
    suggestedFixes: ["Thin inner voices", "Lower string mixer level"],
    fixKind: "thin_strings",
  },
};

export function analyzeConductorIssues(
  input: AiSuggestionsInput
): ConductorIssue[] {
  const pitched = allPitched(input.tracks);
  if (pitched.length === 0) return [];

  const analysis = analyzeTheme(pitched);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const kinds: ConductorCommentKind[] = [];

  if (themeIntroducedEarly(input.tracks, measureBeats)) {
    kinds.push("theme_too_early");
  }
  if (
    chordEntries(input.measureChords).length >= 2 &&
    abruptTransition(input.measureChords)
  ) {
    kinds.push("transition_too_abrupt");
  }
  if (woodwindsCoveredByBrass(input)) {
    kinds.push("woodwinds_covered");
  } else if (brassTooLoud(input)) {
    kinds.push("brass_too_loud");
  }
  if (climaxTooSoon(input.tracks)) {
    kinds.push("climax_too_soon");
  }
  if (
    chordEntries(input.measureChords).length >= 2 &&
    !hasAuthenticCadence(input.measureChords, analysis.suggestedKey)
  ) {
    kinds.push("cadence_weak");
  }
  if (stringsOverloaded(input)) {
    kinds.push("strings_overloaded");
  }

  return kinds.map((id) => ({
    id,
    ...ISSUE_META[id],
  }));
}

/** @deprecated Use analyzeConductorIssues */
export function analyzeConductorComments(input: AiSuggestionsInput) {
  return analyzeConductorIssues(input).map((issue) => ({
    ...issue,
    comment: `${issue.problem} — ${issue.reason}`,
    fixLabel: issue.suggestedFixes[0] ?? "Apply fix",
  }));
}

function cloneTracks(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

function adjustBrassBalance(
  tracks: Tracks,
  measureBeats: number,
  options: { delayTrumpets: boolean; hornToMf: boolean }
): Tracks {
  const next = cloneTracks(tracks);
  next.brass = next.brass.map((n) => {
    if (n.velocity <= 0) return n;
    const inst = (n.instrument ?? "").toLowerCase();

    if (options.hornToMf && inst.includes("horn")) {
      return { ...n, velocity: Math.min(n.velocity, 76) };
    }
    if (options.delayTrumpets && inst.includes("trumpet")) {
      return {
        ...n,
        time: n.time + measureBeats * 0.5,
        velocity: Math.max(45, Math.round(n.velocity * 0.78)),
      };
    }
    return {
      ...n,
      velocity: Math.max(35, Math.round(n.velocity * 0.72)),
    };
  });
  return next;
}

export function applyConductorFix(
  kind: ConductorFixKind,
  state: SuggestionApplyState
): SuggestionApplyState {
  if (kind === "strengthen_cadence") {
    return applyAiSuggestion("improve_cadence", state);
  }
  if (kind === "smooth_transition") {
    return applyAiSuggestion("improve_transition", state);
  }

  const next: SuggestionApplyState = {
    tracks: cloneTracks(state.tracks),
    measureChords: { ...state.measureChords },
    mixerLevels: { ...state.mixerLevels },
    globalSettings: { ...state.globalSettings },
    timeSignature: state.timeSignature,
  };

  const { measureBeats } = parseTimeSignature(state.timeSignature);
  const pitched = allPitched(next.tracks);
  const span =
    pitched.length > 0
      ? Math.max(...pitched.map((n) => n.time + n.duration)) -
        Math.min(...pitched.map((n) => n.time))
      : measureBeats * 4;

  switch (kind) {
    case "delay_theme_intro":
      next.tracks.strings = next.tracks.strings.map((n) =>
        n.velocity > 0 && n.time < measureBeats
          ? { ...n, time: n.time + measureBeats }
          : n
      );
      break;
    case "uncover_woodwinds":
      next.mixerLevels = {
        ...next.mixerLevels,
        woodwinds: 88,
        brass: 38,
      };
      next.tracks = adjustBrassBalance(next.tracks, measureBeats, {
        delayTrumpets: true,
        hornToMf: true,
      });
      break;
    case "balance_brass":
      next.mixerLevels = {
        ...next.mixerLevels,
        brass: 48,
        woodwinds: Math.max(next.mixerLevels.woodwinds, 62),
      };
      next.tracks = adjustBrassBalance(next.tracks, measureBeats, {
        delayTrumpets: false,
        hornToMf: true,
      });
      break;
    case "delay_climax": {
      const midpoint = span * 0.5;
      const shift = measureBeats * 0.75;
      const adjust = (notes: Note[]) =>
        notes.map((n) => {
          if (n.velocity < 85 || n.time >= midpoint) return n;
          return {
            ...n,
            time: n.time + shift,
            velocity: Math.max(55, n.velocity - 12),
          };
        });
      next.tracks = {
        strings: adjust(next.tracks.strings),
        woodwinds: adjust(next.tracks.woodwinds),
        brass: adjust(next.tracks.brass),
        percussion: adjust(next.tracks.percussion),
      };
      break;
    }
    case "thin_strings": {
      next.mixerLevels = { ...next.mixerLevels, strings: 58 };
      let idx = 0;
      next.tracks.strings = next.tracks.strings.map((n) => {
        if (n.velocity <= 0) return n;
        idx++;
        if (idx % 3 === 0) {
          return { ...n, velocity: 0 };
        }
        return {
          ...n,
          velocity: Math.max(40, Math.round(n.velocity * 0.85)),
        };
      });
      break;
    }
  }

  return next;
}

export function buildConductorCompare(
  issue: ConductorIssue,
  state: SuggestionApplyState
): ConductorCompareSnapshot {
  const after = applyConductorFix(issue.fixKind, state);
  const brassBefore = avgBrassVelocity(state.tracks);
  const brassAfter = avgBrassVelocity(after.tracks);

  return {
    problem: issue.problem,
    reason: issue.reason,
    suggestedFixes: issue.suggestedFixes,
    chordsBefore: { ...state.measureChords },
    chordsAfter: { ...after.measureChords },
    noteCountsBefore: noteCounts(state.tracks),
    noteCountsAfter: noteCounts(after.tracks),
    mixerBefore: { ...state.mixerLevels },
    mixerAfter: { ...after.mixerLevels },
    brassDynamicsBefore:
      brassBefore > 0 ? velocityToDynamic(brassBefore) : "—",
    brassDynamicsAfter:
      brassAfter > 0 ? velocityToDynamic(brassAfter) : "—",
  };
}

export function conductorFingerprint(input: AiSuggestionsInput): string {
  const pitched = allPitched(input.tracks);
  return JSON.stringify({
    n: pitched.length,
    c: Object.entries(input.measureChords).map(([k, v]) => `${k}:${v}`).join("|"),
    m: input.mixerLevels,
  });
}
