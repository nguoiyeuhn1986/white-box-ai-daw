/**
 * Phase 2F.2G — Score Editor pointer / overlay policy.
 *
 * Keeps interactive hit-testing on the staff canvas while chrome panels
 * (AI suggestions, menus) only receive pointers inside their real bounds.
 */

export const SCORE_POINTER_LAYER = {
  /** Staff hit-test surface inside Current Part NotationScore. */
  hitTarget: "hit-target",
  /** Decorative SVG / guides — must never capture pointers. */
  decorative: "decorative",
  /** AI suggestions chrome — pointer-events only on interactive children. */
  aiChrome: "ai-chrome",
  /** App shell ready marker (hydration complete). */
  appReady: "app-ready",
} as const;

export type ScorePointerLayer =
  (typeof SCORE_POINTER_LAYER)[keyof typeof SCORE_POINTER_LAYER];

/** True when a full-viewport transparent blocker would illegally cover the score. */
export function isIllegalScorePointerBlocker(input: {
  position: string;
  pointerEvents: string;
  coversViewport: boolean;
  opacity: number;
  open: boolean;
}): boolean {
  if (!input.open) return false;
  if (input.pointerEvents === "none") return false;
  if (input.position !== "fixed" && input.position !== "absolute") return false;
  if (!input.coversViewport) return false;
  // Transparent (or near-transparent) full-screen catchers block the canvas.
  return input.opacity < 0.05;
}

/**
 * AI chrome container should ignore pointers itself; children opt back in.
 * Prevents oversized / overflowing suggestion cards from eating score clicks.
 */
export function aiChromeContainerPointerClassName(): string {
  return "pointer-events-none overflow-hidden";
}

export function aiChromeInteractivePointerClassName(): string {
  return "pointer-events-auto";
}
