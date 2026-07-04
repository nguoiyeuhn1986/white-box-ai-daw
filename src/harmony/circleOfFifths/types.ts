/** Mode của giá trị nốt (key) */
export type KeyMode = "major" | "minor";

/** Key đã phân tích — pitch class 0–11 + mode */
export interface ParsedKey {
  tonic: number;
  mode: KeyMode;
}

/** Loại quan hệ nguồn hợp âm mượn (modal mixture) */
export type BorrowedRelationship =
  | "parallel"
  | "relative"
  | "dominant_parallel"
  | "dominant_relative"
  | "subdominant_parallel"
  | "subdominant_relative";

export interface BorrowedChordSource {
  sourceKey: string;
  relationship: BorrowedRelationship;
  /** Khoảng cách cung quãng 5 trên vòng (0–6) tới key đích */
  circleDistance: number;
}

export interface ModulationPathOptions {
  /** Giữ mode (major/minor) của key xuất phát khi đi dọc vòng */
  preserveMode?: boolean;
}
