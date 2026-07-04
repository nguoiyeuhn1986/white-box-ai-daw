import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import { ModulationEngine } from "../modulation/ModulationEngine";
import { RomanNumeralEngine } from "../romanNumeral/RomanNumeralEngine";
import type { HarmonicFunction } from "../romanNumeral/types";
import type { RomanAnalysis } from "../romanNumeral/types";
import type { MusicalModel } from "../transposition/types";
import type {
  ClimaxTiming,
  HarmonicTensionAnalysis,
  HarmonicTensionInput,
  HarmonicTensionPoint,
  TensionArc,
  TensionPhase,
} from "./types";

const FUNCTION_TENSION: Record<HarmonicFunction, number> = {
  T: 18,
  S: 48,
  D: 72,
  other: 58,
};

const FUNCTION_GRAVITY: Record<HarmonicFunction, number> = {
  T: 90,
  S: 62,
  D: 35,
  other: 28,
};

/**
 * Harmonic Tension Engine — phân tích căng thẳng hòa âm cho AI cao trào.
 * Một API chính: `analyze(input)`.
 */
export class HarmonicTensionEngine {
  private readonly cof = new CircleOfFifthsEngine();
  private readonly rn = new RomanNumeralEngine();
  private readonly mod = new ModulationEngine();

  analyze(input: HarmonicTensionInput): HarmonicTensionAnalysis {
    const key = this.cof.formatKey(this.cof.parseKey(input.key));
    const measures = this.sortedMeasures(input.measureChords);

    if (measures.length === 0) {
      return this.emptyAnalysis(key);
    }

    const model: MusicalModel = {
      key,
      tracks: { strings: [], woodwinds: [], brass: [], percussion: [] },
      measureChords: input.measureChords,
    };
    const modulations = this.mod.analyzeModulations(model);
    const modMeasures = new Set(modulations.map((m) => m.measure));

    const romans = measures.map((m) =>
      this.rn.analyzeChordSymbol(input.measureChords[m]!, key).roman
    );

    const points: HarmonicTensionPoint[] = measures.map((measure, i) => {
      const chord = input.measureChords[measure]!;
      const analysis = this.rn.analyzeChordSymbol(chord, key);
      const prev = i > 0 ? romans[i - 1] : null;
      const curr = romans[i]!;
      const transition = prev
        ? this.transitionMetrics(prev, curr)
        : { cadenceStrength: 0, release: 0, tensionDelta: 0 };

      let instability = this.instabilityFromAnalysis(analysis);
      if (modMeasures.has(measure)) instability = Math.min(100, instability + 28);

      const harmonicTension = this.clamp(
        FUNCTION_TENSION[analysis.function] +
          (analysis.isDiatonic ? 0 : 22) +
          Math.abs(analysis.alteration) * 8 +
          this.extensionTension(chord) +
          (transition.tensionDelta > 0 ? transition.tensionDelta * 0.3 : 0)
      );

      const tonalGravity = this.clamp(
        FUNCTION_GRAVITY[analysis.function] -
          (analysis.isDiatonic ? 0 : 18) -
          Math.abs(analysis.alteration) * 6
      );

      return {
        measure,
        chord,
        roman: analysis.roman,
        harmonicTension,
        tonalGravity,
        cadenceStrength: transition.cadenceStrength,
        instability,
        release: transition.release,
      };
    });

    return this.summarize(key, points, romans);
  }

  /** Gợi ý chỉnh measureChords để tăng cao trào hòa âm. */
  suggestClimaxChords(
    measureChords: Record<number, string>,
    key: string,
    targetMeasure: number
  ): Record<number, string> {
    const normalized = this.cof.formatKey(this.cof.parseKey(key));
    const measures = this.sortedMeasures(measureChords);
    if (measures.length === 0) return measureChords;

    const out = { ...measureChords };
    const climax =
      measures.find((m) => m >= targetMeasure) ??
      measures[measures.length - 1]!;
    const climaxIdx = measures.indexOf(climax);
    const before = measures[Math.max(0, climaxIdx - 1)];
    const after = measures[Math.min(measures.length - 1, climaxIdx + 1)];

    const ii = this.rn.chordSymbol("ii", normalized);
    const V = this.rn.chordSymbol("V", normalized);
    const I = this.rn.chordSymbol("I", normalized);
    const V7 = V.includes("7") ? V : `${V}7`;

    if (before !== undefined) out[before] = ii;
    out[climax] = V7;
    if (after !== undefined && after !== climax) out[after] = I;

    return out;
  }

  climaxTiming(analysis: HarmonicTensionAnalysis): ClimaxTiming {
    return analysis.climax;
  }

