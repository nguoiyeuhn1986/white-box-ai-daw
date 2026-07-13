/**
 * Phase 2F.6F — Explicit glissando / portamento rendering helpers.
 * Draws straight or wavy lines between noteheads after format.
 * Never persists coordinates. Never invents glissandi from proximity.
 */

import type { StaveNote } from "vexflow";
import {
  emptyPerformanceMarkState,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoText,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type PreparedGlissando = {
  id: string;
  instrumentId: string;
  voiceId: string;
  fromNoteId: string;
  toNoteId: string;
  kind: GlissandoKind;
  lineStyle: GlissandoLineStyle;
  text: GlissandoText;
};

export type GlissandoRenderFragmentKind = "full" | "start" | "end";

export type GlissandoRenderFragment = {
  glissandoId: string;
  kind: GlissandoRenderFragmentKind;
  fromNoteId: string;
  toNoteId: string;
  firstNoteId: string | null;
  lastNoteId: string | null;
  showText: boolean;
};

type DrawCtx = {
  beginPath: () => void;
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  quadraticCurveTo?: (
    cpx: number,
    cpy: number,
    x: number,
    y: number
  ) => void;
  stroke: () => void;
  closePath?: () => void;
  fillText?: (text: string, x: number, y: number) => void;
  setStrokeStyle?: (style: string) => void;
  setFillStyle?: (style: string) => void;
  setFont?: (font: string) => void;
  setLineWidth?: (width: number) => void;
  save?: () => void;
  restore?: () => void;
  openGroup?: (name?: string, id?: string) => void;
  closeGroup?: () => void;
};

export type SystemBounds = {
  left: number;
  right: number;
};

export function prepareGlissandosFromState(
  state: PerformanceMarkState | null | undefined,
  mountedNoteIds?: ReadonlySet<string>
): {
  prepared: PreparedGlissando[];
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const source = state ?? emptyPerformanceMarkState();
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const prepared: PreparedGlissando[] = [];

  for (const mark of Object.values(source.glissandos)) {
    const fromNoteId = String(mark.fromNoteId);
    const toNoteId = String(mark.toNoteId);
    if (mountedNoteIds) {
      const hasFrom = mountedNoteIds.has(fromNoteId);
      const hasTo = mountedNoteIds.has(toNoteId);
      if (!hasFrom && !hasTo) {
        diagnostics.push({
          code: "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
          markId: String(mark.id),
          noteId: fromNoteId,
          message: `Glissando ${String(mark.id)} endpoints are not mounted`,
        });
        continue;
      }
      if (!hasFrom || !hasTo) {
        diagnostics.push({
          code: "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
          markId: String(mark.id),
          noteId: !hasFrom ? fromNoteId : toNoteId,
          message: `Glissando ${String(mark.id)} is missing endpoint ${!hasFrom ? fromNoteId : toNoteId}`,
        });
      }
    }
    prepared.push({
      id: String(mark.id),
      instrumentId: String(mark.instrumentId),
      voiceId: String(mark.voiceId ?? ""),
      fromNoteId,
      toNoteId,
      kind: mark.kind,
      lineStyle: mark.lineStyle,
      text: mark.text,
    });
  }

  prepared.sort((a, b) => a.id.localeCompare(b.id));
  return { prepared, diagnostics };
}

/**
 * Build render fragments for a glissando given which note IDs are mounted.
 * Canonical relation id is preserved across partial fragments.
 */
export function segmentGlissandoForMountedNotes(
  glissando: Pick<
    PreparedGlissando,
    "id" | "fromNoteId" | "toNoteId" | "text"
  >,
  mountedNoteIds: ReadonlySet<string>
): {
  fragment: GlissandoRenderFragment | null;
  diagnostic: PerformanceMarkDiagnostic | null;
} {
  const fromId = String(glissando.fromNoteId);
  const toId = String(glissando.toNoteId);
  const hasStart = mountedNoteIds.has(fromId);
  const hasEnd = mountedNoteIds.has(toId);

  if (hasStart && hasEnd) {
    return {
      fragment: {
        glissandoId: String(glissando.id),
        kind: "full",
        fromNoteId: fromId,
        toNoteId: toId,
        firstNoteId: fromId,
        lastNoteId: toId,
        showText: glissando.text !== "none",
      },
      diagnostic: null,
    };
  }

  if (hasStart && !hasEnd) {
    return {
      fragment: {
        glissandoId: String(glissando.id),
        kind: "start",
        fromNoteId: fromId,
        toNoteId: toId,
        firstNoteId: fromId,
        lastNoteId: null,
        showText: glissando.text !== "none",
      },
      diagnostic: null,
    };
  }

  if (!hasStart && hasEnd) {
    return {
      fragment: {
        glissandoId: String(glissando.id),
        kind: "end",
        fromNoteId: fromId,
        toNoteId: toId,
        firstNoteId: null,
        lastNoteId: toId,
        showText: false,
      },
      diagnostic: null,
    };
  }

  return {
    fragment: null,
    diagnostic: {
      code: "GLISSANDO_FRAGMENT_UNAVAILABLE",
      markId: String(glissando.id),
      message: `Glissando ${String(glissando.id)} endpoints are not mounted in this paint`,
    },
  };
}

function noteAbsX(staveNote: StaveNote): number | null {
  try {
    const x = staveNote.getAbsoluteX();
    if (Number.isFinite(x)) return x;
  } catch {
    /* not formatted yet */
  }
  return null;
}

function noteHeadCenter(staveNote: StaveNote): { x: number; y: number } | null {
  try {
    const x = staveNote.getAbsoluteX();
    const ys = staveNote.getYs();
    if (!Number.isFinite(x) || ys.length === 0) return null;
    const y = ys.reduce((sum, entry) => sum + entry, 0) / ys.length;
    return { x, y };
  } catch {
    return null;
  }
}

function drawStraightLine(
  ctx: DrawCtx,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.closePath?.();
}

function drawWavyLine(
  ctx: DrawCtx,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const amplitude = 3;
  const wavelength = 10;
  const nx = -dy / length;
  const ny = dx / length;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  let traveled = 0;
  let phase = 0;
  while (traveled < length) {
    const step = Math.min(wavelength / 2, length - traveled);
    traveled += step;
    const t = traveled / length;
    const px = x1 + dx * t;
    const py = y1 + dy * t;
    const sign = phase % 2 === 0 ? 1 : -1;
    const cpx = px - (dx / length) * (step / 2) + nx * amplitude * sign;
    const cpy = py - (dy / length) * (step / 2) + ny * amplitude * sign;
    ctx.quadraticCurveTo?.(cpx, cpy, px, py);
    phase += 1;
  }
  ctx.stroke();
  ctx.closePath?.();
}

function drawGlissandoPath(
  ctx: DrawCtx,
  lineStyle: GlissandoLineStyle,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): void {
  if (lineStyle === "straight") {
    drawStraightLine(ctx, x1, y1, x2, y2);
  } else {
    drawWavyLine(ctx, x1, y1, x2, y2);
  }
}

export type DrawGlissandoRelationsInput = {
  prepared: readonly PreparedGlissando[];
  noteIdToStaveNote: ReadonlyMap<string, StaveNote>;
  ctx: DrawCtx;
  systemBounds?: SystemBounds;
};

/**
 * Draw glissando / portamento lines between StaveNote endpoints after format.
 * Supports full, start, and end fragments for cross-system painting.
 */
export function drawGlissandoRelations(
  input: DrawGlissandoRelationsInput
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const mounted = new Set(input.noteIdToStaveNote.keys());

  for (const glissando of input.prepared) {
    const { fragment, diagnostic } = segmentGlissandoForMountedNotes(
      glissando,
      mounted
    );
    if (diagnostic) {
      diagnostics.push(diagnostic);
      continue;
    }
    if (!fragment) continue;

    const fromNote =
      fragment.firstNoteId != null
        ? input.noteIdToStaveNote.get(fragment.firstNoteId)
        : undefined;
    const toNote =
      fragment.lastNoteId != null
        ? input.noteIdToStaveNote.get(fragment.lastNoteId)
        : undefined;

    let x1: number | null = null;
    let y1: number | null = null;
    let x2: number | null = null;
    let y2: number | null = null;

    if (fragment.kind === "full") {
      const fromCenter = fromNote ? noteHeadCenter(fromNote) : null;
      const toCenter = toNote ? noteHeadCenter(toNote) : null;
      if (!fromCenter || !toCenter) {
        diagnostics.push({
          code: "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
          markId: glissando.id,
          message: `Glissando ${glissando.id} could not resolve both StaveNotes`,
        });
        continue;
      }
      x1 = fromCenter.x;
      y1 = fromCenter.y;
      x2 = toCenter.x;
      y2 = toCenter.y;
    } else if (fragment.kind === "start" && fromNote) {
      const fromCenter = noteHeadCenter(fromNote);
      if (!fromCenter) {
        diagnostics.push({
          code: "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
          markId: glissando.id,
          message: `Glissando ${glissando.id} start fragment missing geometry`,
        });
        continue;
      }
      x1 = fromCenter.x;
      y1 = fromCenter.y;
      if (input.systemBounds) {
        x2 = input.systemBounds.right - 8;
        y2 = fromCenter.y;
      } else {
        x2 = fromCenter.x + 40;
        y2 = fromCenter.y;
      }
    } else if (fragment.kind === "end" && toNote) {
      const toCenter = noteHeadCenter(toNote);
      if (!toCenter) {
        diagnostics.push({
          code: "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
          markId: glissando.id,
          message: `Glissando ${glissando.id} end fragment missing geometry`,
        });
        continue;
      }
      if (input.systemBounds) {
        x1 = input.systemBounds.left + 8;
        y1 = toCenter.y;
      } else {
        x1 = toCenter.x - 40;
        y1 = toCenter.y;
      }
      x2 = toCenter.x;
      y2 = toCenter.y;
    } else {
      diagnostics.push({
        code: "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE",
        markId: glissando.id,
        message: `Glissando ${glissando.id} fragment could not resolve endpoints`,
      });
      continue;
    }

    if (
      x1 == null ||
      y1 == null ||
      x2 == null ||
      y2 == null ||
      (Math.abs(x2 - x1) < 0.5 && Math.abs(y2 - y1) < 0.5)
    ) {
      diagnostics.push({
        code: "GLISSANDO_FRAGMENT_UNAVAILABLE",
        markId: glissando.id,
        message: `Glissando ${glissando.id} has zero-length geometry`,
      });
      continue;
    }

    input.ctx.openGroup?.("glissando", glissando.id);
    input.ctx.save?.();
    input.ctx.setStrokeStyle?.("#1a1a1a");
    input.ctx.setLineWidth?.(1.5);
    drawGlissandoPath(input.ctx, glissando.lineStyle, x1, y1, x2, y2);

    if (fragment.showText && glissando.text !== "none") {
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2 - 8;
      input.ctx.setFillStyle?.("#1a1a1a");
      input.ctx.setFont?.("10px Arial");
      input.ctx.fillText?.(glissando.text, midX, midY);
    }

    input.ctx.restore?.();
    input.ctx.closeGroup?.();
  }

  return diagnostics;
}
