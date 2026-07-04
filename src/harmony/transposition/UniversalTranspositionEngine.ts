import { parsePitch } from "@/lib/pitchUtils";
import type { HarmonizationResult, Note, Tracks } from "@/types/music";
import type { HarmonicTimelineAnalysis } from "@/types/harmonicTimeline";
import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import { KeySignatureEngine } from "../keySignature/KeySignatureEngine";
import { RomanNumeralEngine } from "../romanNumeral/RomanNumeralEngine";
import type { RomanAnalysis } from "../romanNumeral/types";
import type {
  CadenceResult,
  ChordDefinition,
  ProgressionResult,
  ScaleResult,
} from "../types";
import type { MusicalModel, TranspositionMeta, TranspositionResult } from "./types";

const PITCH_PATTERN = /^[A-G](?:#|b)?\d+$/i;

const TRIAD_INTERVALS: Record<string, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
};

/**
 * Universal Transposition Engine — Phase H7.
 * Một lệnh `changeKey` cập nhật toàn bộ musical model (pitch, hòa âm, số La Mã).
 * Không đụng notation metadata (writtenDuration, staffClef, dotted, dynamic, time).
 */
export class UniversalTranspositionEngine {
  private readonly cof = new CircleOfFifthsEngine();
  private readonly ks = new KeySignatureEngine();
  private readonly rn = new RomanNumeralEngine();

  /** Khoảng cách nửa cung từ oldKey → newKey (theo tonic). */
  semitoneShift(oldKey: string, newKey: string): number {
    const oldParsed = this.cof.parseKey(oldKey);
    const newParsed = this.cof.parseKey(newKey);
    return this.cof.mod12(newParsed.tonic - oldParsed.tonic);
  }

  /** Chuẩn hóa key theo spelling vòng cung quãng 5. */
  normalizeKey(key: string): string {
    return this.cof.formatKey(this.cof.parseKey(key));
  }

  /**
   * API chính — chuyển toàn bộ musical model sang key mới.
   * Cập nhật: scale, chords, romans, accidentals, enharmonic, harmony, voice leading,
   * cadences, progressions. Không rebuild notation.
   */
  changeKey(
    oldKey: string,
    newKey: string,
    model: MusicalModel
  ): TranspositionResult {
    const normalizedOld = this.normalizeKey(oldKey);
    const normalizedNew = this.normalizeKey(newKey);
    const shift = this.semitoneShift(normalizedOld, normalizedNew);
    const signature = this.ks.getSignature(normalizedNew);
    const preferFlats = signature.kind === "flat";

    const tracks = this.transposeTracks(model.tracks, shift, normalizedNew);
    const measureChords = model.measureChords
      ? this.transposeMeasureChords(
          model.measureChords,
          normalizedOld,
          normalizedNew
        )
      : undefined;

    const harmonization = model.harmonization
      ? this.transposeHarmonization(
          model.harmonization,
          shift,
          normalizedOld,
          normalizedNew
        )
      : undefined;

    const progression = model.progression
      ? this.transposeProgression(model.progression, normalizedNew)
      : undefined;

    const cadence = model.cadence
      ? this.transposeCadence(model.cadence, normalizedNew)
      : undefined;

    const voiceLeading = model.voiceLeading
      ? this.transposeVoiceLeading(
          model.voiceLeading,
          shift,
          normalizedOld,
          normalizedNew
        )
      : undefined;

    const harmonicTimeline = model.harmonicTimeline
      ? this.transposeHarmonicTimeline(
          model.harmonicTimeline,
          normalizedOld,
          normalizedNew
        )
      : undefined;

    const clipboard = model.clipboard
      ? model.clipboard.map((n) =>
          this.transposeNote(n, shift, normalizedNew, preferFlats)
        )
      : undefined;

    const scale = this.buildScale(normalizedNew);
    const diatonicTable = this.rn.diatonicTable(normalizedNew);
    const chords = this.buildChordDefinitions(diatonicTable);
    const romans = diatonicTable.map((e) => e.roman);

    const cadenceSymbols = model.cadence
      ? this.resolveRomanList(model.cadence.chords, normalizedNew)
      : [];

    const progressionSymbols = progression
      ? progression.chords
      : model.progression
        ? this.resolveRomanList(model.progression.romans, normalizedNew)
        : [];

    const updated: MusicalModel = {
      key: normalizedNew,
      tracks,
      measureChords,
      scale,
      chords,
      romans,
      harmonization,
      progression,
      cadence,
      voiceLeading,
      harmonicTimeline,
      clipboard,
    };

    const meta: TranspositionMeta = {
      oldKey: normalizedOld,
      newKey: normalizedNew,
      semitoneShift: shift,
      signature,
      scale,
      diatonicTable,
      cadenceSymbols,
      progressionSymbols,
    };

    return { model: updated, meta };
  }