  private summarize(
    key: string,
    points: HarmonicTensionPoint[],
    romans: string[]
  ): HarmonicTensionAnalysis {
    const tensions = points.map((p) => p.harmonicTension);
    const avgTension = this.average(tensions);
    const peakTension = Math.max(...tensions);
    const peakMeasure =
      points.find((p) => p.harmonicTension === peakTension)?.measure ?? null;

    const last = points[points.length - 1]!;
    const cadenceStrength = Math.max(...points.map((p) => p.cadenceStrength));
    const tonalGravity = this.average(points.map((p) => p.tonalGravity));
    const instability = this.average(points.map((p) => p.instability));
    const release = this.average(points.map((p) => p.release));

    const arc = this.detectArc(points);
    const climax = this.buildClimaxTiming(points, romans, arc);

    const labelEn = `Tension ${Math.round(avgTension)} · Peak m${peakMeasure ?? "—"} · ${arc}`;
    const labelVi = `Căng thẳng ${Math.round(avgTension)} · Đỉnh ô ${peakMeasure ?? "—"} · ${this.arcVi(arc)}`;

    const guidanceEn = climax.shouldBuildClimax
      ? `Build climax around measure ${climax.recommendedMeasure ?? peakMeasure}: ${climax.reasonEn}`
      : climax.reasonEn;
    const guidanceVi = climax.shouldBuildClimax
      ? `Nên tạo cao trào quanh ô ${climax.recommendedMeasure ?? peakMeasure}: ${climax.reasonVi}`
      : climax.reasonVi;

    return {
      key,
      points,
      avgTension,
      peakTension,
      peakMeasure,
      avgInstability: instability,
      avgRelease: release,
      cadenceStrength,
      tonalGravity,
      harmonicTension: last.harmonicTension,
      instability: last.instability,
      release: last.release,
      arc,
      climax,
      labelVi,
      labelEn,
      guidanceVi,
      guidanceEn,
    };
  }

  private buildClimaxTiming(
    points: HarmonicTensionPoint[],
    romans: string[],
    arc: TensionArc
  ): ClimaxTiming {
    const n = points.length;
    const lastIdx = n - 1;
    const progress = lastIdx > 0 ? lastIdx / Math.max(lastIdx, 3) : 0;
    const peak = points.reduce(
      (best, p) => (p.harmonicTension > best.harmonicTension ? p : best),
      points[0]!
    );
    const tail = romans.slice(-2);
    const hasPac =
      this.romanCore(tail[0] ?? "").match(/^V/i) &&
      this.romanCore(tail[1] ?? "").match(/^I$/i);

    const climaxMeasure =
      points[Math.max(0, Math.floor(n * 0.72))]?.measure ??
      peak.measure;

    let phase: TensionPhase = "development";
    if (hasPac && peak.harmonicTension < 55) phase = "resolution";
    else if (peak.measure === points[lastIdx]?.measure && peak.harmonicTension >= 65)
      phase = "climax";
    else if (progress < 0.35) phase = "exposition";
    else if (arc === "resolved") phase = "resolution";

    const currentTension = points[lastIdx]?.harmonicTension ?? 0;
    const roomToBuild = peak.harmonicTension - currentTension;
    const lateEnough = lastIdx >= 2 && points[lastIdx]!.measure >= 2;
    const lowTensionNow = currentTension < peak.harmonicTension * 0.75;
    const unresolved = !hasPac && this.romanCore(romans[lastIdx] ?? "") !== "I";

    const shouldBuildClimax =
      lateEnough &&
      unresolved &&
      (lowTensionNow || arc === "rising" || phase === "development");

    const climaxReadiness = this.clamp(
      (shouldBuildClimax ? 55 : 25) +
        (unresolved ? 20 : 0) +
        (arc === "rising" ? 15 : 0) +
        Math.min(20, roomToBuild * 0.4)
    );

    let reasonEn: string;
    let reasonVi: string;
    if (shouldBuildClimax) {
      reasonEn =
        "Harmonic tension has headroom before cadence — intensify dominant area (ii–V7) then resolve.";
      reasonVi =
        "Căng thẳng hòa âm còn dư trước cadence — tăng vùng dominant (ii–V7) rồi giải quyết.";
    } else if (phase === "climax") {
      reasonEn = "Tension peak reached — sustain or prepare release to tonic.";
      reasonVi = "Đã đạt đỉnh căng thẳng — giữ hoặc chuẩn bị giải quyết về chủ âm.";
    } else if (hasPac) {
      reasonEn = "Authentic cadence detected — tension released.";
      reasonVi = "Đã có cadence chính thống — căng thẳng được giải quyết.";
    } else {
      reasonEn = "Continue developing tension toward dominant before final cadence.";
      reasonVi = "Tiếp tục phát triển căng thẳng hướng dominant trước cadence cuối.";
    }

    return {
      shouldBuildClimax,
      climaxReadiness,
      recommendedMeasure: climaxMeasure,
      phase,
      reasonVi,
      reasonEn,
    };
  }

