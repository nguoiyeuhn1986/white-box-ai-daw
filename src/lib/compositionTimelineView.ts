import { detectMeasureCadence } from "@/lib/chordTimelineDisplay";
import { abbreviateSectionLabel, buildMiniTimelineRows, sectionEndMeasure } from "@/lib/miniTimeline";
import {
  formatTimeSignatureParts,
  measureIndexFromId,
  scoreEventRangeBlocks,
} from "@/lib/scoreEvents";
import { highlightedTimelineRegionIds } from "@/lib/projectExplorerTimeline";
import { collectMovements } from "@/lib/projectExplorerTree";
import { stageCompletion } from "@/lib/workflowProgress";
import {
  COMPOSITION_TIMELINE_LANE_LABELS,
  type CompositionTimelineBuildInput,
  type CompositionTimelineLaneId,
  type CompositionTimelineModel,
  type TimelineBlock,
  type TimelineLane,
} from "@/types/compositionTimeline";
import type { ProjectNode } from "@/types/projectExplorer";

const LANE_COLORS: Record<string, string> = {
  movement: "#4a5568",
  section: "#3d4f5c",
  theme: "#5c4a3a",
  phrase: "#3a4a3a",
  motif: "#4a3a4a",
  harmony: "#2d4a6a",
  tempo: "#3a3a5c",
  key: "#3a5c4a",
  cadence: "#6a4a2d",
  bookmark: "#c9a227",
  ai: "#b794f6",
};

function collectBlocksByType(
  root: ProjectNode,
  totalMeasures: number,
  type: ProjectNode["type"]
): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];

  const walk = (nodes: ProjectNode[]) => {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      if (node.type === "folder" && node.id !== "folder-sketch") {
        walk(node.children);
        continue;
      }

      if (node.type === type) {
        const end = Math.min(
          node.measureEnd ?? sectionEndMeasure(nodes, i, totalMeasures),
          totalMeasures - 1
        );
        const kind = node.meta?.bookmarked
          ? "bookmark"
          : node.meta?.colorTag === "purple"
            ? "ai"
            : "default";
        blocks.push({
          id: node.id,
          label: node.name,
          shortLabel: abbreviateSectionLabel(node.name),
          startMeasure: node.measureStart,
          endMeasure: end,
          color: node.meta?.colorTag
            ? LANE_COLORS[node.meta.colorTag === "purple" ? "ai" : type] ?? LANE_COLORS[type]
            : LANE_COLORS[type],
          kind,
          tooltip: `${node.name} · m${node.measureStart + 1}–${end + 1}`,
          editable: true,
        });
      }

      if (node.children.length > 0) walk(node.children);
    }
  };

  walk(root.children);
  return blocks.sort((a, b) => a.startMeasure - b.startMeasure);
}

function harmonyBlocks(
  measureChords: Record<number, string>,
  totalMeasures: number
): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];
  for (let m = 0; m < totalMeasures; m++) {
    const chord = measureChords[m]?.trim();
    if (!chord) continue;
    blocks.push({
      id: `harmony-m${m}`,
      label: chord,
      shortLabel: chord.length > 4 ? chord.slice(0, 4) : chord,
      startMeasure: m,
      endMeasure: m,
      color: LANE_COLORS.harmony,
      kind: "harmony",
      tooltip: `m${m + 1}: ${chord}`,
    });
  }
  return blocks;
}

function cadenceBlocks(
  measureChords: Record<number, string>,
  totalMeasures: number,
  homeKey: string
): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];
  for (let m = 1; m < totalMeasures; m++) {
    const prev = measureChords[m - 1]?.trim() ?? null;
    const curr = measureChords[m]?.trim() ?? null;
    const label = detectMeasureCadence(m, prev, curr, homeKey);
    if (!label) continue;
    blocks.push({
      id: `cadence-m${m}`,
      label,
      shortLabel: label,
      startMeasure: m,
      endMeasure: m,
      color: LANE_COLORS.cadence,
      kind: "cadence",
      tooltip: `Cadence · m${m + 1}: ${label}`,
    });
  }
  return blocks;
}

