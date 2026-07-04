import { getScaleNotes } from "@/lib/pitchUtils";
import { CircleOfFifthsEngine } from "../circleOfFifths/CircleOfFifthsEngine";
import type { KeyMode, ParsedKey } from "../circleOfFifths/types";
import type {
  DiatonicStatus,
  KeySignatureInfo,
  SignatureAccidental,
  SignatureComparison,
  SignatureKind,
} from "./types";

const FIFTH_STEP = 7;
const MAJOR_THIRD = 3;

/** Pitch class của thăng thứ n (1-based): F#, C#, G#… */
const SHARP_ROOT_PC = 6;

/** Pitch class của giáng thứ n (1-based): Bb, Eb, Ab… */
const FLAT_ROOT_PC = 10;

const ACCIDENTAL_VI: Record<string, string> = {
  "#": "thăng",
  b: "giáng",
};

const MODE_VI: Record<KeyMode, string> = {
  major: "trưởng",
  minor: "thứ",
};

const TONIC_VI: Record<string, string> = {
  C: "Đô",
  "C#": "Đô thăng",
  Db: "Rê giáng",
  D: "Rê",
  "D#": "Rê thăng",
  Eb: "Mi giáng",
  E: "Mi",
  F: "Fa",
  "F#": "Fa thăng",
  Gb: "Sol giáng",
  G: "Sol",
  "G#": "Sol thăng",
  Ab: "La giáng",
  A: "La",
  "A#": "La thăng",
  Bb: "Si giáng",
  B: "Si",
  Cb: "Đô giáng",
  "E#": "Fa",
  "B#": "Đô",
  Fb: "Mi",
};

/**
 * Engine hóa biểu giá trị nốt — Phase H5.
 * Tính thăng/giáng từ vị trí vòng cung quãng 5 (mod 12), không bảng tra hóa biểu.
 */
export class KeySignatureEngine {
  private readonly cof = new CircleOfFifthsEngine();

  // ─── Hóa biểu chính ───────────────────────────────────────────────────────

  getSignature(key: string): KeySignatureInfo {
    const parsed = this.cof.parseKey(key);
    const majorTonic = this.majorTonicFor(parsed);
    const circleIndex = this.mod12(majorTonic * FIFTH_STEP);
    let { signatureCount, kind } = this.countFromCircleIndex(circleIndex);

    // F# / Gb (và tương đương thứ) — chọn thăng hoặc giáng theo cách viết key
    if (circleIndex === 6) {
      const rootName = key.replace(/m(?:in)?$/i, "");
      if (rootName.includes("b")) {
        signatureCount = -6;
        kind = "flat";
      } else {
        signatureCount = 6;
        kind = "sharp";
      }
    }

    const accidentals = this.accidentalsFromCount(signatureCount, kind);
    const formatted = this.cof.formatKey(parsed);

    return {
      key: formatted,
      mode: parsed.mode,
      tonic: parsed.tonic,
      signatureCount,
      kind,
      circleIndex,
      accidentals,
      labelVi: this.buildLabelVi(formatted, parsed.mode, signatureCount, kind),
      labelEn: this.buildLabelEn(formatted, parsed.mode, signatureCount, kind),
      vexFlowKey: formatted,
    };
  }

  /** +N thăng, -N giáng, 0 không dấu */
  signatureCount(key: string): number {
    return this.getSignature(key).signatureCount;
  }

  /** Danh sách accidental theo thứ tự chuẩn (F#, C#… hoặc Bb, Eb…) */
  accidentals(key: string): string[] {
    return this.getSignature(key).accidentals.map((a) => a.symbol);
  }

  /** Pitch classes bị thăng/giáng trong hóa biểu */
  accidentalPitchClasses(key: string): number[] {
    return this.getSignature(key).accidentals.map((a) => a.pitchClass);
  }

  // ─── Phân tích nốt trong giá trị nốt ─────────────────────────────────────

  isDiatonic(pitchClass: number, key: string): boolean {
    return this.diatonicStatus(pitchClass, key).isDiatonic;
  }

  alteration(pitchClass: number, key: string): -1 | 0 | 1 {
    return this.diatonicStatus(pitchClass, key).alteration;
  }

  diatonicStatus(pitchClass: number, key: string): DiatonicStatus {
    const pc = this.mod12(pitchClass);
    const sig = this.getSignature(key);
    const preferFlats = sig.kind === "flat";
    const scale = getScaleNotes(key);

    if (!scale.includes(pc)) {
      return {
        pitchClass: pc,
        isDiatonic: false,
        alteration: 0,
        spelling: this.cof.pitchClassToName(pc, preferFlats),
      };
    }

    const acc = sig.accidentals.find((a) => a.pitchClass === pc);
    if (acc) {
      return {
        pitchClass: pc,
        isDiatonic: true,
        alteration: sig.kind === "sharp" ? 1 : -1,
        spelling: acc.symbol,
      };
    }

    return {
      pitchClass: pc,
      isDiatonic: true,
      alteration: 0,
      spelling: this.cof.pitchClassToName(pc, preferFlats),
    };
  }

  // ─── So sánh & nhóm key ───────────────────────────────────────────────────

