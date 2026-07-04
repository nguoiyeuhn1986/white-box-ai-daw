import type { AiComposerGoal } from "@/types/aiComposer";
import type { Note, Tracks } from "@/types/music";

export type ThemeVersionKind = "original" | "ai" | "edited" | "approved";

export interface ThemeLibraryEntry {
  id: string;
  name: string;
  /** Shared id for all versions of the same theme line */
  themeGroupId?: string;
  /** 1-based version within the theme line */
  version?: number;
  /** Display name for the theme line, e.g. "Theme A" */
  themeLineName?: string;
  /** Semantic version role for Version Manager labels */
  versionKind?: ThemeVersionKind;
  /** Marks the canonical approved take */
  approved?: boolean;
  /** Optional link to project explorer theme node */
  projectNodeId?: string;
  tracks: Tracks;
  style: string;
  sourceMotif: Note[];
  sourcePhrase: Note[];
  /** Total length in beats across all families */
  durationBeats: number;
  /** Compact pitch contour for list display */
  preview: string;
  noteCount: number;
  measureCount: number;
  favorite: boolean;
  createdAt: number;
  aiGoal: AiComposerGoal | "MAGIC_RUN" | "AI_PIPELINE";
  leitmotif: string | null;
}

export type ThemeStyleFilter = "all" | string;

export interface ThemeLibraryFilters {
  search: string;
  style: ThemeStyleFilter;
  favoritesOnly: boolean;
  leitmotif: string | "all";
}

export const DEFAULT_THEME_FILTERS: ThemeLibraryFilters = {
  search: "",
  style: "all",
  favoritesOnly: false,
  leitmotif: "all",
};
