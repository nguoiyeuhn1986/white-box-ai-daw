import { parsePitch } from "@/lib/pitchUtils";
import { createNote, type HarmonizationResult, type Note } from "@/types/music";
import { KeySignatureEngine } from "../keySignature/KeySignatureEngine";
import { RomanNumeralEngine } from "../romanNumeral/RomanNumeralEngine";
import { UniversalTranspositionEngine } from "../transposition/UniversalTranspositionEngine";
import type { MusicalModel } from "../transposition/types";
import type {
  SatbVoice,
  VoiceLeadingAfterTranspositionResult,
  VoiceLeadingAnalysis,
  VoiceLeadingInput,
  VoiceLeadingIssue,
  VoiceLeadingIssueKind,
  VoiceLeadingRepairOptions,
} from "./types";

const VOICES: SatbVoice[] = ["soprano", "alto", "tenor", "bass"];

const VOICE_RANGE: Record<SatbVoice, { min: number; max: number }> = {
  soprano: { min: 60, max: 84 },
  alto: { min: 55, max: 79 },
  tenor: { min: 48, max: 72 },
  bass: { min: 36, max: 60 },
};

const BASE_HINTS_VI = [
  "Giữ nguyên âm chung giữa hai hợp âm liên tiếp khi có thể.",
  "Ưu tiên chuyển động bước nguyên âm ở các bè nội bộ.",
  "Tránh quãng năm và quãng tám song song giữa các bè ngoài.",
  "Tiến âm dẫn nên đi lên về chủ âm khi giải quyết V → I.",
];

/**
 * Voice Leading After Transposition — Phase H9.
 * Phân tích và sửa SATB sau chuyển giọng (H7/H8). Không rebuild notation.
 */
export class VoiceLeadingAfterTranspositionEngine {
  private readonly ks = new KeySignatureEngine();
  private readonly rn = new RomanNumeralEngine();
  private readonly tx = new UniversalTranspositionEngine();

  /**
   * API chính — phân tích + sửa voice leading sau transposition/modulation.
   */
  repairAfterTransposition(
    oldKey: string,
    newKey: string,
    input: VoiceLeadingInput,
    options: VoiceLeadingRepairOptions = {}
  ): VoiceLeadingAfterTranspositionResult {
    const normalizedOld = this.tx.normalizeKey(oldKey);
    const normalizedNew = this.tx.normalizeKey(newKey);
    const maxPasses = options.maxPasses ?? 3;
    const respell = options.respell ?? true;

    let voices = this.cloneVoices(input.voices);

    if (respell) {
      voices = this.respellVoices(voices, normalizedNew);
    }

    let fixesApplied = 0;
    let analysis = this.analyze(voices, normalizedNew);

    for (let pass = 0; pass < maxPasses && analysis.issues.length > 0; pass++) {
      const before = analysis.issues.length;
      voices = this.repairVoices(voices, normalizedNew, analysis.issues);
      analysis = this.analyze(voices, normalizedNew);
      fixesApplied += Math.max(0, before - analysis.issues.length);
    }

    const hints = this.mergeHints(input.hints ?? [], analysis);

    return {
      voices,
      analysis,
      repaired: fixesApplied > 0,
      fixesApplied,
      hints,
      oldKey: normalizedOld,
      newKey: normalizedNew,
    };
  }

  /** Áp dụng lên MusicalModel (harmonization + voiceLeading). */
  applyToModel(
    oldKey: string,
    newKey: string,
    model: MusicalModel,
    options?: VoiceLeadingRepairOptions
  ): MusicalModel & { voiceLeadingRepair: VoiceLeadingAfterTranspositionResult } {
    const source =
      model.voiceLeading?.voices ?? model.harmonization ?? this.emptyVoices();

    const repair = this.repairAfterTransposition(
      oldKey,
      newKey,
      {
        voices: source,
        hints: model.voiceLeading?.hints,
      },
      options
    );

    return {
      ...model,
      key: this.tx.normalizeKey(newKey),
      harmonization: repair.voices,
      voiceLeading: {
        voices: repair.voices,
        hints: repair.hints,
      },
      voiceLeadingRepair: repair,
    };
  }