  compare(keyA: string, keyB: string): SignatureComparison {
    const sigA = this.getSignature(keyA);
    const sigB = this.getSignature(keyB);
    const symbolsA = new Set(sigA.accidentals.map((a) => a.symbol));
    const shared = sigB.accidentals
      .map((a) => a.symbol)
      .filter((s) => symbolsA.has(s));

    return {
      sameSignature:
        sigA.signatureCount === sigB.signatureCount &&
        sigA.kind === sigB.kind &&
        shared.length === sigA.accidentals.length,
      countA: sigA.signatureCount,
      countB: sigB.signatureCount,
      sharedAccidentals: shared,
    };
  }

  /** Các key (trưởng + thứ) có cùng hóa biểu */
  keysWithSameSignature(key: string): string[] {
    const target = this.getSignature(key);
    const matches: string[] = [];

    for (const candidate of [
      ...this.cof.allMajorKeys(),
      ...this.cof.allMinorKeys(),
    ]) {
      const sig = this.getSignature(candidate);
      if (
        sig.signatureCount === target.signatureCount &&
        sig.kind === target.kind &&
        sig.accidentals.length === target.accidentals.length &&
        sig.accidentals.every(
          (a, i) => a.pitchClass === target.accidentals[i]?.pitchClass
        )
      ) {
        matches.push(candidate);
      }
    }

    return matches;
  }

  /** Key tương đối cùng hóa biểu (trưởng ↔ thứ) */
  relativeWithSameSignature(key: string): string {
    const parsed = this.cof.parseKey(key);
    if (parsed.mode === "major") {
      return this.cof.relativeMinor(key);
    }
    return this.cof.relativeMajor(key);
  }

  // ─── Nhãn & export ────────────────────────────────────────────────────────

  labelVi(key: string): string {
    const sig = this.getSignature(key);
    return sig.labelVi;
  }

  toVexFlowKey(key: string): string {
    return this.getSignature(key).vexFlowKey;
  }

  /** Tất cả hóa biểu khả dụng (−7…+7) với key trưởng đại diện */
  allSignatures(): KeySignatureInfo[] {
    return this.cof.allMajorKeys().map((k) => this.getSignature(k));
  }

  // ─── Toán học nội bộ ───────────────────────────────────────────────────────

  private majorTonicFor(parsed: ParsedKey): number {
    return parsed.mode === "major"
      ? parsed.tonic
      : this.mod12(parsed.tonic + MAJOR_THIRD);
  }

  private countFromCircleIndex(circleIndex: number): {
    signatureCount: number;
    kind: SignatureKind;
  } {
    if (circleIndex === 0) {
      return { signatureCount: 0, kind: "none" };
    }
    if (circleIndex <= 6) {
      return { signatureCount: circleIndex, kind: "sharp" };
    }
    const flats = 12 - circleIndex;
    return { signatureCount: -flats, kind: "flat" };
  }

  private accidentalsFromCount(
    signatureCount: number,
    kind: SignatureKind
  ): SignatureAccidental[] {
    const abs = Math.abs(signatureCount);
    if (abs === 0 || kind === "none") return [];

    const preferFlats = kind === "flat";
    const accidentals: SignatureAccidental[] = [];

    for (let n = 1; n <= abs; n++) {
      const pc =
        kind === "sharp"
          ? this.mod12(SHARP_ROOT_PC + (n - 1) * FIFTH_STEP)
          : this.mod12(FLAT_ROOT_PC - (n - 1) * FIFTH_STEP);
      const symbol = this.cof.pitchClassToName(pc, preferFlats);
      accidentals.push({
        pitchClass: pc,
        symbol,
        nameVi: this.accidentalLabelVi(symbol),
        order: n,
      });
    }

    return accidentals;
  }

  private accidentalLabelVi(symbol: string): string {
    const base = symbol.replace("#", "").replace("b", "");
    const kind = symbol.includes("#")
      ? ACCIDENTAL_VI["#"]
      : symbol.includes("b")
        ? ACCIDENTAL_VI.b
        : "";
    const note = TONIC_VI[base] ?? base;
    return kind ? `${note} ${kind}` : note;
  }

  private buildLabelVi(
    key: string,
    mode: KeyMode,
    count: number,
    kind: SignatureKind
  ): string {
    const root = key.replace("m", "");
    const tonic = TONIC_VI[root] ?? root;
    const modeLabel = MODE_VI[mode];
    const sigLabel = this.signatureCountLabelVi(count, kind);
    return `${tonic} ${modeLabel} (${sigLabel})`;
  }

  private buildLabelEn(
    key: string,
    mode: KeyMode,
    count: number,
    kind: SignatureKind
  ): string {
    const root = key.replace("m", "");
    const modeLabel = mode === "major" ? "Major" : "Minor";
    const abs = Math.abs(count);
    if (count === 0) return `${root} ${modeLabel} (no accidentals)`;
    if (kind === "sharp") {
      return `${root} ${modeLabel} (${abs} sharp${abs > 1 ? "s" : ""})`;
    }
    return `${root} ${modeLabel} (${abs} flat${abs > 1 ? "s" : ""})`;
  }

  private signatureCountLabelVi(count: number, kind: SignatureKind): string {
    if (count === 0 || kind === "none") return "không dấu";
    const abs = Math.abs(count);
    if (kind === "sharp") return `${abs} thăng`;
    return `${abs} giáng`;
  }

  private mod12(n: number): number {
    return ((n % 12) + 12) % 12;
  }
}
