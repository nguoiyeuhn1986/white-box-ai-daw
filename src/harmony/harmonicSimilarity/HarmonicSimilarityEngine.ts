import { parsePitch } from "@/lib/pitchUtils";
import type { Note } from "@/types/music";
import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import { RomanNumeralEngine } from "../romanNumeral/RomanNumeralEngine";
import type {
  HarmonicSimilarityResult,
  LibrarySimilarityMatch,
  ProgressionInput,
  RepetitionRisk,
  SegmentInput,
  SimilarityBreakdown,
  SimilarityKind,
  ThemeInput,
} from "./types";

interface MelodyFeatures {
  pitchClasses: number[];
  intervals: number[];
  durations: number[];
}

/**
 * Harmonic Similarity Engine — so sánh progression, theme, segment.
 * Giúp AI tránh lặp quá mức hoặc đánh giá mức độ biến đổi.
 */
export class HarmonicSimilarityEngine {
  private readonly cof = new CircleOfFifthsEngine();
  private readonly rn = new RomanNumeralEngine();

  compareProgressions(
    a: ProgressionInput,
    b: ProgressionInput
  ): HarmonicSimilarityResult {
    const romansA = this.resolveRomans(a);
    const romansB = this.resolveRomans(b);

    if (romansA.length === 0 || romansB.length === 0) {
      return this.emptyResult("progression");
    }

    const harmonic = this.romanSequenceSimilarity(romansA, romansB);
    const breakdown: SimilarityBreakdown = {
      harmonic,
      melodic: null,
      rhythmic: null,
      overall: harmonic,
    };

    return this.buildResult("progression", breakdown);
  }

  compareThemes(a: ThemeInput, b: ThemeInput): HarmonicSimilarityResult {
    const fa = this.melodyFeatures(a.notes);
    const fb = this.melodyFeatures(b.notes);

    if (fa.pitchClasses.length === 0 || fb.pitchClasses.length === 0) {
      return this.emptyResult("theme");
    }

    const melodic = this.blend(
      this.pitchSequenceSimilarity(fa.pitchClasses, fb.pitchClasses),
      this.contourSimilarity(fa.intervals, fb.intervals),
      0.58,
      0.42
    );
    const rhythmic = this.durationSimilarity(fa.durations, fb.durations);

    const breakdown: SimilarityBreakdown = {
      harmonic: null,
      melodic,
      rhythmic,
      overall: this.blend(melodic, rhythmic, 0.82, 0.18),
    };

    return this.buildResult("theme", breakdown);
  }

  compareSegments(a: SegmentInput, b: SegmentInput): HarmonicSimilarityResult {
    const themeA: ThemeInput = { notes: a.notes };
    const themeB: ThemeInput = { notes: b.notes };
    const themeResult = this.compareThemes(themeA, themeB);

    const hasHarmony =
      Boolean(a.measureChords && Object.keys(a.measureChords).length > 0) &&
      Boolean(b.measureChords && Object.keys(b.measureChords).length > 0);

    let harmonic: number | null = null;
    if (hasHarmony && a.key && b.key) {
      harmonic = this.compareProgressions(
        { key: a.key, measureChords: a.measureChords },
        { key: b.key, measureChords: b.measureChords }
      ).score;
    }

    const melodic = themeResult.breakdown.melodic;
    const rhythmic = themeResult.breakdown.rhythmic;

    let overall: number;
    if (harmonic !== null && melodic !== null) {
      overall = this.blend(harmonic, melodic, 0.5, 0.5);
      if (rhythmic !== null) {
        overall = this.blend(overall, rhythmic, 0.88, 0.12);
      }
    } else if (melodic !== null) {
      overall = themeResult.score;
    } else {
      overall = 0;
    }

    const breakdown: SimilarityBreakdown = {
      harmonic,
      melodic,
      rhythmic,
      overall,
    };

    return this.buildResult("segment", breakdown);
  }

