/**
 * Phase 2F.6D — Explicit tremolo rendering helpers.
 * Single-event: VexFlow `Tremolo(strokes)` modifier on the target StaveNote.
 * Between-event: `strokes` short diagonal beams between the two StaveNotes.
 * Never persists coordinates. Never invents tremolos from proximity.
 */

import { Tremolo, type StaveNote } from "vexflow";
import {
  emptyPerformanceMarkState,
  pitchedEventTargetNoteIds,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
  type TremoloStrokes,
} from "@/types/performanceMarks";

export type PreparedSingleTremolo = {
  id: string;
  mark: "singleTremolo";
  strokes: TremoloStrokes;
  instrumentId: string;
  voiceId: string;
  targetNoteIds: string[];
  scope: "note" | "chord";
};

export type PreparedBetweenTremolo = {
  id: string;
  mark: "betweenTremolo";
  strokes: TremoloStrokes;
  instrumentId: string;
  voiceId: string;
  firstNoteIds: string[];
  secondNoteIds: string[];
};

export type PreparedTremolo = PreparedSingleTremolo | PreparedBetweenTremolo;

export function prepareTremolosFromState(
  state: PerformanceMarkState | null | undefined,
  mountedNoteIds?: ReadonlySet<string>
): {
  prepared: PreparedTremolo[];
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const source = state ?? emptyPerformanceMarkState();
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const prepared: PreparedTremolo[] = [];

  for (const mark of Object.values(source.tremolos)) {
    if (mark.mark === "singleTremolo") {
      const targetNoteIds = pitchedEventTargetNoteIds(mark.target);
      if (mountedNoteIds) {
        const missing = targetNoteIds.filter((id) => !mountedNoteIds.has(id));
        if (missing.length === targetNoteIds.length) {
          diagnostics.push({
            code: "TREMOLO_RENDER_UNSUPPORTED",
            markId: String(mark.id),
            noteId: missing[0],
            message: `Single tremolo ${String(mark.id)} target notes are not mounted`,
          });
          continue;
        }
        if (missing.length > 0) {
          diagnostics.push({
            code: "TREMOLO_RENDER_UNSUPPORTED",
            markId: String(mark.id),
            noteId: missing[0],
            message: `Single tremolo ${String(mark.id)} is missing note ${missing[0]}`,
          });
        }
      }
      prepared.push({
        id: String(mark.id),
        mark: "singleTremolo",
        strokes: mark.strokes,
        instrumentId: String(mark.instrumentId),
        voiceId: String(mark.voiceId),
        targetNoteIds,
        scope: mark.target.type,
      });
      continue;
    }

    const firstNoteIds = pitchedEventTargetNoteIds(mark.firstTarget);
    const secondNoteIds = pitchedEventTargetNoteIds(mark.secondTarget);
    if (mountedNoteIds) {
      const firstMissing = firstNoteIds.every(
        (id) => !mountedNoteIds.has(id)
      );
      const secondMissing = secondNoteIds.every(
        (id) => !mountedNoteIds.has(id)
      );
      if (firstMissing || secondMissing) {
        diagnostics.push({
          code: "TREMOLO_RENDER_UNSUPPORTED",
          markId: String(mark.id),
          message: `Between-event tremolo ${String(mark.id)} endpoints are not mounted`,
        });
        continue;
      }
    }
    prepared.push({
      id: String(mark.id),
      mark: "betweenTremolo",
      strokes: mark.strokes,
      instrumentId: String(mark.instrumentId),
      voiceId: String(mark.voiceId),
      firstNoteIds,
      secondNoteIds,
    });
  }

  prepared.sort((a, b) => a.id.localeCompare(b.id));
  return { prepared, diagnostics };
}

/**
 * Return single-tremolo marks that should render on this StaveNote.
 * Chord-scoped: tickable must cover ALL target note ids (chord once).
 * Note-scoped: matches when the note id is present in the tickable set.
 * A single tremolo id renders at most once per matching tickable.
 */
export function singleTremolosForTickableNoteIds(
  prepared: readonly PreparedTremolo[],
  tickableNoteIds: readonly string[]
): PreparedSingleTremolo[] {
  if (tickableNoteIds.length === 0) return [];
  const tickableSet = new Set(tickableNoteIds.map(String));
  const matched: PreparedSingleTremolo[] = [];
  const seen = new Set<string>();
  for (const mark of prepared) {
    if (mark.mark !== "singleTremolo") continue;
    if (mark.scope === "chord") {
      if (mark.targetNoteIds.length !== tickableSet.size) continue;
      if (!mark.targetNoteIds.every((id) => tickableSet.has(id))) continue;
    } else {
      if (!tickableSet.has(mark.targetNoteIds[0]!)) continue;
    }
    if (seen.has(mark.id)) continue;
    seen.add(mark.id);
    matched.push(mark);
  }
  return matched;
}