  private detectArc(points: HarmonicTensionPoint[]): TensionArc {
    if (points.length < 2) return "plateau";

    const first = points[0]!.harmonicTension;
    const last = points[points.length - 1]!.harmonicTension;
    const peak = Math.max(...points.map((p) => p.harmonicTension));
    const lastRelease = points[points.length - 1]!.release;

    if (lastRelease >= 70 && last < first) return "resolved";
    if (last >= peak * 0.9 && peak >= 65) return "climax_near";
    if (last > first + 12) return "rising";
    if (last < first - 12) return "falling";
    return "plateau";
  }

  private transitionMetrics(
    prevRoman: string,
    currRoman: string
  ): { cadenceStrength: number; release: number; tensionDelta: number } {
    const prev = this.romanCore(prevRoman);
    const curr = this.romanCore(currRoman);
    const prevT = this.romanTension(prev);
    const currT = this.romanTension(curr);
    const tensionDelta = currT - prevT;

    if (/^V/i.test(prev) && /^I$/i.test(curr)) {
      return { cadenceStrength: 95, release: 88, tensionDelta: -40 };
    }
    if (/^V/i.test(prev) && /^vi$/i.test(curr)) {
      return { cadenceStrength: 62, release: 45, tensionDelta: -15 };
    }
    if (/^IV/i.test(prev) && /^I$/i.test(curr)) {
      return { cadenceStrength: 78, release: 75, tensionDelta: -30 };
    }
    if (/^V/i.test(curr)) {
      return { cadenceStrength: 55, release: 10, tensionDelta: 25 };
    }
    if (/^I$/i.test(curr)) {
      return { cadenceStrength: 40, release: 60, tensionDelta: -20 };
    }
    return { cadenceStrength: 20, release: 15, tensionDelta };
  }

  private instabilityFromAnalysis(analysis: RomanAnalysis): number {
    let score = analysis.isDiatonic ? 12 : 48;
    score += Math.abs(analysis.alteration) * 12;
    if (analysis.function === "other") score += 18;
    if (analysis.quality === "diminished") score += 15;
    score += this.extensionTension(analysis.chordSymbol) * 0.5;
    return this.clamp(score);
  }

  private extensionTension(symbol: string | null | undefined): number {
    if (!symbol) return 0;
    if (/dim7|°7|hdim7/i.test(symbol)) return 22;
    if (/7/i.test(symbol)) return 14;
    if (/sus/i.test(symbol)) return 10;
    return 6;
  }

  private romanTension(romanCore: string): number {
    if (/^V/i.test(romanCore)) return 75;
    if (/^IV/i.test(romanCore)) return 50;
    if (/^vi$/i.test(romanCore)) return 42;
    if (/^I$/i.test(romanCore)) return 18;
    if (/^ii/i.test(romanCore)) return 38;
    return 55;
  }

  private romanCore(roman: string): string {
    return roman.replace(/(maj7|m7|dim7|hdim7|°7|7|Δ|sus4|sus2).*$/i, "").trim();
  }

  private sortedMeasures(chords: Record<number, string>): number[] {
    return Object.keys(chords)
      .map(Number)
      .filter((n) => !Number.isNaN(n) && chords[n]?.trim())
      .sort((a, b) => a - b);
  }

  private emptyAnalysis(key: string): HarmonicTensionAnalysis {
    const climax: ClimaxTiming = {
      shouldBuildClimax: true,
      climaxReadiness: 70,
      recommendedMeasure: 2,
      phase: "exposition",
      reasonVi: "Chưa có progression — AI nên xây I–IV–V–I rồi tăng dominant trước cadence.",
      reasonEn: "No progression yet — build I–IV–V–I then intensify dominant before cadence.",
    };
    return {
      key,
      points: [],
      avgTension: 0,
      peakTension: 0,
      peakMeasure: null,
      avgInstability: 0,
      avgRelease: 0,
      cadenceStrength: 0,
      tonalGravity: 50,
      harmonicTension: 0,
      instability: 0,
      release: 0,
      arc: "plateau",
      climax,
      labelVi: "Chưa có dữ liệu hòa âm",
      labelEn: "No harmonic data",
      guidanceVi: climax.reasonVi,
      guidanceEn: climax.reasonEn,
    };
  }

  private average(nums: number[]): number {
    if (nums.length === 0) return 0;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  }

  private clamp(n: number): number {
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  private arcVi(arc: TensionArc): string {
    const map: Record<TensionArc, string> = {
      rising: "đang tăng",
      falling: "đang giảm",
      plateau: "ổn định",
      climax_near: "gần cao trào",
      resolved: "đã giải quyết",
    };
    return map[arc];
  }
}