  analyze(voices: HarmonizationResult, key: string): VoiceLeadingAnalysis {
    const issues: VoiceLeadingIssue[] = [];
    const steps = this.stepCount(voices);

    for (let step = 0; step < steps; step++) {
      issues.push(...this.detectCrossing(voices, step));
      issues.push(...this.detectRangeViolations(voices, step));

      if (step > 0) {
        issues.push(...this.detectParallels(voices, step - 1, step));
        issues.push(...this.detectLargeLeaps(voices, step - 1, step));
        issues.push(...this.detectLeadingToneDown(voices, key, step - 1, step));
      }
    }

    const score = this.scoreFromIssues(issues, steps);
    const hints = this.hintsFromIssues(issues, key);

    return { issues, score, hints };
  }

  private repairVoices(
    voices: HarmonizationResult,
    key: string,
    issues: VoiceLeadingIssue[]
  ): HarmonizationResult {
    const out = this.cloneVoices(voices);

    for (const issue of issues) {
      if (issue.kind === "voice_crossing") {
        this.fixCrossingAtStep(out, issue.step, key);
      } else if (
        issue.kind === "parallel_fifth" ||
        issue.kind === "parallel_octave"
      ) {
        const target = issue.voiceB ?? "alto";
        this.shiftVoiceOctave(out, target, issue.step, 12, key);
      } else if (issue.kind === "large_leap") {
        this.shiftVoiceOctave(out, issue.voiceA, issue.step, -12, key);
      } else if (issue.kind === "range_violation") {
        const range = VOICE_RANGE[issue.voiceA];
        const note = out[issue.voiceA][issue.step];
        if (!note) continue;
        const midi = parsePitch(note.pitch);
        const shift = midi > range.max ? -12 : 12;
        this.shiftVoiceOctave(out, issue.voiceA, issue.step, shift, key);
      }
    }

    return out;
  }

  private respellVoices(
    voices: HarmonizationResult,
    key: string
  ): HarmonizationResult {
    const preferFlats = this.ks.getSignature(key).kind === "flat";
    const map = (notes: Note[]) =>
      notes.map((n) =>
        this.tx.isPitchable(n.pitch)
          ? this.tx.transposeNote(n, 0, key, preferFlats)
          : n
      );

    return {
      soprano: map(voices.soprano),
      alto: map(voices.alto),
      tenor: map(voices.tenor),
      bass: map(voices.bass),
      chords: [...voices.chords],
    };
  }

  private detectParallels(
    voices: HarmonizationResult,
    prevStep: number,
    currStep: number
  ): VoiceLeadingIssue[] {
    const issues: VoiceLeadingIssue[] = [];

    for (let i = 0; i < VOICES.length; i++) {
      for (let j = i + 1; j < VOICES.length; j++) {
        const a = VOICES[i];
        const b = VOICES[j];
        const prevA = this.midiAt(voices, a, prevStep);
        const prevB = this.midiAt(voices, b, prevStep);
        const currA = this.midiAt(voices, a, currStep);
        const currB = this.midiAt(voices, b, currStep);
        if (
          prevA === null ||
          prevB === null ||
          currA === null ||
          currB === null
        ) {
          continue;
        }

        const motionA = currA - prevA;
        const motionB = currB - prevB;
        const sameDir =
          (motionA > 0 && motionB > 0) || (motionA < 0 && motionB < 0);
        if (!sameDir || motionA === 0 || motionB === 0) continue;

        const lowPrev = Math.min(prevA, prevB);
        const highPrev = Math.max(prevA, prevB);
        const lowCurr = Math.min(currA, currB);
        const highCurr = Math.max(currA, currB);

        if (this.isPerfectFifth(lowPrev, highPrev) && this.isPerfectFifth(lowCurr, highCurr)) {
          issues.push({
            kind: "parallel_fifth",
            step: currStep,
            voiceA: a,
            voiceB: b,
            severity: "error",
            messageVi: `Quãng năm song song giữa ${a} và ${b} tại bước ${currStep}.`,
          });
        }

        if (this.isPerfectOctave(lowPrev, highPrev) && this.isPerfectOctave(lowCurr, highCurr)) {
          issues.push({
            kind: "parallel_octave",
            step: currStep,
            voiceA: a,
            voiceB: b,
            severity: "error",
            messageVi: `Quãng tám song song giữa ${a} và ${b} tại bước ${currStep}.`,
          });
        }
      }
    }

    return issues;
  }

