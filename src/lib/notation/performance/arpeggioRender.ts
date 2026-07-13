/**
 * Phase 2F.6E — Explicit arpeggio / rolled-chord rendering helpers.
 * Non-spanning: VexFlow Stroke modifier on the target StaveNote.
 * Spanning paired staves: custom vertical glyph after format.
 * Never persists coordinates. Never invents arpeggios from proximity.
 */

import { Stroke, type StaveNote } from "vexflow";
import {
  emptyPerformanceMarkState,
  type ArpeggioDirection,
  type ArpeggioStyle,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

export type PreparedArpeggio = {
  id: string;
  instrumentId: string;
  targetNoteIds: string[];
  direction: ArpeggioDirection;
  style: ArpeggioStyle;
  spansStaves: boolean;
  /** Lowest sorted note id — primary render host for spanning marks. */
  primaryNoteId: string;
};

/**
 * Map semantic arpeggio direction/style to VexFlow Stroke.Type.
 * normal+up → ROLL_DOWN (wavy + up arrow); normal+down → ROLL_UP.
 * straight uses BRUSH_DOWN/BRUSH_UP; straight+none → BRUSH_DOWN (no arrow semantics).
 */
export function arpeggioStrokeType(
  direction: ArpeggioDirection,
  style: ArpeggioStyle
): number {
  if (style === "straight") {
    if (direction === "down") return Stroke.Type.BRUSH_UP;
    return Stroke.Type.BRUSH_DOWN;
  }
  if (direction === "up") return Stroke.Type.ROLL_DOWN;
  if (direction === "down") return Stroke.Type.ROLL_UP;
  return Stroke.Type.ARPEGGIO_DIRECTIONLESS;
}

export function prepareArpeggiosFromState(
  state: PerformanceMarkState | null | undefined,
  mountedNoteIds?: ReadonlySet<string>
): {
  prepared: PreparedArpeggio[];
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const source = state ?? emptyPerformanceMarkState();
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const prepared: PreparedArpeggio[] = [];

  for (const mark of Object.values(source.arpeggios)) {
    const targetNoteIds = mark.targetNoteIds.map(String);
    if (mountedNoteIds) {
      const missing = targetNoteIds.filter((id) => !mountedNoteIds.has(id));
      if (missing.length === targetNoteIds.length) {
        diagnostics.push({
          code: "ARPEGGIO_RENDER_TARGET_UNAVAILABLE",
          markId: String(mark.id),
          noteId: missing[0],
          message: `Arpeggio ${String(mark.id)} target notes are not mounted`,
        });
        continue;
      }
      if (missing.length > 0) {
        diagnostics.push({
          code: "ARPEGGIO_RENDER_TARGET_UNAVAILABLE",
          markId: String(mark.id),
          noteId: missing[0],
          message: `Arpeggio ${String(mark.id)} is missing note ${missing[0]}`,
        });
      }
    }
    prepared.push({
      id: String(mark.id),
      instrumentId: String(mark.instrumentId),
      targetNoteIds,
      direction: mark.direction,
      style: mark.style,
      spansStaves: mark.spansStaves,
      primaryNoteId: [...targetNoteIds].sort()[0]!,
    });
  }

  prepared.sort((a, b) => a.id.localeCompare(b.id));
  return { prepared, diagnostics };
}

/**
 * Return arpeggio marks that should render on this StaveNote tickable.
 * Non-spanning: tickable must cover ALL target note ids (chord once).
 * Spanning: tickable must include the primary host note only.
 */
export function arpeggiosForTickableNoteIds(
  prepared: readonly PreparedArpeggio[],
  tickableNoteIds: readonly string[],
  options?: {
    noteIdToStaffIndex?: ReadonlyMap<string, number>;
  }
): PreparedArpeggio[] {
  if (tickableNoteIds.length === 0) return [];
  const tickableSet = new Set(tickableNoteIds.map(String));
  const matched: PreparedArpeggio[] = [];
  const seen = new Set<string>();

  for (const mark of prepared) {
    if (mark.spansStaves) continue;
    if (mark.targetNoteIds.length !== tickableSet.size) continue;
    if (!mark.targetNoteIds.every((id) => tickableSet.has(id))) continue;
    if (seen.has(mark.id)) continue;
    seen.add(mark.id);
    matched.push(mark);
  }

  for (const mark of prepared) {
    if (!mark.spansStaves) continue;
    if (!tickableSet.has(mark.primaryNoteId)) continue;
    if (options?.noteIdToStaffIndex) {
      const hostStaff = options.noteIdToStaffIndex.get(mark.primaryNoteId);
      const candidateStaffs = mark.targetNoteIds
        .map((id) => options.noteIdToStaffIndex!.get(id))
        .filter((index): index is number => index != null);
      const lowestStaff = candidateStaffs.length
        ? Math.min(...candidateStaffs)
        : null;
      if (
        hostStaff != null &&
        lowestStaff != null &&
        hostStaff !== lowestStaff
      ) {
        continue;
      }
    }
    if (!mark.targetNoteIds.some((id) => tickableSet.has(id))) continue;
    if (seen.has(mark.id)) continue;
    seen.add(mark.id);
    matched.push(mark);
  }

  return matched;
}

export function applyArpeggioToStaveNote(
  staveNote: StaveNote,
  prepared: PreparedArpeggio
): void {
  staveNote.addStroke(
    0,
    new Stroke(arpeggioStrokeType(prepared.direction, prepared.style))
  );
}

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
  setStrokeStyle?: (style: string) => void;
  setLineWidth?: (width: number) => void;
  save?: () => void;
  restore?: () => void;
  openGroup?: (name?: string, id?: string) => void;
  closeGroup?: () => void;
};

