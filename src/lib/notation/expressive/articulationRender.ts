/**
 * Phase 2F.5B — Articulation rendering helpers (VexFlow modifiers).
 * Resolves target note/chord by stable IDs. Never persists coordinates.
 * Fermata is an articulation modifier — never a tie or slur.
 */

import { Articulation, Modifier, Stem, type StaveNote } from "vexflow";
import {
  articulationStackIndex,
  articulationTargetNoteIds,
  type ArticulationAttachment,
  type ArticulationKind,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import type { VoiceRenderStemDirection } from "@/lib/notation/voices/partVoiceRenderTypes";

export type ArticulationSide = "above" | "below";

export type PreparedArticulation = {
  id: string;
  kind: ArticulationKind;
  placement: MarkPlacement;
  scope: "note" | "chord";
  targetNoteIds: string[];
};

export type ArticulationRenderSpec = {
  id: string;
  kind: ArticulationKind;
  side: ArticulationSide;
  vfCode: string;
};

/** VexFlow articulation type codes (excluding fermata side variants). */
export const ARTICULATION_VF_CODE: Record<
  Exclude<ArticulationKind, "fermata">,
  string
> = {
  staccato: "a.",
  staccatissimo: "av",
  tenuto: "a-",
  accent: "a>",
  marcato: "a^",
};

export function fermataVfCode(side: ArticulationSide): string {
  return side === "below" ? "a@u" : "a@a";
}

/**
 * Auto placement: opposite the stem (near the notehead).
 * Fermata defaults above when stem is auto.
 * Explicit above/below always wins.
 */
export function resolveArticulationSide(
  placement: MarkPlacement,
  stemDirection: VoiceRenderStemDirection | "up" | "down" | "auto",
  kind: ArticulationKind
): ArticulationSide {
  if (placement === "above") return "above";
  if (placement === "below") return "below";
  if (kind === "fermata") return "above";
  if (stemDirection === "up") return "below";
  if (stemDirection === "down") return "above";
  return "above";
}

export function articulationVfCode(
  kind: ArticulationKind,
  side: ArticulationSide
): string {
  if (kind === "fermata") return fermataVfCode(side);
  return ARTICULATION_VF_CODE[kind];
}

export function sortArticulationsForStack<
  T extends { kind: ArticulationKind; id?: string },
>(marks: readonly T[]): T[] {
  return [...marks].sort((a, b) => {
    const order = articulationStackIndex(a.kind) - articulationStackIndex(b.kind);
    if (order !== 0) return order;
    return String(a.id ?? a.kind).localeCompare(String(b.id ?? b.kind));
  });
}

export function prepareArticulationsFromState(
  state: ExpressiveMarkState | null | undefined,
  mountedNoteIds?: ReadonlySet<string>
): {
  prepared: PreparedArticulation[];
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const prepared: PreparedArticulation[] = [];
  if (!state) return { prepared, diagnostics };

  for (const mark of Object.values(state.articulations)) {
    const targetNoteIds = articulationTargetNoteIds(mark.target);
    if (mountedNoteIds && targetNoteIds.length > 0) {
      const missing = targetNoteIds.filter((id) => !mountedNoteIds.has(id));
      if (missing.length === targetNoteIds.length) {
        diagnostics.push({
          code: "ARTICULATION_RENDER_TARGET_UNAVAILABLE",
          markId: String(mark.id),
          noteId: missing[0],
          message: `Articulation ${String(mark.id)} target notes are not mounted`,
        });
        continue;
      }
      if (missing.length > 0) {
        diagnostics.push({
          code: "ARTICULATION_RENDER_TARGET_UNAVAILABLE",
          markId: String(mark.id),
          noteId: missing[0],
          message: `Articulation ${String(mark.id)} is missing note ${missing[0]}`,
        });
      }
    }
    prepared.push({
      id: String(mark.id),
      kind: mark.kind,
      placement: mark.placement,
      scope: mark.target.type,
      targetNoteIds,
    });
  }

  return { prepared: sortArticulationsForStack(prepared), diagnostics };
}

/**
 * Collect articulations that should render once on a note/chord StaveNote.
 * Chord-scoped marks match when the tickable note set equals the target set.
 * Note-scoped marks match when their noteId is among the tickable note IDs.
 */
export function articulationsForTickableNoteIds(
  prepared: readonly PreparedArticulation[],
  tickableNoteIds: readonly string[]
): PreparedArticulation[] {
  if (tickableNoteIds.length === 0) return [];
  const tickableSet = new Set(tickableNoteIds.map(String));
  const matched: PreparedArticulation[] = [];
  const seenKinds = new Set<ArticulationKind>();

  for (const mark of prepared) {
    if (mark.scope === "chord") {
      if (mark.targetNoteIds.length !== tickableSet.size) continue;
      if (!mark.targetNoteIds.every((id) => tickableSet.has(id))) continue;
    } else {
      if (!tickableSet.has(mark.targetNoteIds[0]!)) continue;
      // On a chord StaveNote, only attach note-scoped marks for members;
      // still render once on the shared StaveNote.
    }
    if (seenKinds.has(mark.kind)) continue;
    seenKinds.add(mark.kind);
    matched.push(mark);
  }

  return sortArticulationsForStack(matched);
}

export function buildArticulationRenderSpecs(
  marks: readonly PreparedArticulation[],
  stemDirection: VoiceRenderStemDirection | "up" | "down" | "auto"
): {
  specs: ArticulationRenderSpec[];
  diagnostics: ExpressiveMarkDiagnostic[];
} {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const sorted = sortArticulationsForStack(marks);
  const seen = new Set<ArticulationKind>();
  const specs: ArticulationRenderSpec[] = [];

  for (const mark of sorted) {
    if (seen.has(mark.kind)) {
      diagnostics.push({
        code: "ARTICULATION_STACK_CONFLICT",
        markId: mark.id,
        message: `Duplicate articulation kind ${mark.kind} on one target`,
      });
      continue;
    }
    seen.add(mark.kind);
    const side = resolveArticulationSide(
      mark.placement,
      stemDirection,
      mark.kind
    );
    specs.push({
      id: mark.id,
      kind: mark.kind,
      side,
      vfCode: articulationVfCode(mark.kind, side),
    });
  }

  return { specs, diagnostics };
}

export function applyArticulationSpecsToStaveNote(
  staveNote: StaveNote,
  specs: readonly ArticulationRenderSpec[]
): void {
  for (const spec of specs) {
    const articulation = new Articulation(spec.vfCode);
    articulation.setPosition(
      spec.side === "below" ? Modifier.Position.BELOW : Modifier.Position.ABOVE
    );
    staveNote.addModifier(articulation, 0);
  }
}

/** Infer stem direction from a constructed StaveNote when policy is auto. */
export function stemDirectionFromStaveNote(
  staveNote: StaveNote,
  policy: VoiceRenderStemDirection
): VoiceRenderStemDirection {
  if (policy !== "auto") return policy;
  try {
    const dir = staveNote.getStemDirection();
    if (dir === Stem.UP) return "up";
    if (dir === Stem.DOWN) return "down";
  } catch {
    /* stem may be unset before format */
  }
  return "auto";
}

export function attachmentToPrepared(
  mark: ArticulationAttachment
): PreparedArticulation {
  return {
    id: String(mark.id),
    kind: mark.kind,
    placement: mark.placement,
    scope: mark.target.type,
    targetNoteIds: articulationTargetNoteIds(mark.target),
  };
}
