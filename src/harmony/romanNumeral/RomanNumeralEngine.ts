import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import { KeySignatureEngine } from "../keySignature/KeySignatureEngine";
import type { KeyMode } from "../circleOfFifths/types";
import type {
  DiatonicRomanEntry,
  HarmonicFunction,
  ParsedRoman,
  RomanAnalysis,
  RomanScaleMode,
  TriadQuality,
} from "./types";

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11] as const;
const NATURAL_MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10] as const;

const MAJOR_THIRD = 4;
const MINOR_THIRD = 3;
const PERFECT_FIFTH = 7;
const DIMINISHED_FIFTH = 6;
const AUGMENTED_FIFTH = 8;

const FUNCTION_VI: Record<HarmonicFunction, string> = {
  T: "Chủ âm (Tonic)",
  S: "Dưới chủ âm (Subdominant)",
  D: "Chủ âm phụ (Dominant)",
  other: "Khác / chromatic",
};

/**
 * Engine số La Mã hòa âm — Phase H6.
 * Tính bậc, chất lượng hợp âm và chức năng từ thang (mod 12), không bảng tra cố định theo C.
 */
export class RomanNumeralEngine {
  private readonly cof = new CircleOfFifthsEngine();
  private readonly ks = new KeySignatureEngine();

  scalePitchClasses(key: string, mode?: RomanScaleMode): number[] {
    const parsed = this.cof.parseKey(key);
    const scaleMode = mode ?? this.defaultMode(parsed.mode);
    const steps =
      scaleMode === "major"
        ? MAJOR_STEPS
        : scaleMode === "harmonic_minor"
          ? this.harmonicMinorSteps()
          : NATURAL_MINOR_STEPS;

    return steps.map((step) => this.mod12(parsed.tonic + step));
  }

  diatonicTable(key: string, mode?: RomanScaleMode): DiatonicRomanEntry[] {
    const scale = this.scalePitchClasses(key, mode);
    const parsed = this.cof.parseKey(key);
    const scaleMode = mode ?? this.defaultMode(parsed.mode);

    return scale.map((rootPc, index) => {
      const degree = index + 1;
      const quality = this.triadQualityAtDegree(scale, index);
      const roman = this.formatRoman(degree, quality, scaleMode, 0);
      return {
        degree,
        roman,
        rootPitchClass: rootPc,
        chordSymbol: this.chordSymbolFromRoot(rootPc, quality, null, key, 0),
        quality,
        function: this.functionForDegree(index, scaleMode),
        functionVi: FUNCTION_VI[this.functionForDegree(index, scaleMode)],
      };
    });
  }

  diatonicRomans(key: string, mode?: RomanScaleMode): string[] {
    return this.diatonicTable(key, mode).map((e) => e.roman);
  }

  analyzePitchClass(
    pitchClass: number,
    key: string,
    mode?: RomanScaleMode
  ): RomanAnalysis {
    return this.analyzeRoot(this.mod12(pitchClass), key, mode);
  }

  analyzeChordSymbol(
    symbol: string,
    key: string,
    mode?: RomanScaleMode
  ): RomanAnalysis {
    const { rootPc, quality, extension } = this.parseChordSymbol(symbol);
    return this.analyzeRoot(rootPc, key, mode, quality, extension);
  }

  analyzeRoot(
    rootPc: number,
    key: string,
    mode?: RomanScaleMode,
    qualityHint?: TriadQuality,
    extension?: string | null
  ): RomanAnalysis {
    const scale = this.scalePitchClasses(key, mode);
    const parsed = this.cof.parseKey(key);
    const scaleMode = mode ?? this.defaultMode(parsed.mode);

    const match = this.matchScaleDegree(rootPc, scale);
    const triadQuality =
      qualityHint ??
      (match.index >= 0
        ? this.triadQualityAtDegree(scale, match.index)
        : "major");

    const roman = this.formatRoman(
      match.degree,
      triadQuality,
      scaleMode,
      match.alteration
    );

    const fn =
      match.index >= 0 && match.alteration === 0
        ? this.functionForDegree(match.index, scaleMode)
        : "other";

    const chordSymbol = this.chordSymbolFromRoot(
      rootPc,
      triadQuality,
      extension ?? null,
      key,
      match.alteration
    );

    return {
      roman,
      degree: match.degree,
      alteration: match.alteration,
      quality: triadQuality,
      rootPitchClass: rootPc,
      chordSymbol,
      function: fn,
      functionVi: FUNCTION_VI[fn],
      isDiatonic: match.alteration === 0 && match.index >= 0,
      labelVi: this.buildLabelVi(roman, fn, chordSymbol),
    };
  }

