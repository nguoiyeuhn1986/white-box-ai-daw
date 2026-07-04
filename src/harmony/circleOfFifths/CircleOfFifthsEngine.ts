import type {
  BorrowedChordSource,
  BorrowedRelationship,
  KeyMode,
  ModulationPathOptions,
  ParsedKey,
} from "./types";

/** Bước cung quãng 5 hoàn hảo trên chromatic (mod 12) */
const FIFTH_STEP = 7;

/** Bước cung quãng 4 hoàn hảo = -7 mod 12 */
const FOURTH_STEP = 5;

/** Quãng 3 trưởng (relative major từ minor) */
const MAJOR_THIRD = 3;

/** Quãng 6 trưởng / quãng 3 dưới (relative minor từ major) */
const MINOR_SIXTH = 9;

const LETTER_ORDER = "CDEFGAB";

/**
 * Engine vòng cung quãng 5 — Phase H4.
 * Mọi quan hệ tính bằng số học mod 12, không dùng bảng tra vòng.
 */
export class CircleOfFifthsEngine {
  // ─── Phân tích / định dạng key ───────────────────────────────────────────

  parseKey(key: string): ParsedKey {
    const trimmed = key.trim();
    if (!trimmed) throw new Error(`Key không hợp lệ: "${key}"`);

    const isMinor =
      trimmed.length > 1 &&
      (trimmed.endsWith("m") || trimmed.endsWith("min"));
    const name = isMinor
      ? trimmed.replace(/m(?:in)?$/i, "")
      : trimmed;

    return {
      tonic: this.pitchClassFromNoteName(name),
      mode: isMinor ? "minor" : "major",
    };
  }

  formatKey(parsed: ParsedKey): string {
    const ci = this.circleIndex(parsed);
    const preferFlats = ci >= 7;
    const name = this.pitchClassToName(parsed.tonic, preferFlats);
    return parsed.mode === "minor" ? `${name}m` : name;
  }

  /** 12 key trưởng (mọi pitch class) */
  allMajorKeys(): string[] {
    return Array.from({ length: 12 }, (_, tonic) =>
      this.formatKey({ tonic, mode: "major" })
    );
  }

  /** 12 key thứ (mọi pitch class) */
  allMinorKeys(): string[] {
    return Array.from({ length: 12 }, (_, tonic) =>
      this.formatKey({ tonic, mode: "minor" })
    );
  }

  // ─── Quan hệ hòa âm ───────────────────────────────────────────────────────

  /** Dominant — lên cung quãng 5, giữ mode */
  dominant(key: string): string {
    const parsed = this.parseKey(key);
    return this.formatKey({
      tonic: this.addSemitones(parsed.tonic, FIFTH_STEP),
      mode: parsed.mode,
    });
  }

  /** Subdominant — lên cung quãng 4 (hoặc xuống cung quãng 5), giữ mode */
  subdominant(key: string): string {
    const parsed = this.parseKey(key);
    return this.formatKey({
      tonic: this.addSemitones(parsed.tonic, FOURTH_STEP),
      mode: parsed.mode,
    });
  }

  /**
   * Key tương đối trưởng.
   * Input thứ → trưởng. Input trưởng → trả về chính nó.
   */
  relativeMajor(key: string): string {
    const parsed = this.parseKey(key);
    if (parsed.mode === "major") {
      return this.formatKey(parsed);
    }
    return this.formatKey({
      tonic: this.addSemitones(parsed.tonic, MAJOR_THIRD),
      mode: "major",
    });
  }

  /**
   * Key tương đối thứ.
   * Input trưởng → thứ. Input thứ → trả về chính nó.
   */
  relativeMinor(key: string): string {
    const parsed = this.parseKey(key);
    if (parsed.mode === "minor") {
      return this.formatKey(parsed);
    }
    return this.formatKey({
      tonic: this.addSemitones(parsed.tonic, MINOR_SIXTH),
      mode: "minor",
    });
  }

  /**
   * Khoảng cách ngắn nhất trên vòng cung quãng 5 (0–6 bước).
   * Dùng vị trí relative major cho key thứ.
   */
  distance(keyA: string, keyB: string): number {
    const ciA = this.circleIndex(this.parseKey(keyA));
    const ciB = this.circleIndex(this.parseKey(keyB));
    const diff = Math.abs(ciA - ciB);
    return Math.min(diff, 12 - diff);
  }

  /** Đường đi modulation ngắn nhất dọc vòng cung quãng 5 */
  modulationPath(
    fromKey: string,
    toKey: string,
    options: ModulationPathOptions = {}
  ): string[] {
    const preserveMode = options.preserveMode ?? true;
    const from = this.parseKey(fromKey);
    const to = this.parseKey(toKey);
    const fromCi = this.circleIndex(from);
    const toCi = this.circleIndex(to);

    if (fromCi === toCi) {
      if (
        from.mode === to.mode &&
        from.tonic === to.tonic
      ) {
        return [this.formatKey(from)];
      }
      return [this.formatKey(from), this.formatKey(to)];
    }

    const clockwise = (toCi - fromCi + 12) % 12;
    const counterClockwise = (fromCi - toCi + 12) % 12;
    const useClockwise = clockwise <= counterClockwise;
    const steps = useClockwise ? clockwise : counterClockwise;
    const direction = useClockwise ? 1 : -1;

    const path: string[] = [this.formatKey(from)];
    let ci = fromCi;
    const mode: KeyMode = preserveMode ? from.mode : to.mode;

    for (let i = 0; i < steps; i++) {
      ci = this.mod12(ci + direction);
      path.push(this.formatKey(this.keyAtCircleIndex(ci, mode)));
    }

    path[path.length - 1] = this.formatKey(to);
    return path;
  }