  private detectCrossing(
    voices: HarmonizationResult,
    step: number
  ): VoiceLeadingIssue[] {
    const midis = VOICES.map((v) => this.midiAt(voices, v, step));
    const issues: VoiceLeadingIssue[] = [];

    for (let i = 0; i < midis.length - 1; i++) {
      const upper = midis[i];
      const lower = midis[i + 1];
      if (upper !== null && lower !== null && upper < lower) {
        issues.push({
          kind: "voice_crossing",
          step,
          voiceA: VOICES[i + 1],
          severity: "error",
          messageVi: `${VOICES[i + 1]} vượt qua ${VOICES[i]} tại bước ${step}.`,
        });
      }
    }

    return issues;
  }

  private detectLargeLeaps(
    voices: HarmonizationResult,
    prevStep: number,
    currStep: number
  ): VoiceLeadingIssue[] {
    const issues: VoiceLeadingIssue[] = [];

    for (const voice of ["alto", "tenor"] as SatbVoice[]) {
      const prev = this.midiAt(voices, voice, prevStep);
      const curr = this.midiAt(voices, voice, currStep);
      if (prev === null || curr === null) continue;
      if (Math.abs(curr - prev) > 12) {
        issues.push({
          kind: "large_leap",
          step: currStep,
          voiceA: voice,
          severity: "warning",
          messageVi: `${voice} nhảy quãng lớn (${Math.abs(curr - prev)} nửa cung) tại bước ${currStep}.`,
        });
      }
    }

    return issues;
  }

  private detectLeadingToneDown(
    voices: HarmonizationResult,
    key: string,
    prevStep: number,
    currStep: number
  ): VoiceLeadingIssue[] {
    const prevRoman = voices.chords[prevStep] ?? "";
    const currRoman = voices.chords[currStep] ?? "";
    if (!/^V/i.test(prevRoman) || !/^I/i.test(currRoman)) return [];

    const parsed = this.tx.normalizeKey(key);
    const isMinor = parsed.endsWith("m");
    const scale = this.rn.scalePitchClasses(
      key,
      isMinor ? "harmonic_minor" : "major"
    );
    const leadingPc = scale[6];
    if (leadingPc === undefined) return [];

    const issues: VoiceLeadingIssue[] = [];

    for (const voice of ["alto", "tenor"] as SatbVoice[]) {
      const prev = this.midiAt(voices, voice, prevStep);
      const curr = this.midiAt(voices, voice, currStep);
      if (prev === null || curr === null) continue;
      if (prev % 12 !== leadingPc) continue;
      if (curr < prev) {
        issues.push({
          kind: "leading_tone_down",
          step: currStep,
          voiceA: voice,
          severity: "error",
          messageVi: `Tiến âm dẫn ở ${voice} đi xuống thay vì lên (V → I).`,
        });
      }
    }

    return issues;
  }

