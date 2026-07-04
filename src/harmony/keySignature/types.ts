import type { KeyMode } from "../circleOfFifths/types";

/** Loại hóa biểu: thăng / giáng / không dấu */
export type SignatureKind = "sharp" | "flat" | "none";

/** Một accidental trong hóa biểu (theo thứ tự chuẩn) */
export interface SignatureAccidental {
  pitchClass: number;
  symbol: string;
  nameVi: string;
  order: number;
}

/** Hóa biểu đầy đủ cho một giá trị nốt */
export interface KeySignatureInfo {
  key: string;
  mode: KeyMode;
  tonic: number;
  /** +N = N thăng, -N = N giáng, 0 = không */
  signatureCount: number;
  kind: SignatureKind;
  circleIndex: number;
  accidentals: SignatureAccidental[];
  labelVi: string;
  labelEn: string;
  vexFlowKey: string;
}

export interface SignatureComparison {
  sameSignature: boolean;
  countA: number;
  countB: number;
  sharedAccidentals: string[];
}

export interface DiatonicStatus {
  pitchClass: number;
  isDiatonic: boolean;
  /** -1 giáng, 0 tự nhiên trong hóa biểu, +1 thăng so với nốt trắng gốc */
  alteration: -1 | 0 | 1;
  spelling: string;
}
