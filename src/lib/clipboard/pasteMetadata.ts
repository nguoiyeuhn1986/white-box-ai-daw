/**
 * Phase 3E.4 — Apply planned clipboard metadata remaps onto score state.
 * Pure: no React/Zustand/DOM. Called before history commit so undo restores them.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asSlurRelationId, emptySlurRelationState } from "@/types/notationSlur";
import {
  asArticulationId,
  emptyExpressiveMarkState,
  type ArticulationKind,
} from "@/types/expressiveMarks";
import {
  asGlissandoId,
  asArpeggioId,
  emptyPerformanceMarkState,
} from "@/types/performanceMarks";
import {
  asInstrumentId,
  asNoteId,
  asVoiceId,
  type NoteId,
} from "@/types/orchestralScore";
import type { ClipboardFragment } from "./types";
import type { PlannedPasteMetadataRemap } from "./pasteTypes";

export type ApplyPasteMetadataResult = {
  state: CommandBusHistoryState;
  relationIds: string[];
  engravingMarkIds: string[];
};

function resolveNoteInstrumentVoice(
  state: CommandBusHistoryState,
  noteId: NoteId
): { instrumentId: string; voiceId: string } | null {
  const voice = state.voiceRouting?.assignments?.[String(noteId)];
  const note = [
    ...state.tracks.strings,
    ...state.tracks.woodwinds,
    ...state.tracks.brass,
    ...state.tracks.percussion,
  ].find((n) => n.id === String(noteId));
  if (!note) return null;
  return {
    instrumentId: note.instrument,
    voiceId: voice ? String(voice.voiceId) : "v1",
  };
}

/**
 * Remap supported fragment metadata onto newly pasted destination note IDs.
 * Incomplete remaps are skipped; pasted notes remain.
 */
export function applyClipboardPasteMetadataRemaps(input: {
  state: CommandBusHistoryState;
  fragment: ClipboardFragment;
  remaps: readonly PlannedPasteMetadataRemap[];
}): ApplyPasteMetadataResult {
  const relationIds: string[] = [];
  const engravingMarkIds: string[] = [];
  let ties = input.state.ties ?? emptyTieRelationState();
  let slurs = input.state.slurs ?? emptySlurRelationState();
  let expressive = input.state.expressiveMarks ?? emptyExpressiveMarkState();
  let performance = input.state.performanceMarks ?? emptyPerformanceMarkState();

  const remapLookup = new Map(
    input.remaps.map((r) => [`${r.kind}:${r.sourceId}`, r] as const)
  );

  for (const relation of input.fragment.metadata.relations) {
    const planned = remapLookup.get(
      `${relation.kind}:${relation.sourceRelationId}`
    );
    if (!planned || planned.destinationNoteIds.length < 2) continue;
    const anchor = resolveNoteInstrumentVoice(
      input.state,
      planned.destinationNoteIds[0]!
    );
    if (!anchor) continue;

    if (relation.kind === "tie") {
      const id = asTieRelationId(`paste-tie-${relation.sourceRelationId}`);
      ties = {
        ties: {
          ...ties.ties,
          [String(id)]: {
            relation: "tie",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            fromNoteId: planned.destinationNoteIds[0]!,
            toNoteId: planned.destinationNoteIds[1]!,
            placement: "auto",
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
      continue;
    }

    if (relation.kind === "slur") {
      const id = asSlurRelationId(`paste-slur-${relation.sourceRelationId}`);
      slurs = {
        slurs: {
          ...slurs.slurs,
          [String(id)]: {
            relation: "slur",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            startNoteId: planned.destinationNoteIds[0]!,
            endNoteId:
              planned.destinationNoteIds[
                planned.destinationNoteIds.length - 1
              ]!,
            placement: "auto",
            origin: "explicit",
          },
        },
      };
      relationIds.push(String(id));
    }
  }

  for (const mark of input.fragment.metadata.expressiveMarks) {
    const planned = remapLookup.get(`${mark.kind}:${mark.sourceMarkId}`);
    if (!planned || planned.destinationNoteIds.length < 1) continue;
    if (mark.kind !== "articulation") continue;
    const anchor = resolveNoteInstrumentVoice(
      input.state,
      planned.destinationNoteIds[0]!
    );
    if (!anchor) continue;
    const id = asArticulationId(`paste-art-${mark.sourceMarkId}`);
    const kind = (
      typeof mark.fields.articulationKind === "string"
        ? mark.fields.articulationKind
        : "staccato"
    ) as ArticulationKind;
    expressive = {
      ...expressive,
      articulations: {
        ...expressive.articulations,
        [String(id)]: {
          mark: "articulation",
          id,
          instrumentId: asInstrumentId(anchor.instrumentId),
          voiceId: asVoiceId(anchor.voiceId),
          target:
            planned.destinationNoteIds.length === 1
              ? {
                  type: "note",
                  noteId: planned.destinationNoteIds[0]!,
                }
              : {
                  type: "chord",
                  noteIds: [...planned.destinationNoteIds],
                },
          kind,
          placement: "auto",
          origin: "explicit",
        },
      },
    };
    engravingMarkIds.push(String(id));
  }

  for (const mark of input.fragment.metadata.performanceMarks) {
    const planned = remapLookup.get(`${mark.kind}:${mark.sourceMarkId}`);
    if (!planned || planned.destinationNoteIds.length < 1) continue;
    const anchor = resolveNoteInstrumentVoice(
      input.state,
      planned.destinationNoteIds[0]!
    );
    if (!anchor) continue;

    if (mark.kind === "glissando" && planned.destinationNoteIds.length >= 2) {
      const id = asGlissandoId(`paste-gliss-${mark.sourceMarkId}`);
      performance = {
        ...performance,
        glissandos: {
          ...performance.glissandos,
          [String(id)]: {
            mark: "glissando",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            voiceId: asVoiceId(anchor.voiceId),
            fromNoteId: planned.destinationNoteIds[0]!,
            toNoteId: planned.destinationNoteIds[1]!,
            kind: "glissando",
            lineStyle: "straight",
            text: "none",
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
    }

    if (mark.kind === "arpeggio" && planned.destinationNoteIds.length >= 2) {
      const id = asArpeggioId(`paste-arp-${mark.sourceMarkId}`);
      performance = {
        ...performance,
        arpeggios: {
          ...performance.arpeggios,
          [String(id)]: {
            mark: "arpeggio",
            id,
            instrumentId: asInstrumentId(anchor.instrumentId),
            targetNoteIds: planned.destinationNoteIds.map((n) =>
              asNoteId(String(n))
            ),
            direction: "none",
            style: "normal",
            spansStaves: false,
            origin: "explicit",
          },
        },
      };
      engravingMarkIds.push(String(id));
    }
  }

  const next: CommandBusHistoryState = {
    ...input.state,
    ties,
    slurs,
    expressiveMarks: expressive,
    performanceMarks: performance,
  };
  next.engravingMetaFingerprint = computeEngravingMetaFingerprint(next);
  return { state: next, relationIds, engravingMarkIds };
}