  private detectRangeViolations(
    voices: HarmonizationResult,
    step: number
  ): VoiceLeadingIssue[] {
    const issues: VoiceLeadingIssue[] = [];

    for (const voice of VOICES) {
      const midi = this.midiAt(voices, voice, step);
      if (midi === null) continue;
      const range = VOICE_RANGE[voice];
      if (midi < range.min || midi > range.max) {
        issues.push({
          kind: "range_violation",
          step,
          voiceA: voice,
          severity: "warning",
          messageVi: `${voice} ngoài vùng khuyến nghị tại bước ${step}.`,
        });
      }
    }

    return issues;
  }

  private fixCrossingAtStep(
    voices: HarmonizationResult,
    step: number,
    key: string
  ): void {
    for (let attempt = 0; attempt < 4; attempt++) {
      const crossing = this.detectCrossing(voices, step);
      if (crossing.length === 0) break;

      for (const issue of crossing) {
        this.shiftVoiceOctave(voices, issue.voiceA, step, -12, key);
      }
    }
  }

  private shiftVoiceOctave(
    voices: HarmonizationResult,
    voice: SatbVoice,
    step: number,
    semitones: number,
    key: string
  ): void {
    const note = voices[voice][step];
    if (!note || !this.tx.isPitchable(note.pitch)) return;
    voices[voice][step] = this.tx.transposeNote(note, semitones, key);
  }

  private scoreFromIssues(issues: VoiceLeadingIssue[], steps: number): number {
    if (steps === 0) return 100;
    let score = 100;
    for (const issue of issues) {
      score -= issue.severity === "error" ? 12 : 5;
    }
    return Math.max(0, Math.min(100, score));
  }

  private hintsFromIssues(
    issues: VoiceLeadingIssue[],
    key: string
  ): string[] {
    const hints = [...BASE_HINTS_VI];
    const kinds = new Set(issues.map((i) => i.kind));

    if (kinds.has("parallel_fifth") || kinds.has("parallel_octave")) {
      hints.push(
        "Sau chuyển giọng, kiểm tra lại quãng song song — cân nhắc đảo âm hoặc dịch octave bè nội bộ."
      );
    }
    if (kinds.has("voice_crossing")) {
      hints.push("Tránh bè chéo nhau: soprano > alto > tenor > bass.");
    }
    if (kinds.has("leading_tone_down")) {
      hints.push(`Trong ${key}, tiến âm dẫn (bậc 7) nên đi lên về tonic ở cadence V → I.`);
    }
    if (issues.length === 0) {
      hints.push("Voice leading sau chuyển giọng đạt chuẩn cơ bản.");
    }

    return hints;
  }

  private mergeHints(
    existing: string[],
    analysis: VoiceLeadingAnalysis
  ): string[] {
    const merged = [...existing];
    for (const hint of analysis.hints) {
      if (!merged.includes(hint)) merged.push(hint);
    }
    return merged;
  }

  private isPerfectFifth(low: number, high: number): boolean {
    return Math.abs(high - low) % 12 === 7;
  }

  private isPerfectOctave(low: number, high: number): boolean {
    const diff = Math.abs(high - low);
    return diff % 12 === 0 && diff > 0;
  }

  private midiAt(
    voices: HarmonizationResult,
    voice: SatbVoice,
    step: number
  ): number | null {
    const note = voices[voice][step];
    if (!note?.pitch || !this.tx.isPitchable(note.pitch)) return null;
    return parsePitch(note.pitch);
  }

  private stepCount(voices: HarmonizationResult): number {
    return Math.max(
      voices.soprano.length,
      voices.alto.length,
      voices.tenor.length,
      voices.bass.length,
      voices.chords.length
    );
  }

  private cloneVoices(voices: HarmonizationResult): HarmonizationResult {
    const clone = (notes: Note[]) => notes.map((n) => ({ ...n }));
    return {
      soprano: clone(voices.soprano),
      alto: clone(voices.alto),
      tenor: clone(voices.tenor),
      bass: clone(voices.bass),
      chords: [...voices.chords],
    };
  }

  private emptyVoices(): HarmonizationResult {
    return { soprano: [], alto: [], tenor: [], bass: [], chords: [] };
  }
}
