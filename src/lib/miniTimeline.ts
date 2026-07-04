import type { ProjectNode } from "@/types/projectExplorer";
import { collectMovements } from "@/lib/projectExplorerTree";
import { collectMovementTimelineRegions } from "@/lib/projectExplorerTimeline";

export interface MiniTimelineRegion {
  id: string;
  label: string;
  shortLabel: string;
  startMeasure: number;
  endMeasure: number;
  movementLabel: string;
}

export interface MiniTimelineRow {
  movementId: string;
  movementLabel: string;
  regions: MiniTimelineRegion[];
}

export interface MiniTimelineMarker {
  measure: number;
  label: string;
  kind: "section" | "measure";
}

const REGION_COLORS = [
  "#3d4f5c",
  "#4a5568",
  "#5c4a3a",
  "#3a4a3a",
  "#4a3a4a",
  "#3a3a4a",
];

const SHORT_LABELS: Record<string, string> = {
  Introduction: "Intro",
  Recapitulation: "Recap",
  "Scherzo da capo": "Scherzo D.C.",
  Development: "Development",
  "Theme A": "Theme A",
  "Theme B": "Theme B",
  "Theme C": "Theme C",
  "Theme D": "Theme D",
  Bridge: "Bridge",
  Coda: "Coda",
  Andante: "Andante",
  Variations: "Variations",
  Scherzo: "Scherzo",
  Trio: "Trio",
  Finale: "Finale",
};

export function abbreviateSectionLabel(label: string): string {
  return SHORT_LABELS[label] ?? label;
}

export function sectionEndMeasure(
  siblings: ProjectNode[],
  index: number,
  totalMeasures: number
): number {
  const next = siblings[index + 1];
  if (next) return Math.max(0, next.measureStart - 1);
  return totalMeasures - 1;
}

export function buildMiniTimelineRows(
  projectTree: ProjectNode,
  totalMeasures: number
): MiniTimelineRow[] {
  const movements = collectMovements(projectTree);
  return movements.map((movement, movIndex) => {
    const nextMovement = movements[movIndex + 1];
    const movementEnd = nextMovement
      ? nextMovement.measureStart - 1
      : totalMeasures - 1;
    const regions = collectMovementTimelineRegions(
      movement,
      movementEnd,
      totalMeasures
    );

    return {
      movementId: movement.id,
      movementLabel: movement.name,
      regions,
    };
  });
}

export function buildSectionMarkers(
  regions: MiniTimelineRegion[]
): MiniTimelineMarker[] {
  return regions.map((region) => ({
    measure: region.startMeasure,
    label: region.shortLabel,
    kind: "section" as const,
  }));
}

export function buildMeasureTickMarkers(
  totalMeasures: number,
  step = 4
): MiniTimelineMarker[] {
  const markers: MiniTimelineMarker[] = [];
  for (let m = 0; m < totalMeasures; m += step) {
    markers.push({
      measure: m,
      label: `m${m + 1}`,
      kind: "measure",
    });
  }
  return markers;
}

export function filterVisibleTimelineRows(
  rows: MiniTimelineRow[],
  totalMeasures: number
): MiniTimelineRow[] {
  return rows.filter((row) => {
    const start = row.regions[0]?.startMeasure ?? Number.POSITIVE_INFINITY;
    return start < totalMeasures;
  });
}

export function activeMovementRow(
  rows: MiniTimelineRow[],
  activeMeasure: number | null,
  totalMeasures: number
): MiniTimelineRow | null {
  const visible = filterVisibleTimelineRows(rows, totalMeasures);
  if (visible.length === 0) return null;
  if (activeMeasure === null) return visible[0] ?? null;
  return (
    visible.find((row) =>
      row.regions.some(
        (r) => activeMeasure >= r.startMeasure && activeMeasure <= r.endMeasure
      )
    ) ?? visible[0]
  );
}

export function regionColor(index: number): string {
  return REGION_COLORS[index % REGION_COLORS.length];
}

export function measureToPercent(measure: number, totalMeasures: number): number {
  if (totalMeasures <= 0) return 0;
  return (measure / totalMeasures) * 100;
}

export function regionWidthPercent(
  start: number,
  end: number,
  totalMeasures: number
): number {
  if (totalMeasures <= 0) return 0;
  return ((end - start + 1) / totalMeasures) * 100;
}