  romanForMelodyPitch(pitch: string, key: string): string {
    const pc = this.parsePitchToClass(pitch);
    const scale = this.scalePitchClasses(key, "major");
    const nearest = this.nearestScalePitchClass(pc, scale);
    return this.analyzePitchClass(nearest, key, "major").roman;
  }

  parseRoman(roman: string): ParsedRoman {
    const raw = roman.trim();
    if (!raw) throw new Error("Roman numeral trống");

    let alteration = 0;
    let rest = raw;
    if (rest.startsWith("bb")) {
      alteration = -2;
      rest = rest.slice(2);
    } else if (rest.startsWith("##")) {
      alteration = 2;
      rest = rest.slice(2);
    } else if (rest.startsWith("b")) {
      alteration = -1;
      rest = rest.slice(1);
    } else if (rest.startsWith("#")) {
      alteration = 1;
      rest = rest.slice(1);
    }

    const extMatch = rest.match(/(maj7|m7|dim7|°7|hdim7|7|Δ|\+|sus4|sus2)$/i);
    const extension = extMatch ? extMatch[1] : null;
    let core = extMatch ? rest.slice(0, -extMatch[1].length) : rest;

    let hasDim = false;
    if (core.endsWith("°")) {
      hasDim = true;
      core = core.slice(0, -1);
    }

    const numeralMatch = core.match(/^([IViv]+)(\+)?$/);
    if (!numeralMatch) {
      throw new Error(`Không parse được roman: ${roman}`);
    }

    const numeralPart = numeralMatch[1];
    const hasAug = Boolean(numeralMatch[2]);
    const degree = this.romanNumeralToInt(numeralPart.toUpperCase());

    if (degree < 1 || degree > 7) {
      throw new Error(`Bậc không hợp lệ: ${degree}`);
    }

    const isLower = numeralPart === numeralPart.toLowerCase();
    let quality: TriadQuality = isLower ? "minor" : "major";
    if (hasDim) quality = "diminished";
    if (hasAug) quality = "augmented";

    return {
      raw,
      degree,
      alteration,
      quality,
      extension,
      case: isLower ? "lower" : "upper",
    };
  }

  rootPitchClass(roman: string, key: string, mode?: RomanScaleMode): number {
    const parsed = this.parseRoman(roman);
    const scale = this.scalePitchClasses(key, mode);
    const base = scale[parsed.degree - 1];
    if (base === undefined) {
      throw new Error(`Bậc ${parsed.degree} ngoài thang`);
    }
    return this.mod12(base + parsed.alteration);
  }

  chordSymbol(roman: string, key: string, mode?: RomanScaleMode): string {
    const parsed = this.parseRoman(roman);
    const root = this.rootPitchClass(roman, key, mode);
    return this.chordSymbolFromRoot(
      root,
      parsed.quality,
      parsed.extension,
      key,
      parsed.alteration
    );
  }