function tempoBlocks(
  input: CompositionTimelineBuildInput
): TimelineBlock[] {
  if (input.scoreEvents?.tempoEvents.length) {
    return scoreEventRangeBlocks(
      input.scoreEvents.tempoEvents,
      input.totalMeasures,
      (event) => `${event.bpm}${event.text ? ` ${event.text}` : ""}`,
      (event) => String(event.bpm),
      LANE_COLORS.tempo,
      "Tempo"
    );
  }
  const rows = buildMiniTimelineRows(input.projectTree, input.totalMeasures);
  return rows.map((row) => {
    const start = row.regions[0]?.startMeasure ?? 0;
    const end = row.regions[row.regions.length - 1]?.endMeasure ?? start;
    return {
      id: `tempo-${row.movementId}`,
      label: `${input.tempo} ${input.tempoWord}`,
      shortLabel: String(input.tempo),
      startMeasure: start,
      endMeasure: end,
      color: LANE_COLORS.tempo,
      tooltip: `${row.movementLabel}: ${input.tempo} BPM · ${input.tempoWord}`,
    };
  });
}

function keyBlocks(input: CompositionTimelineBuildInput): TimelineBlock[] {
  if (input.scoreEvents?.keySignatureEvents.length) {
    return scoreEventRangeBlocks(
      input.scoreEvents.keySignatureEvents,
      input.totalMeasures,
      (event) => event.key,
      (event) => event.key,
      LANE_COLORS.key,
      "Key"
    );
  }
  const rows = buildMiniTimelineRows(input.projectTree, input.totalMeasures);
  const blocks: TimelineBlock[] = [];
  for (const row of rows) {
    for (const region of row.regions) {
      blocks.push({
        id: `key-${region.id}`,
        label: input.globalKey,
        shortLabel: input.globalKey,
        startMeasure: region.startMeasure,
        endMeasure: region.endMeasure,
        color: LANE_COLORS.key,
        tooltip: `${region.label}: ${input.globalKey}`,
      });
    }
  }
  return blocks;
}

function meterChangeBlocks(input: CompositionTimelineBuildInput): TimelineBlock[] {
  if (!input.scoreEvents?.timeSignatureEvents.length) return [];
  return input.scoreEvents.timeSignatureEvents.map((event) => {
    const measure = measureIndexFromId(event.position.measureId);
    const label = formatTimeSignatureParts(event.numerator, event.denominator);
    return {
      id: event.id,
      label,
      shortLabel: label,
      startMeasure: measure,
      endMeasure: measure,
      color: "#4a4a6a",
      tooltip: `Time signature · m${measure + 1}: ${label}`,
    };
  });
}

function rehearsalMarkBlocks(input: CompositionTimelineBuildInput): TimelineBlock[] {
  if (!input.scoreEvents?.rehearsalMarkEvents.length) return [];
  return input.scoreEvents.rehearsalMarkEvents.map((event) => {
    const measure = measureIndexFromId(event.position.measureId);
    return {
      id: event.id,
      label: event.label,
      shortLabel: event.label,
      startMeasure: measure,
      endMeasure: measure,
      color: "#5c4a3a",
      tooltip: `Rehearsal · m${measure + 1}: ${event.label}`,
    };
  });
}

function markerBlocks(root: ProjectNode, totalMeasures: number): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];

  const walk = (nodes: ProjectNode[]) => {
    for (const node of nodes) {
      if (node.meta?.bookmarked) {
        blocks.push({
          id: `bookmark-${node.id}`,
          label: "★",
          shortLabel: "★",
          startMeasure: node.measureStart,
          endMeasure: node.measureStart,
          color: LANE_COLORS.bookmark,
          kind: "bookmark",
          tooltip: `Bookmark: ${node.name}`,
        });
      }
      if (node.meta?.colorTag === "purple" || node.id.includes("ai-draft")) {
        blocks.push({
          id: `ai-${node.id}`,
          label: "AI",
          shortLabel: "AI",
          startMeasure: node.measureStart,
          endMeasure: node.measureStart,
          color: LANE_COLORS.ai,
          kind: "ai",
          tooltip: `AI marker: ${node.name}`,
        });
      }
      if (node.children.length) walk(node.children);
    }
  };

  walk(root.children);
  return blocks.sort((a, b) => a.startMeasure - b.startMeasure);
}