function noteAbsX(staveNote: StaveNote): number | null {
  try {
    const x = staveNote.getAbsoluteX();
    if (Number.isFinite(x)) return x;
  } catch {
    /* not formatted yet */
  }
  return null;
}

function noteHeadBounds(staveNote: StaveNote): { minY: number; maxY: number } | null {
  try {
    const ys = staveNote.getYs();
    if (ys.length === 0) return null;
    return { minY: Math.min(...ys), maxY: Math.max(...ys) };
  } catch {
    return null;
  }
}

function drawWavyVerticalLine(
  ctx: DrawCtx,
  x: number,
  y1: number,
  y2: number
): void {
  const top = Math.min(y1, y2);
  const bottom = Math.max(y1, y2);
  const amplitude = 3;
  const wavelength = 8;
  ctx.beginPath();
  ctx.moveTo(x, top);
  let y = top;
  let phase = 0;
  while (y < bottom) {
    const nextY = Math.min(y + wavelength / 2, bottom);
    const ctrlX = x + (phase % 2 === 0 ? amplitude : -amplitude);
    ctx.quadraticCurveTo?.(ctrlX, (y + nextY) / 2, x, nextY);
    y = nextY;
    phase += 1;
  }
  ctx.stroke();
  ctx.closePath?.();
}

function drawStraightVerticalLine(
  ctx: DrawCtx,
  x: number,
  y1: number,
  y2: number
): void {
  ctx.beginPath();
  ctx.moveTo(x, y1);
  ctx.lineTo(x, y2);
  ctx.stroke();
  ctx.closePath?.();
}

function drawDirectionArrow(
  ctx: DrawCtx,
  x: number,
  y: number,
  direction: "up" | "down"
): void {
  const size = 6;
  ctx.beginPath();
  if (direction === "up") {
    ctx.moveTo(x, y - size);
    ctx.lineTo(x - size * 0.6, y);
    ctx.lineTo(x + size * 0.6, y);
  } else {
    ctx.moveTo(x, y + size);
    ctx.lineTo(x - size * 0.6, y);
    ctx.lineTo(x + size * 0.6, y);
  }
  ctx.closePath?.();
  ctx.stroke();
}

export type DrawPairedStaffArpeggiosInput = {
  prepared: readonly PreparedArpeggio[];
  noteIdToStaveNote: ReadonlyMap<string, StaveNote>;
  ctx: DrawCtx;
};

/** Draw spanning arpeggios after format — one glyph per mark. */
export function drawPairedStaffArpeggios(
  input: DrawPairedStaffArpeggiosInput
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const spanning = input.prepared.filter((mark) => mark.spansStaves);

  for (const mark of spanning) {
    const staveNotes = mark.targetNoteIds
      .map((id) => input.noteIdToStaveNote.get(id))
      .filter((entry): entry is StaveNote => entry != null);
    if (staveNotes.length === 0) {
      diagnostics.push({
        code: "ARPEGGIO_RENDER_TARGET_UNAVAILABLE",
        markId: mark.id,
        message: `Spanning arpeggio ${mark.id} targets are not mounted`,
      });
      continue;
    }

    const xs: number[] = [];
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const staveNote of staveNotes) {
      const x = noteAbsX(staveNote);
      const bounds = noteHeadBounds(staveNote);
      if (x == null || !bounds) {
        diagnostics.push({
          code: "ARPEGGIO_RENDER_TARGET_UNAVAILABLE",
          markId: mark.id,
          message: `Spanning arpeggio ${mark.id} could not compute geometry`,
        });
        continue;
      }
      xs.push(x);
      minY = Math.min(minY, bounds.minY);
      maxY = Math.max(maxY, bounds.maxY);
    }
    if (xs.length === 0 || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
      continue;
    }

    const x = Math.min(...xs) - 12;
    input.ctx.openGroup?.("arpeggio-span", mark.id);
    input.ctx.save?.();
    input.ctx.setStrokeStyle?.("#1a1a1a");
    input.ctx.setLineWidth?.(1.5);
    if (mark.style === "straight") {
      drawStraightVerticalLine(input.ctx, x, minY, maxY);
    } else {
      drawWavyVerticalLine(input.ctx, x, minY, maxY);
    }
    if (mark.direction === "up") {
      drawDirectionArrow(input.ctx, x, minY, "up");
    } else if (mark.direction === "down") {
      drawDirectionArrow(input.ctx, x, maxY, "down");
    }
    input.ctx.restore?.();
    input.ctx.closeGroup?.();
  }

  return diagnostics;
}