  /** Key gần nhất trong danh sách ứng viên (khoảng cách vòng nhỏ nhất) */
  closestKey(key: string, candidates: string[]): string {
    if (candidates.length === 0) {
      throw new Error("closestKey: danh sách ứng viên trống");
    }

    let best = candidates[0];
    let bestDist = this.distance(key, best);

    for (let i = 1; i < candidates.length; i++) {
      const candidate = candidates[i];
      const dist = this.distance(key, candidate);
      if (dist < bestDist) {
        bestDist = dist;
        best = candidate;
      }
    }

    return best;
  }

  /**
   * Các key nguồn thường dùng để mượn hợp âm (modal mixture).
   * Tính từ parallel, relative, và vùng dominant/subdominant trên vòng.
   */
  borrowedChordSource(key: string): BorrowedChordSource[] {
    const parsed = this.parseKey(key);
    const sources: BorrowedChordSource[] = [];

    const add = (
      sourceKey: string,
      relationship: BorrowedRelationship
    ) => {
      sources.push({
        sourceKey,
        relationship,
        circleDistance: this.distance(key, sourceKey),
      });
    };

    const parallel = this.formatKey({
      tonic: parsed.tonic,
      mode: parsed.mode === "major" ? "minor" : "major",
    });
    add(parallel, "parallel");

    if (parsed.mode === "major") {
      add(this.relativeMinor(key), "relative");
    } else {
      add(this.relativeMajor(key), "relative");
    }

    const domKey = this.dominant(key);
    const domParsed = this.parseKey(domKey);
    add(
      this.formatKey({
        tonic: domParsed.tonic,
        mode: domParsed.mode === "major" ? "minor" : "major",
      }),
      "dominant_parallel"
    );
    add(
      parsed.mode === "major"
        ? this.relativeMinor(domKey)
        : this.relativeMajor(domKey),
      "dominant_relative"
    );

    const subKey = this.subdominant(key);
    const subParsed = this.parseKey(subKey);
    add(
      this.formatKey({
        tonic: subParsed.tonic,
        mode: subParsed.mode === "major" ? "minor" : "major",
      }),
      "subdominant_parallel"
    );
    add(
      parsed.mode === "major"
        ? this.relativeMinor(subKey)
        : this.relativeMajor(subKey),
      "subdominant_relative"
    );

    return sources;
  }

  // ─── Toán học nội bộ (không bảng tra quan hệ) ────────────────────────────

  /** Pitch class từ tên nốt — chỉ dùng công thức chữ cái + accidental */
  pitchClassFromNoteName(name: string): number {
    if (!name.length) throw new Error(`Tên nốt trống`);

    const letter = name[0].toUpperCase();
    const letterIdx = LETTER_ORDER.indexOf(letter);
    if (letterIdx < 0) throw new Error(`Chữ cái không hợp lệ: ${letter}`);

    let accidental = 0;
    const rest = name.slice(1);
    for (const ch of rest) {
      if (ch === "#" || ch === "♯") accidental += 1;
      else if (ch === "b" || ch === "♭") accidental -= 1;
      else if (ch !== " ") throw new Error(`Accidental không hợp lệ trong: ${name}`);
    }

    return this.mod12(this.diatonicPcFromLetterIndex(letterIdx) + accidental);
  }

  /**
   * Pitch class của chữ cái trong octave chuẩn (C=0 … B=11).
   * Bước nhịch: +2 nửa cung, trừ E→F và B→C chỉ +1.
   */
  diatonicPcFromLetterIndex(letterIndex: number): number {
    let pc = 0;
    for (let i = 0; i < letterIndex; i++) {
      pc += i === 2 || i === 6 ? 1 : 2;
    }
    return this.mod12(pc);
  }

  /**
   * Vị trí trên vòng cung quãng 5 (0–11).
   * Dùng logarit rời rạc: nhân với 7 (nghịch đảo mod 12 của chính nó).
   */
  circleIndex(parsed: ParsedKey): number {
    const majorTonic =
      parsed.mode === "major"
        ? parsed.tonic
        : this.addSemitones(parsed.tonic, MAJOR_THIRD);
    return this.mod12(majorTonic * FIFTH_STEP);
  }

  /** Key tại vị trí vòng `circleIdx` với mode cho trước */
  keyAtCircleIndex(circleIdx: number, mode: KeyMode): ParsedKey {
    const majorTonic = this.mod12(circleIdx * FIFTH_STEP);
    if (mode === "major") {
      return { tonic: majorTonic, mode: "major" };
    }
    return {
      tonic: this.addSemitones(majorTonic, MINOR_SIXTH),
      mode: "minor",
    };
  }

  addSemitones(pc: number, semitones: number): number {
    return this.mod12(pc + semitones);
  }

  mod12(n: number): number {
    return ((n % 12) + 12) % 12;
  }

  /**
   * Đặt tên pitch class — chọn thăng/giáng theo vị trí vòng (fifth index),
   * không dùng bảng tra quan hệ key.
   */
  pitchClassToName(pc: number, preferFlats: boolean): string {
    const normalized = this.mod12(pc);
    const letterCount = LETTER_ORDER.length;

    for (let li = 0; li < letterCount; li++) {
      const natural = this.diatonicPcFromLetterIndex(li);
      if (natural === normalized) {
        return LETTER_ORDER[li];
      }

      const flatPc = this.mod12(natural - 1);
      if (preferFlats && flatPc === normalized) {
        return `${LETTER_ORDER[li]}b`;
      }

      const sharpPc = this.mod12(natural + 1);
      if (!preferFlats && sharpPc === normalized) {
        return `${LETTER_ORDER[li]}#`;
      }
    }

    throw new Error(`Không thể đặt tên pitch class: ${pc}`);
  }
}
