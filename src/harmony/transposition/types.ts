import type { HarmonizationResult, Note, Tracks } from "@/types/music";
import type { HarmonicTimelineAnalysis } from "@/types/harmonicTimeline";
import type { KeySignatureInfo } from "../keySignature/types";
import type { DiatonicRomanEntry } from "../romanNumeral/types";
import type {
  CadenceResult,
  ChordDefinition,
  ProgressionResult,
  ScaleResult,
} from "../types";

/** Dữ liệu âm nhạc thuần — không chứa layout / VexFlow notation. */
export interface MusicalModel {
  key: string;
  tracks: Tracks;
  measureChords?: Record<number, string>;
  scale?: ScaleResult;
  chords?: ChordDefinition[];
  romans?: string[];
  harmonization?: HarmonizationResult;
  progression?: ProgressionResult;
  cadence?: CadenceResult;
  /** Giọng SATB + gợi ý voice-leading (chỉ pitch & roman, không notation). */
  voiceLeading?: {
    voices: HarmonizationResult;
    hints: string[];
  };
  harmonicTimeline?: HarmonicTimelineAnalysis;
  clipboard?: Note[];
}

export interface TranspositionMeta {
  oldKey: string;
  newKey: string;
  semitoneShift: number;
  signature: KeySignatureInfo;
  scale: ScaleResult;
  diatonicTable: DiatonicRomanEntry[];
  /** Hợp âm cadence đã resolve sang ký hiệu tuyệt đối trong key mới. */
  cadenceSymbols: string[];
  /** Progression romans → symbols trong key mới (nếu có progression). */
  progressionSymbols: string[];
}

export interface TranspositionResult {
  model: MusicalModel;
  meta: TranspositionMeta;
}