function progressBlock(
  input: CompositionTimelineBuildInput
): TimelineBlock[] {
  const { progress } = stageCompletion(input.step, {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });
  return [
    {
      id: "composition-progress",
      label: `${progress}%`,
      shortLabel: `${progress}%`,
      startMeasure: 0,
      endMeasure: Math.max(0, input.totalMeasures - 1),
      color: `linear-gradient(90deg, #7ddf7d ${progress}%, #2a2a2a ${progress}%)`,
      kind: "progress",
      tooltip: `Composition progress: ${progress}%`,
    },
  ];
}

function movementBlocks(
  root: ProjectNode,
  totalMeasures: number
): TimelineBlock[] {
  const movements = collectMovements(root);
  return movements.map((mov, index) => {
    const next = movements[index + 1];
    const end = next ? next.measureStart - 1 : totalMeasures - 1;
    return {
      id: mov.id,
      label: mov.name,
      shortLabel: mov.name.replace("Movement ", "M"),
      startMeasure: mov.measureStart,
      endMeasure: Math.max(mov.measureStart, end),
      color: LANE_COLORS.movement,
      tooltip: `${mov.name} · m${mov.measureStart + 1}–${end + 1}`,
      editable: true,
    };
  });
}

const OVERVIEW_LANES: CompositionTimelineLaneId[] = [
  "movement",
  "section",
  "harmony",
  "progress",
];

const FULL_LANES: CompositionTimelineLaneId[] = [
  "movement",
  "section",
  "theme",
  "phrase",
  "motif",
  "harmony",
  "tempo",
  "key",
  "cadence",
  "markers",
  "progress",
];

function laneBlocks(
  laneId: CompositionTimelineLaneId,
  input: CompositionTimelineBuildInput
): TimelineBlock[] {
  switch (laneId) {
    case "movement":
      return movementBlocks(input.projectTree, input.totalMeasures);
    case "section":
      return collectBlocksByType(input.projectTree, input.totalMeasures, "section");
    case "theme":
      return collectBlocksByType(input.projectTree, input.totalMeasures, "theme");
    case "phrase":
      return collectBlocksByType(input.projectTree, input.totalMeasures, "phrase");
    case "motif":
      return collectBlocksByType(input.projectTree, input.totalMeasures, "motif");
    case "harmony":
      return harmonyBlocks(input.measureChords, input.totalMeasures);
    case "tempo":
      return tempoBlocks(input);
    case "key":
      return keyBlocks(input);
    case "cadence":
      return cadenceBlocks(
        input.measureChords,
        input.totalMeasures,
        input.globalKey
      );
    case "markers":
      return [
        ...markerBlocks(input.projectTree, input.totalMeasures),
        ...meterChangeBlocks(input),
        ...rehearsalMarkBlocks(input),
      ];
    case "progress":
      return progressBlock(input);
    default:
      return [];
  }
}

export function buildCompositionTimelineModel(
  input: CompositionTimelineBuildInput
): CompositionTimelineModel {
  const laneIds = input.overview ? OVERVIEW_LANES : FULL_LANES;
  const lanes: TimelineLane[] = laneIds.map((id) => ({
    id,
    label: COMPOSITION_TIMELINE_LANE_LABELS[id],
    blocks: laneBlocks(id, input),
    compact: input.overview && id !== "movement",
  }));

  const allRegions = buildMiniTimelineRows(input.projectTree, input.totalMeasures).flatMap(
    (r) => r.regions
  );
  const highlighted = highlightedTimelineRegionIds(
    input.projectTree,
    input.selectedProjectNodeId,
    allRegions,
    input.totalMeasures
  );

  const { progress } = stageCompletion(input.step, {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });

  return {
    totalMeasures: input.totalMeasures,
    lanes,
    progressPercent: progress,
    playheadMeasure: input.playheadMeasure,
    highlightedBlockIds: highlighted,
  };
}

export const TIMELINE_MEASURE_WIDTH_BASE = 48;

export function measureWidthPx(zoom: number): number {
  return TIMELINE_MEASURE_WIDTH_BASE * zoom;
}

export function timelineContentWidth(totalMeasures: number, zoom: number): number {
  return totalMeasures * measureWidthPx(zoom);
}

export function measureFromClientX(
  clientX: number,
  rectLeft: number,
  scrollMeasure: number,
  zoom: number
): number {
  const x = clientX - rectLeft + scrollMeasure * measureWidthPx(zoom);
  return Math.max(0, Math.floor(x / measureWidthPx(zoom)));
}
