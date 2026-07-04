import type { TrackFamily } from "@/types/music";

export interface TrackChannelState {
  solo: boolean;
  muted: boolean;
  record: boolean;
  locked: boolean;
  frozen: boolean;
  hidden: boolean;
  visible: boolean;
  volume: number;
  /** -100 (L) … 100 (R) */
  pan: number;
  color: string;
  /** CC11 expression */
  expression: number;
  /** CC1 modulation */
  modulation: number;
  /** Divisi parts 1–8 */
  divisi: number;
  reverb: number;
  eq: number;
  compressor: number;
  send: number;
  bus: string;
}

export type TrackChannels = Record<string, TrackChannelState>;

export const TRACK_BUS_OPTIONS = [
  "Master",
  "Strings Bus",
  "Woodwinds Bus",
  "Brass Bus",
  "Percussion Bus",
  "Reverb Send",
  "FX Bus",
] as const;

export type TrackBusOption = (typeof TRACK_BUS_OPTIONS)[number];

export const FAMILY_BUS: Record<TrackFamily, TrackBusOption> = {
  strings: "Strings Bus",
  woodwinds: "Woodwinds Bus",
  brass: "Brass Bus",
  percussion: "Percussion Bus",
};
