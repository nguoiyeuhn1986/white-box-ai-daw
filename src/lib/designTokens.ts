/** Semantic accent colors — one meaning per color domain. */
export const ACCENT = {
  /** AI features, suggestions, conductor */
  ai: "#7c3aed",
  /** Success, complete, valid state */
  success: "#7ddf7d",
  /** Warning, needs improvement */
  warning: "#ff764d",
  /** Errors, destructive actions */
  error: "#ff6b6b",
  /** UI controls: selection, sliders, playhead, focus */
  control: "#5b9cf5",
  /**
   * @deprecated Use ACCENT.success for complete/valid; domain label "harmony" in UI only.
   */
  harmony: "#7ddf7d",
} as const;

export const ACCENT_MUTED = {
  ai: "#c4b5fd",
  success: "#a8e6a8",
  warning: "#ffc4a8",
  error: "#ffb4b4",
  control: "#93c5fd",
  harmony: "#a8e6a8",
} as const;

export const NEUTRAL = {
  text: "#eeeeee",
  textSecondary: "#cccccc",
  textMuted: "#888888",
  textDim: "#666666",
  border: "#2a2a2a",
  borderSubtle: "#333333",
  surface: "#141414",
  surfaceRaised: "#1a1a1a",
  surfaceDeep: "#121212",
  surfaceHover: "#1f1f1f",
} as const;

/** Section margin 32px, card padding 20px, card gap 16px */
export const SPACING = {
  section: 32,
  cardPad: 20,
  cardGap: 16,
} as const;

export const SECTION_CLASS = "mb-8 px-5 last:mb-0";
export const CARD_CLASS =
  "rounded-lg border border-[#2a2a2a] bg-[#141414] p-5";
export const CARD_GRID_CLASS = "flex flex-wrap gap-4";

export type AccentDomain = keyof typeof ACCENT;

export function accentColor(domain: AccentDomain): string {
  return ACCENT[domain];
}

/**
 * Score display semantics:
 * - high scores → success (green)
 * - medium → warning (orange)
 * - low → neutral dim
 */
export function scoreColor(
  score: number,
  context: "neutral" | "harmony" = "neutral"
): string {
  if (context === "neutral") {
    if (score >= 85) return NEUTRAL.textSecondary;
    if (score >= 60) return NEUTRAL.textMuted;
    return NEUTRAL.textDim;
  }
  if (score >= 85) return ACCENT.success;
  if (score >= 60) return ACCENT.warning;
  return NEUTRAL.textDim;
}

export type StatusKind = "complete" | "active" | "pending" | "error";

export function statusTextColor(status: StatusKind): string {
  switch (status) {
    case "complete":
      return ACCENT.success;
    case "active":
      return ACCENT.warning;
    case "error":
      return ACCENT.error;
    default:
      return NEUTRAL.textDim;
  }
}

export function statusBarColor(status: StatusKind): string {
  switch (status) {
    case "complete":
      return ACCENT.success;
    case "active":
      return ACCENT.warning;
    case "error":
      return ACCENT.error;
    default:
      return "#444444";
  }
}

export function statusBgClass(status: StatusKind): string {
  switch (status) {
    case "complete":
      return "bg-[#1a1a1a]";
    case "active":
      return "bg-[#1a1a1a]";
    case "error":
      return "bg-[#1a1a1a]";
    default:
      return "bg-[#141414]";
  }
}
