/**
 * Phase 3B.2 — Optional transparent hit-layer stamp (DOM boundary only).
 *
 * Stamps data-* on an overlay group after artifact apply. Never mutates
 * cached SVG markup / engraving cache identity.
 */

import type { FullScoreSystemHitIndex } from "./hitTestTypes";
import { fullScoreHitDataAttributes } from "./hitIndex";

const HIT_LAYER_ATTR = "data-full-score-hit-layer";

/**
 * Replace the system host's transparent hit overlay. Engraving SVG children
 * that are not the hit layer are left untouched.
 */
export function stampFullScoreHitLayer(
  host: HTMLElement,
  index: FullScoreSystemHitIndex
): void {
  const existing = host.querySelector(`[${HIT_LAYER_ATTR}="1"]`);
  if (existing) existing.remove();

  const ns = "http://www.w3.org/2000/svg";
  let svg = host.querySelector("svg");
  if (!svg) {
    svg = document.createElementNS(ns, "svg");
    host.appendChild(svg);
  }

  const layer = document.createElementNS(ns, "g");
  layer.setAttribute(HIT_LAYER_ATTR, "1");
  layer.setAttribute("pointer-events", "none");

  for (const box of index.boxes) {
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("x", String(box.bounds.x));
    rect.setAttribute("y", String(box.bounds.y));
    rect.setAttribute("width", String(box.bounds.width));
    rect.setAttribute("height", String(box.bounds.height));
    rect.setAttribute("fill", "transparent");
    rect.setAttribute("pointer-events", "none");
    const attrs = fullScoreHitDataAttributes(box);
    for (const [key, value] of Object.entries(attrs)) {
      rect.setAttribute(key, value);
    }
    layer.appendChild(rect);
  }

  svg.appendChild(layer);
}

export function clearFullScoreHitLayer(host: HTMLElement): void {
  const existing = host.querySelector(`[${HIT_LAYER_ATTR}="1"]`);
  if (existing) existing.remove();
}