  transposePitch(pitch: string, semitones: number, key: string): string {
    if (!this.isPitchable(pitch)) return pitch;
    const preferFlats = this.ks.getSignature(key).kind === "flat";
    const midi = parsePitch(pitch) + semitones;
    return this.spellMidi(midi, preferFlats);
  }

  transposeNote(
    note: Note,
    semitones: number,
    key: string,
    preferFlats?: boolean
  ): Note {
    const flats =
      preferFlats ?? this.ks.getSignature(key).kind === "flat";
    const pitch = this.isPitchable(note.pitch)
      ? this.spellMidi(parsePitch(note.pitch) + semitones, flats)
      : note.pitch;

    return {
      id: note.id,
      pitch,
      duration: note.duration,
      velocity: note.velocity,
      time: note.time,
      instrument: note.instrument,
      track: note.track,
      staffClef: note.staffClef,
      writtenDuration: note.writtenDuration,
      dotted: note.dotted,
      dynamic: note.dynamic,
    };
  }

  transposeTracks(tracks: Tracks, semitones: number, newKey: string): Tracks {
    const preferFlats = this.ks.getSignature(newKey).kind === "flat";
    const mapNotes = (notes: Note[]) =>
      notes.map((n) => this.transposeNote(n, semitones, newKey, preferFlats));

    return {
      strings: mapNotes(tracks.strings),
      woodwinds: mapNotes(tracks.woodwinds),
      brass: mapNotes(tracks.brass),
      percussion: tracks.percussion.map((n) =>
        this.isPitchable(n.pitch)
          ? this.transposeNote(n, semitones, newKey, preferFlats)
          : n
      ),
    };
  }