  /** So sánh theme với nhiều mục thư viện — trả về match có score cao nhất. */
  compareThemeToLibrary(
    theme: ThemeInput,
    entries: { id: string; name: string; notes: Note[] }[]
  ): { best: LibrarySimilarityMatch | null; matches: LibrarySimilarityMatch[] } {
    const matches = entries
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        result: this.compareThemes(theme, { notes: entry.notes }),
      }))
      .sort((x, y) => y.result.score - x.result.score);

    return { best: matches[0] ?? null, matches };
  }

  assessRepetitionRisk(score: number): RepetitionRisk {
    if (score >= 82) return "high";
    if (score >= 55) return "moderate";
    return "low";
  }

  private resolveRomans(input: ProgressionInput): string[] {
    if (input.romans?.length) {
      return input.romans.map((r) => this.romanCore(r));
    }
    if (!input.measureChords) return [];

    const key = this.cof.formatKey(this.cof.parseKey(input.key));
    return Object.keys(input.measureChords)
      .map(Number)
      .filter((n) => !Number.isNaN(n))
      .sort((x, y) => x - y)
      .map((m) =>
        this.romanCore(
          this.rn.analyzeChordSymbol(input.measureChords![m]!, key).roman
        )
      );
  }

  private romanSequenceSimilarity(a: string[], b: string[]): number {
    const lcs = this.lcsLength(a, b);
    const maxLen = Math.max(a.length, b.length, 1);
    const sequenceScore = (lcs / maxLen) * 100;

    const bigrams = (arr: string[]) =>
      arr.slice(0, -1).map((x, i) => `${x}->${arr[i + 1]}`);
    const transScore = this.jaccardSimilarity(bigrams(a), bigrams(b)) * 100;

    const tailA = a.slice(-2).join("|");
    const tailB = b.slice(-2).join("|");
    const cadenceBonus = tailA === tailB && tailA.length > 0 ? 12 : 0;

    return this.clamp(this.blend(sequenceScore, transScore, 0.62, 0.38) + cadenceBonus);
  }

  private melodyFeatures(notes: Note[]): MelodyFeatures {
    const sorted = [...notes]
      .filter((n) => n.velocity > 0)
      .sort((x, y) => x.time - y.time || x.pitch.localeCompare(y.pitch));

    const pitchClasses = sorted.map((n) => parsePitch(n.pitch) % 12);
    const intervals: number[] = [];
    for (let i = 1; i < pitchClasses.length; i++) {
      let d = pitchClasses[i]! - pitchClasses[i - 1]!;
      if (d > 6) d -= 12;
      if (d < -6) d += 12;
      intervals.push(d);
    }

    const durations = sorted.map((n) =>
      Number(n.duration.toFixed(3))
    );

    return { pitchClasses, intervals, durations };
  }

  private pitchSequenceSimilarity(a: number[], b: number[]): number {
    const dist = this.levenshtein(
      a.map(String),
      b.map(String),
      (x, y) => (x === y ? 0 : this.pitchCost(+x, +y))
    );
    const maxLen = Math.max(a.length, b.length, 1);
    return this.clamp((1 - dist / maxLen) * 100);
  }

  private pitchCost(a: number, b: number): number {
    const d = Math.min(Math.abs(a - b), 12 - Math.abs(a - b));
    if (d === 0) return 0;
    if (d <= 2) return 0.45;
    if (d <= 4) return 0.75;
    return 1;
  }

  private contourSimilarity(a: number[], b: number[]): number {
    if (a.length === 0 || b.length === 0) return 0;
    const sign = (n: number) => (n > 0 ? 1 : n < 0 ? -1 : 0);
    const sa = a.map(sign);
    const sb = b.map(sign);
    const dist = this.levenshtein(
      sa.map(String),
      sb.map(String),
      (x, y) => (x === y ? 0 : 0.65)
    );
    const maxLen = Math.max(sa.length, sb.length, 1);
    return this.clamp((1 - dist / maxLen) * 100);
  }

  private durationSimilarity(a: number[], b: number[]): number {
    if (a.length === 0 || b.length === 0) return 0;
    const norm = (arr: number[]) => {
      const max = Math.max(...arr, 0.001);
      return arr.map((v) => Number((v / max).toFixed(3)));
    };
    const na = norm(a);
    const nb = norm(b);
    const dist = this.levenshtein(
      na.map(String),
      nb.map(String),
      (x, y) => Math.min(1, Math.abs(+x - +y))
    );
    const maxLen = Math.max(na.length, nb.length, 1);
    return this.clamp((1 - dist / maxLen) * 100);
  }

  private buildResult(
    kind: SimilarityKind,
    breakdown: SimilarityBreakdown
  ): HarmonicSimilarityResult {
    const score = this.clamp(breakdown.overall);
    const variation = 100 - score;
    const repetitionRisk = this.assessRepetitionRisk(score);

    const { labelVi, labelEn, guidanceVi, guidanceEn } = this.labels(
      kind,
      score,
      repetitionRisk
    );

    return {
      kind,
      score,
      variation,
      repetitionRisk,
      breakdown: { ...breakdown, overall: score },
      labelVi,
      labelEn,
      guidanceVi,
      guidanceEn,
    };
  }

  private labels(
    kind: SimilarityKind,
    score: number,
    risk: RepetitionRisk
  ): {
    labelVi: string;
    labelEn: string;
    guidanceVi: string;
    guidanceEn: string;
  } {
    const kindVi =
      kind === "progression"
        ? "tiến trình hòa âm"
        : kind === "theme"
          ? "chủ đề"
          : "đoạn nhạc";
    const kindEn =
      kind === "progression" ? "progression" : kind === "theme" ? "theme" : "segment";

    const labelVi = `Tương đồng ${kindVi}: ${Math.round(score)}% · Biến đổi ${Math.round(100 - score)}%`;
    const labelEn = `${kindEn} similarity: ${Math.round(score)}% · Variation ${Math.round(100 - score)}%`;

    let guidanceVi: string;
    let guidanceEn: string;

    if (risk === "high") {
      guidanceVi =
        "Rủi ro lặp cao — nên đổi progression, contour hoặc nhịp điệu trước khi AI tiếp tục.";
      guidanceEn =
        "High repetition risk — vary progression, contour, or rhythm before AI continues.";
    } else if (risk === "moderate") {
      guidanceVi =
        "Mức tương đồng vừa — có liên hệ chủ đề nhưng vẫn đủ khác biệt để phát triển.";
      guidanceEn =
        "Moderate similarity — related material with room for development.";
    } else {
      guidanceVi =
        "Khác biệt rõ — phù hợp làm ý mới hoặc contrast section.";
      guidanceEn =
        "Distinct material — suitable for new ideas or contrast sections.";
    }

    return { labelVi, labelEn, guidanceVi, guidanceEn };
  }

  private emptyResult(kind: SimilarityKind): HarmonicSimilarityResult {
    return this.buildResult(kind, {
      harmonic: null,
      melodic: null,
      rhythmic: null,
      overall: 0,
    });
  }

  private lcsLength(a: string[], b: string[]): number {
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        dp[i]![j] =
          a[i - 1] === b[j - 1]
            ? dp[i - 1]![j - 1]! + 1
            : Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      }
    }
    return dp[m]![n]!;
  }

  private jaccardSimilarity(a: string[], b: string[]): number {
    if (a.length === 0 && b.length === 0) return 1;
    const setA = new Set(a);
    const setB = new Set(b);
    let inter = 0;
    for (const x of setA) if (setB.has(x)) inter++;
    const union = new Set([...setA, ...setB]).size;
    return union === 0 ? 0 : inter / union;
  }

  private levenshtein(
    a: string[],
    b: string[],
    cost: (x: string, y: string) => number
  ): number {
    const m = a.length;
    const n = b.length;
    const dp = Array.from({ length: m + 1 }, () => Array<number>(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i]![0] = i;
    for (let j = 0; j <= n; j++) dp[0]![j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const c = cost(a[i - 1]!, b[j - 1]!);
        dp[i]![j] = Math.min(
          dp[i - 1]![j]! + 1,
          dp[i]![j - 1]! + 1,
          dp[i - 1]![j - 1]! + c
        );
      }
    }
    return dp[m]![n]!;
  }

  private romanCore(roman: string): string {
    return roman.replace(/(maj7|m7|dim7|hdim7|°7|7|Δ|sus4|sus2).*$/i, "").trim();
  }

  private blend(a: number, b: number, wa: number, wb: number): number {
    return a * wa + b * wb;
  }

  private clamp(n: number): number {
    return Math.max(0, Math.min(100, Math.round(n)));
  }
}
