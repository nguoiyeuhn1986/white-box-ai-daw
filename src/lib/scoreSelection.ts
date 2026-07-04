import { findProjectNode } from "@/lib/projectExplorerTree";
import { measureEndForNode } from "@/lib/projectExplorerMeasure";
import { parseTimeSignature, getMeasureCount } from "@/lib/notationUtils";
import type { CompositionInspectorInput } from "@/types/compositionInspector";
import type { InspectorContextKind } from "@/types/compositionInspector";
import type { Note, TrackFamily, Tracks } from "@/types/music";
import type { ProjectNode } from "@/types/projectExplorer";
import type { ScoreSelection, SelectionType } from "@/types/scoreSelection";
import { measureIdFromIndex } from "@/types/scoreSelection";

function findNoteById(
  tracks: Tracks,
  activeTrack: TrackFamily,
  noteId: string
): Note | null {
  const direct = tracks[activeTrack].find((n) => n.id === noteId);
  if (direct) return direct;
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    const hit = tracks[family].find((n) => n.id === noteId);
    if (hit) return hit;
  }
  return null;
}

function isRest(note: Note): boolean {
  return note.velocity <= 0;
}

function measureInNode(node: ProjectNode, measure: number, tree: ProjectNode, totalMeasures: number): boolean {
  const end = measureEndForNode(tree, node, totalMeasures);
  return measure >= node.measureStart && measure <= end;
}

export function deriveScoreSelection(
  input: Pick<
    CompositionInspectorInput,
    | "selectedNoteIds"
    | "selectedProjectNodeId"
    | "activeMeasure"
    | "activeTrack"
    | "projectTree"
    | "tracks"
    | "measureChords"
    | "timeSignature"
  >
): ScoreSelection {
  const { selectedNoteIds, activeMeasure, activeTrack, tracks, projectTree } = input;

  if (selectedNoteIds.length > 0) {
    const notes = selectedNoteIds
      .map((id) => findNoteById(tracks, activeTrack, id))
      .filter((n): n is Note => n != null);

    if (notes.length === 0) {
      return { type: "note", ids: selectedNoteIds };
    }

    const allRests = notes.every(isRest);
    if (notes.length === 1) {
      return {
        type: allRests ? "rest" : "note",
        ids: [notes[0]!.id],
      };
    }

    const { measureBeats } = parseTimeSignature(input.timeSignature);
    const measures = notes.map((n) => Math.floor(n.time / measureBeats));
    const startMeasure = Math.min(...measures);
    const endMeasure = Math.max(...measures);

    if (allRests) {
      return {
        type: "rest",
        ids: notes.map((n) => n.id),
        range: {
          startMeasureId: measureIdFromIndex(startMeasure),
          endMeasureId: measureIdFromIndex(endMeasure),
        },
      };
    }

    return {
      type: "range",
      ids: notes.map((n) => n.id),
      range: {
        startMeasureId: measureIdFromIndex(startMeasure),
        endMeasureId: measureIdFromIndex(endMeasure),
      },
    };
  }

  const explicitId = input.selectedProjectNodeId;
  const explicitNode = explicitId ? findProjectNode(projectTree, explicitId) : null;
  const strings = input.tracks.strings.filter((n) => n.velocity > 0);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const totalMeasures = Math.max(1, getMeasureCount(strings, measureBeats, 8));
  const measure = activeMeasure;

  if (explicitNode?.type === "phrase" || explicitNode?.type === "motif") {
    if (measure == null || measureInNode(explicitNode, measure, projectTree, totalMeasures)) {
      return { type: "phrase", ids: [explicitNode.id] };
    }
  }

  if (explicitNode?.type === "movement") {
    if (measure == null || measureInNode(explicitNode, measure, projectTree, totalMeasures)) {
      return { type: "movement", ids: [explicitNode.id] };
    }
  }

  if (explicitNode?.type === "theme") {
    if (measure == null || measureInNode(explicitNode, measure, projectTree, totalMeasures)) {
      return { type: "theme", ids: [explicitNode.id] };
    }
  }

  if (measure !== null) {
    const chord = input.measureChords[measure]?.trim();
    if (chord) {
      return { type: "chord", ids: [measureIdFromIndex(measure)] };
    }
    return { type: "measure", ids: [measureIdFromIndex(measure)] };
  }

  if (explicitNode?.type === "section") {
    return { type: "phrase", ids: [explicitNode.id] };
  }

  if (explicitNode?.type === "symphony" || explicitNode?.type === "project") {
    return { type: "movement", ids: [explicitNode.id] };
  }

  if (explicitId === null && activeTrack) {
    return { type: "track", ids: [activeTrack] };
  }

  return { type: "none", ids: [] };
}

export function selectionTypeToContextKind(type: SelectionType): InspectorContextKind {
  switch (type) {
    case "note":
      return "note";
    case "rest":
      return "rest";
    case "chord":
      return "chord";
    case "measure":
      return "measure";
    case "phrase":
      return "phrase";
    case "theme":
      return "theme";
    case "movement":
      return "movement";
    case "track":
      return "track";
    case "range":
      return "range";
    case "none":
    default:
      return "none";
  }
}

export function parseMeasureId(measureId: string): number {
  const match = measureId.match(/^m(\d+)$/);
  return match ? Number(match[1]) : 0;
}