  transposeChordSymbol(
    symbol: string,
    oldKey: string,
    newKey: string
  ): string {
    const trimmed = symbol.trim();
    if (!trimmed) return symbol;

    const rootMatch = trimmed.match(/^([A-G](?:#|b)?)(.*)$/i);
    if (!rootMatch) return trimmed;

    const suffix = (rootMatch[2] ?? "").trim();
    const suffixLower = suffix.toLowerCase();
    if (
      suffix &&
      (!this.isStandardChordSuffix(suffix) ||
        suffixLower === "dim7" ||
        suffixLower === "°7" ||
        suffixLower === "m7b5")
    ) {
      return this.transposeChordByRoot(trimmed, oldKey, newKey);
    }

    try {
      const analysis = this.rn.analyzeChordSymbol(trimmed, oldKey);
      const romanToken = this.romanTokenFromSymbol(trimmed, analysis);
      const resolved = this.rn.chordSymbol(romanToken, newKey);
      if (suffix && this.suffixLost(suffix, resolved)) {
        return this.transposeChordByRoot(trimmed, oldKey, newKey);
      }
      return resolved;
    } catch {
      try {
        return this.transposeChordByRoot(trimmed, oldKey, newKey);
      } catch {
        return trimmed;
      }
    }
  }

  transposeMeasureChords(
    measureChords: Record<number, string>,
    oldKey: string,
    newKey: string
  ): Record<number, string> {
    const out: Record<number, string> = {};
    for (const [measure, symbol] of Object.entries(measureChords)) {
      out[Number(measure)] = this.transposeChordSymbol(symbol, oldKey, newKey);
    }
    return out;
  }

  transposeHarmonization(
    harmonization: HarmonizationResult,
    semitones: number,
    oldKey: string,
    newKey: string
  ): HarmonizationResult {
    const preferFlats = this.ks.getSignature(newKey).kind === "flat";
    const mapVoice = (notes: Note[]) =>
      notes.map((n) => this.transposeNote(n, semitones, newKey, preferFlats));

    return {
      soprano: mapVoice(harmonization.soprano),
      alto: mapVoice(harmonization.alto),
      tenor: mapVoice(harmonization.tenor),
      bass: mapVoice(harmonization.bass),
      chords: [...harmonization.chords],
    };
  }

  transposeProgression(
    progression: ProgressionResult,
    newKey: string
  ): ProgressionResult {
    const chords = this.resolveRomanList(progression.romans, newKey);
    return {
      romans: [...progression.romans],
      chords,
      length: progression.length,
    };
  }

  transposeCadence(cadence: CadenceResult, newKey: string): CadenceResult {
    return {
      type: cadence.type,
      label: cadence.label,
      degrees: [...cadence.degrees],
      chords: [...cadence.chords],
    };
  }

  transposeVoiceLeading(
    voiceLeading: NonNullable<MusicalModel["voiceLeading"]>,
    semitones: number,
    oldKey: string,
    newKey: string
  ): NonNullable<MusicalModel["voiceLeading"]> {
    return {
      voices: this.transposeHarmonization(
        voiceLeading.voices,
        semitones,
        oldKey,
        newKey
      ),
      hints: [...voiceLeading.hints],
    };
  }

  transposeHarmonicTimeline(
    timeline: HarmonicTimelineAnalysis,
    oldKey: string,
    newKey: string
  ): HarmonicTimelineAnalysis {
    return {
      homeKey: newKey,
      measureCount: timeline.measureCount,
      cells: timeline.cells.map((cell) => ({
        measure: cell.measure,
        chord: this.transposeChordSymbol(cell.chord, oldKey, newKey),
        impliedKey:
          cell.impliedKey === timeline.homeKey
            ? newKey
            : this.normalizeKey(cell.impliedKey),
      })),
      events: timeline.events.map((event) => ({
        ...event,
        detail:
          event.type === "key_change" && event.detail.includes(timeline.homeKey)
            ? event.detail.replace(timeline.homeKey, newKey)
            : event.detail,
      })),
    };
  }

  buildScale(key: string): ScaleResult {
    const parsed = this.cof.parseKey(key);
    const signature = this.ks.getSignature(key);
    return {
      pitchClasses: this.rn.scalePitchClasses(key),
      label: signature.labelVi,
      tonic: parsed.tonic,
    };
  }

  resolveRomanList(romans: string[], key: string): string[] {
    return romans.map((roman) => {
      try {
        return this.rn.chordSymbol(roman, key);
      } catch {
        return roman;
      }
    });
  }

  isPitchable(pitch: string): boolean {
    return PITCH_PATTERN.test(pitch.trim());
  }

  private buildChordDefinitions(
    table: ReturnType<RomanNumeralEngine["diatonicTable"]>
  ): ChordDefinition[] {
    return table.map((entry) => ({
      symbol: entry.chordSymbol,
      roman: entry.roman,
      root: entry.rootPitchClass,
      pitchClasses: this.triadPitchClasses(
        entry.rootPitchClass,
        entry.quality
      ),
    }));
  }

  private triadPitchClasses(
    root: number,
    quality: string
  ): number[] {
    const intervals = TRIAD_INTERVALS[quality] ?? TRIAD_INTERVALS.major;
    return intervals.map((i) => this.cof.mod12(root + i));
  }

  private spellMidi(midi: number, preferFlats: boolean): string {
    const pc = this.cof.mod12(midi);
    const octave = Math.floor(midi / 12) - 1;
    const name = this.cof.pitchClassToName(pc, preferFlats);
    return `${name}${octave}`;
  }

  private romanTokenFromSymbol(
    symbol: string,
    analysis: RomanAnalysis
  ): string {
    const suffix = symbol.trim().replace(/^[A-G](?:#|b)?/i, "");
    if (!suffix) return analysis.roman;

    const lower = suffix.toLowerCase();
    if (lower === "7") return `${analysis.roman}7`;
    if (lower === "maj7" || lower === "δ") return `${analysis.roman}maj7`;
    if (lower === "m7") {
      return analysis.quality === "minor"
        ? `${analysis.roman}7`
        : `${analysis.roman}m7`;
    }
    if (lower === "dim" || lower === "°") return analysis.roman;
    if (lower === "m" || lower.startsWith("min")) return analysis.roman;
    if (lower === "aug" || lower === "+") return analysis.roman;

    return analysis.roman;
  }

  private transposeChordByRoot(
    symbol: string,
    oldKey: string,
    newKey: string
  ): string {
    const shift = this.semitoneShift(oldKey, newKey);
    const match = symbol.trim().match(/^([A-G](?:#|b)?)(.*)$/i);
    if (!match) return symbol;

    const rootPc = this.cof.pitchClassFromNoteName(match[1]);
    const suffix = match[2] ?? "";
    const newRoot = this.cof.addSemitones(rootPc, shift);
    const sig = this.ks.getSignature(newKey);
    const rootName = this.cof.pitchClassToName(
      newRoot,
      sig.kind === "flat"
    );
    return `${rootName}${suffix}`;
  }

  private isStandardChordSuffix(suffix: string): boolean {
    const lower = suffix.toLowerCase();
    return (
      lower === "" ||
      lower === "m" ||
      lower.startsWith("min") ||
      lower === "dim" ||
      lower === "°" ||
      lower === "dim7" ||
      lower === "°7" ||
      lower === "aug" ||
      lower === "+" ||
      lower === "7" ||
      lower === "maj7" ||
      lower === "δ" ||
      lower === "m7" ||
      lower === "m7b5"
    );
  }

  private suffixLost(originalSuffix: string, resolved: string): boolean {
    const lower = originalSuffix.toLowerCase();
    const resolvedLower = resolved.toLowerCase();
    if (lower === "aug" || lower === "+") {
      return !resolvedLower.includes("aug") && !resolvedLower.includes("+");
    }
    if (lower === "dim" || lower === "°") {
      return !resolvedLower.includes("dim") && !resolvedLower.includes("°");
    }
    if (lower === "m" || lower.startsWith("min")) {
      return !resolvedLower.includes("m");
    }
    return false;
  }
}
