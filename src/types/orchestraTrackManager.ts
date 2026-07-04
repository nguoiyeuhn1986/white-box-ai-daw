import type { TrackFamily } from "@/types/music";
import type { SoundFontName } from "@/services/sampleManifest";

export const ORCHESTRA_SECTIONS = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
  "choir",
  "keyboard",
  "soloists",
  "electronic",
] as const;

export type OrchestraSection = (typeof ORCHESTRA_SECTIONS)[number];

export const ORCHESTRA_SECTION_LABELS: Record<OrchestraSection, string> = {
  strings: "Strings",
  woodwinds: "Woodwinds",
  brass: "Brass",
  percussion: "Percussion",
  choir: "Choir",
  keyboard: "Keyboard",
  soloists: "Soloists",
  electronic: "Electronic",
};

export const ORCHESTRA_SECTION_COLORS: Record<OrchestraSection, string> = {
  strings: "#7ddf7d",
  woodwinds: "#7eb8ff",
  brass: "#ffb86b",
  percussion: "#ff8a7a",
  choir: "#c4b5fd",
  keyboard: "#f0c674",
  soloists: "#ff9ecd",
  electronic: "#56d4c8",
};

export const TRACK_MANAGER_FILTERS = [
  "all",
  "active",
  "pinned",
  "muted",
  "record",
  "hidden",
] as const;

export type TrackManagerFilter = (typeof TRACK_MANAGER_FILTERS)[number];

export const TRACK_MANAGER_FILTER_LABELS: Record<TrackManagerFilter, string> = {
  all: "All",
  active: "Active",
  pinned: "Pinned",
  muted: "Muted",
  record: "Record",
  hidden: "Hidden",
};

export interface OrchestraTrackDef {
  id: string;
  label: string;
  section: OrchestraSection;
  /** Physical note bucket in the score model */
  storageFamily: TrackFamily;
  icon: string;
  sample?: SoundFontName;
  detune?: number;
  isFolder?: boolean;
  parentId?: string;
}

export interface OrchestraSectionState {
  collapsed: boolean;
  muted: boolean;
  solo: boolean;
  hidden: boolean;
  frozen: boolean;
  volume: number;
  pan: number;
  color: string;
}

export type TrackManagerRowKind = "pinned-header" | "section" | "folder" | "track";

export interface TrackManagerRow {
  kind: TrackManagerRowKind;
  id: string;
  depth: number;
  section?: OrchestraSection;
  track?: OrchestraTrackDef;
}

export const TRACK_ROW_HEIGHT = 28;
export const DETAILED_TRACK_ROW_HEIGHT = 52;
export const FOLDER_ROW_HEIGHT = 30;
export const SECTION_ROW_HEIGHT = 36;
export const PINNED_HEADER_HEIGHT = 24;

export function defaultSectionState(section: OrchestraSection): OrchestraSectionState {
  return {
    collapsed: section === "percussion" || section === "electronic",
    muted: false,
    solo: false,
    hidden: false,
    frozen: false,
    volume: 80,
    pan: 0,
    color: ORCHESTRA_SECTION_COLORS[section],
  };
}

export function defaultSectionStates(): Record<OrchestraSection, OrchestraSectionState> {
  return Object.fromEntries(
    ORCHESTRA_SECTIONS.map((s) => [s, defaultSectionState(s)])
  ) as Record<OrchestraSection, OrchestraSectionState>;
}