  parseProgression(progression: string): string[] {
    return progression
      .split(/[\s,|–\-→]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  analyzeProgression(
    romans: string[],
    key: string,
    mode?: RomanScaleMode
  ): RomanAnalysis[] {
    return romans.map((r) => {
      const root = this.rootPitchClass(r, key, mode);
      const parsed = this.parseRoman(r);
      return this.analyzeRoot(root, key, mode, parsed.quality, parsed.extension);
    });
  }

  harmonicFunction(
    roman: string,
    key: string,
    mode?: RomanScaleMode
  ): HarmonicFunction {
    const parsed = this.parseRoman(roman);
    const scaleMode = mode ?? this.defaultMode(this.cof.parseKey(key).mode);
    if (parsed.alteration !== 0) return "other";
    return this.functionForDegree(parsed.degree - 1, scaleMode);
  }

  functionLabelVi(roman: string, key: string, mode?: RomanScaleMode): string {
    return FUNCTION_VI[this.harmonicFunction(roman, key, mode)];
  }

  isDiatonic(roman: string, key: string, mode?: RomanScaleMode): boolean {
    const parsed = this.parseRoman(roman);
    if (parsed.alteration !== 0) return false;
    const scale = this.scalePitchClasses(key, mode);
    const root = this.rootPitchClass(roman, key, mode);
    return scale.includes(root);
  }

  triadQualityAtDegree(scale: number[], degreeIndex: number): TriadQuality {
    const root = scale[degreeIndex];
    const third = scale[(degreeIndex + 2) % scale.length];
    const fifth = scale[(degreeIndex + 4) % scale.length];
    const m3 = this.mod12(third - root);
    const p5 = this.mod12(fifth - root);

    if (m3 === MINOR_THIRD && p5 === PERFECT_FIFTH) return "minor";
    if (m3 === MAJOR_THIRD && p5 === PERFECT_FIFTH) return "major";
    if (m3 === MINOR_THIRD && p5 === DIMINISHED_FIFTH) return "diminished";
    if (m3 === MAJOR_THIRD && p5 === AUGMENTED_FIFTH) return "augmented";
    return "major";
  }

  romanNumeralToInt(numeral: string): number {
    let total = 0;
    let prev = 0;
    const upper = numeral.toUpperCase();
    for (const ch of upper) {
      const val = ch === "I" ? 1 : ch === "V" ? 5 : ch === "X" ? 10 : 0;
      if (val === 0) throw new Error(`Ký tự roman không hợp lệ: ${ch}`);
      if (val > prev) {
        total += val - 2 * prev;
      } else {
        total += val;
      }
      prev = val;
    }
    return total;
  }

  intToRomanNumeral(n: number): string {
    let remaining = n;
    let result = "";
    const symbols: [number, string][] = [
      [7, "VII"],
      [6, "VI"],
      [5, "V"],
      [4, "IV"],
      [3, "III"],
      [2, "II"],
      [1, "I"],
    ];
    for (const [value, symbol] of symbols) {
      while (remaining >= value) {
        result += symbol;
        remaining -= value;
      }
    }
    return result;
  }

  private harmonicMinorSteps(): readonly number[] {
    const steps: number[] = [...NATURAL_MINOR_STEPS];
    steps[6] = 11;
    return steps;
  }

  private defaultMode(keyMode: KeyMode): RomanScaleMode {
    return keyMode === "minor" ? "natural_minor" : "major";
  }

  private matchScaleDegree(
    rootPc: number,
    scale: number[]
  ): { index: number; degree: number; alteration: number } {
    const direct = scale.indexOf(rootPc);
    if (direct >= 0) {
      return { index: direct, degree: direct + 1, alteration: 0 };
    }

    const candidates: { index: number; degree: number; alteration: number }[] =
      [];

    for (let i = 0; i < scale.length; i++) {
      const alt = this.signedSemitoneDistance(scale[i], rootPc);
      if (alt >= -2 && alt <= 2 && alt !== 0) {
        candidates.push({ index: i, degree: i + 1, alteration: alt });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        const absA = Math.abs(a.alteration);
        const absB = Math.abs(b.alteration);
        if (absA !== absB) return absA - absB;
        return a.alteration - b.alteration;
      });
      return candidates[0];
    }

    const nearest = this.nearestScaleIndex(rootPc, scale);
    const alteration = this.signedSemitoneDistance(scale[nearest], rootPc);
    return { index: nearest, degree: nearest + 1, alteration };
  }

  private formatRoman(
    degree: number,
    quality: TriadQuality,
    mode: RomanScaleMode,
    alteration: number
  ): string {
    let numerals = this.intToRomanNumeral(degree);

    if (quality === "minor") numerals = numerals.toLowerCase();
    else if (quality === "diminished") numerals = numerals.toLowerCase() + "°";
    else if (quality === "augmented") numerals += "+";

    if (mode === "natural_minor" || mode === "harmonic_minor") {
      if (quality === "major") numerals = numerals.toUpperCase();
      if (quality === "minor") numerals = numerals.toLowerCase();
      if (quality === "diminished") {
        numerals = this.intToRomanNumeral(degree).toLowerCase() + "°";
      }
    }

    const prefix =
      alteration === -2
        ? "bb"
        : alteration === -1
          ? "b"
          : alteration === 1
            ? "#"
            : alteration === 2
              ? "##"
              : "";

    return `${prefix}${numerals}`;
  }

  private functionForDegree(
    index: number,
    mode: RomanScaleMode
  ): HarmonicFunction {
    if (mode === "major") {
      if (index === 0 || index === 2 || index === 5) return "T";
      if (index === 1 || index === 3) return "S";
      if (index === 4 || index === 6) return "D";
    } else {
      if (index === 0 || index === 2 || index === 5) return "T";
      if (index === 1 || index === 3) return "S";
      if (index === 4 || index === 6) return "D";
    }
    return "other";
  }

  private chordSymbolFromRoot(
    rootPc: number,
    quality: TriadQuality,
    extension: string | null,
    key: string,
    alteration = 0
  ): string {
    const sig = this.ks.getSignature(key);
    const preferFlats = sig.kind === "flat" || alteration < 0;
    const rootName = this.cof.pitchClassToName(rootPc, preferFlats);

    let symbol = rootName;
    if (quality === "minor") symbol += "m";
    if (quality === "diminished") symbol += "dim";
    if (quality === "augmented") symbol += "aug";

    if (extension) {
      const ext = extension.toLowerCase();
      if (ext === "7") symbol += "7";
      else if (ext === "maj7" || ext === "δ") symbol += "maj7";
      else if (ext === "m7") symbol += "m7";
      else if (ext === "dim7" || ext === "°7") symbol += "dim7";
      else if (ext === "hdim7") symbol += "m7b5";
    }

    return symbol;
  }

  private parseChordSymbol(symbol: string): {
    rootPc: number;
    quality: TriadQuality;
    extension: string | null;
  } {
    const trimmed = symbol.trim();
    const rootMatch = trimmed.match(/^([A-G](?:#|b)?)/);
    if (!rootMatch) throw new Error(`Hợp âm không hợp lệ: ${symbol}`);

    const rootName = rootMatch[1];
    const rootPc = this.cof.pitchClassFromNoteName(rootName);
    const rest = trimmed.slice(rootName.length).toLowerCase();

    let quality: TriadQuality = "major";
    let extension: string | null = null;

    if (rest.startsWith("dim7")) {
      quality = "diminished";
      extension = "dim7";
    } else if (rest.startsWith("dim") || rest.startsWith("°")) {
      quality = "diminished";
    } else if (rest.startsWith("aug") || rest.startsWith("+")) {
      quality = "augmented";
    } else if (rest.startsWith("m7b5")) {
      quality = "diminished";
      extension = "hdim7";
    } else if (rest.startsWith("maj7")) {
      extension = "maj7";
    } else if (rest.startsWith("m7")) {
      quality = "minor";
      extension = "m7";
    } else if (rest.startsWith("m")) {
      quality = "minor";
    } else if (rest.startsWith("7")) {
      extension = "7";
    }

    return { rootPc, quality, extension };
  }

  private nearestScalePitchClass(pc: number, scale: number[]): number {
    const idx = this.nearestScaleIndex(pc, scale);
    return scale[idx];
  }

  private nearestScaleIndex(pc: number, scale: number[]): number {
    let best = 0;
    let bestDist = 12;
    for (let i = 0; i < scale.length; i++) {
      const dist = this.semitoneDistance(pc, scale[i]);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  }

  private semitoneDistance(a: number, b: number): number {
    return Math.min(Math.abs(a - b), 12 - Math.abs(a - b));
  }

  private signedSemitoneDistance(from: number, to: number): number {
    let diff = this.mod12(to - from);
    if (diff > 6) diff -= 12;
    return diff;
  }

  private parsePitchToClass(pitch: string): number {
    const match = pitch.match(/^([A-G])(#|b)?/);
    if (!match) return 0;
    return this.cof.pitchClassFromNoteName(match[1] + (match[2] ?? ""));
  }

  private buildLabelVi(
    roman: string,
    fn: HarmonicFunction,
    chordSymbol: string
  ): string {
    return `${roman} (${chordSymbol}) — ${FUNCTION_VI[fn]}`;
  }

  private mod12(n: number): number {
    return ((n % 12) + 12) % 12;
  }
}