export function betweenTremolosFromPrepared(
  prepared: readonly PreparedTremolo[]
): PreparedBetweenTremolo[] {
  return prepared.filter(
    (mark): mark is PreparedBetweenTremolo => mark.mark === "betweenTremolo"
  );
}

/** Attach a VexFlow Tremolo modifier to a StaveNote. */
export function applySingleTremoloToStaveNote(
  staveNote: StaveNote,
  strokes: TremoloStrokes
): void {
  staveNote.addModifier(new Tremolo(strokes), 0);
}

type DrawCtx = {
  beginPath: () => void;
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  stroke: () => void;
  closePath?: () => void;
  fillRect?: (x: number, y: number, w: number, h: number) => void;
  setStrokeStyle?: (style: string) => void;
  setFillStyle?: (style: string) => void;
  setLineWidth?: (width: number) => void;
  save?: () => void;
  restore?: () => void;
  openGroup?: (name?: string, id?: string) => void;
  closeGroup?: () => void;
};

function noteAbsX(staveNote: StaveNote): number | null {
  try {
    // AbsoluteX after formatting yields the notehead x on the stave.
    const x = staveNote.getAbsoluteX();
    if (Number.isFinite(x)) return x;
  } catch {
    /* not formatted yet */
  }
  return null;
}

function noteCenterY(staveNote: StaveNote): number | null {
  try {
    const stave = staveNote.getStave();
    if (!stave) return null;
    // Center of the stave visually — between line -1 and line 4 midpoint.
    const y0 = stave.getYForLine(0);
    const y4 = stave.getYForLine(4);
    if (Number.isFinite(y0) && Number.isFinite(y4)) return (y0 + y4) / 2;
  } catch {
    /* stave may be missing */
  }
  return null;
}

export type DrawBetweenTremolosInput = {
  between: readonly PreparedBetweenTremolo[];
  noteIdToStaveNote: ReadonlyMap<string, StaveNote>;
  ctx: DrawCtx;
};

/**
 * Draw between-event tremolo beams as `strokes` short diagonal slashes
 * centered between the two target StaveNotes (after format).
 * Missing endpoints → TREMOLO_RENDER_UNSUPPORTED, metadata preserved.
 */
export function drawBetweenEventTremolos(
  input: DrawBetweenTremolosInput
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const barThickness = 3;
  const barSlant = 4;
  const barSpacing = 4;
  const barLength = 12;

  for (const mark of input.between) {
    const first = mark.firstNoteIds
      .map((id) => input.noteIdToStaveNote.get(id))
      .find((entry): entry is StaveNote => entry != null);
    const second = mark.secondNoteIds
      .map((id) => input.noteIdToStaveNote.get(id))
      .find((entry): entry is StaveNote => entry != null);
    if (!first || !second) {
      diagnostics.push({
        code: "TREMOLO_RENDER_UNSUPPORTED",
        markId: mark.id,
        message: `Between-event tremolo ${mark.id} endpoints not mounted`,
      });
      continue;
    }
    const x1 = noteAbsX(first);
    const x2 = noteAbsX(second);
    const y1 = noteCenterY(first);
    const y2 = noteCenterY(second);
    if (x1 == null || x2 == null || y1 == null || y2 == null) {
      diagnostics.push({
        code: "TREMOLO_RENDER_UNSUPPORTED",
        markId: mark.id,
        message: `Between-event tremolo ${mark.id} could not compute geometry`,
      });
      continue;
    }
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    input.ctx.openGroup?.("tremolo-between", mark.id);
    input.ctx.save?.();
    input.ctx.setStrokeStyle?.("#1a1a1a");
    input.ctx.setFillStyle?.("#1a1a1a");
    input.ctx.setLineWidth?.(barThickness);
    const totalHeight = barSpacing * (mark.strokes - 1);
    for (let i = 0; i < mark.strokes; i++) {
      const cy = midY - totalHeight / 2 + i * barSpacing;
      const startX = midX - barLength / 2;
      const endX = midX + barLength / 2;
      input.ctx.beginPath();
      input.ctx.moveTo(startX, cy + barSlant);
      input.ctx.lineTo(endX, cy - barSlant);
      input.ctx.stroke();
      input.ctx.closePath?.();
    }
    input.ctx.restore?.();
    input.ctx.closeGroup?.();
  }

  return diagnostics;
}
