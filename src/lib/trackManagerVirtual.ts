import {
  ORCHESTRA_SECTIONS,
  DETAILED_TRACK_ROW_HEIGHT,
  FOLDER_ROW_HEIGHT,
  PINNED_HEADER_HEIGHT,
  SECTION_ROW_HEIGHT,
  TRACK_ROW_HEIGHT,
} from "@/types/orchestraTrackManager";
import type { TrackManagerRow } from "@/types/orchestraTrackManager";

export function isDetailedTrackRow(
  row: TrackManagerRow,
  detailedTrackId: string | null
): boolean {
  return (
    row.kind === "track" &&
    !!row.track &&
    !row.track.isFolder &&
    detailedTrackId === row.track.id
  );
}

export function rowHeight(
  row: TrackManagerRow,
  detailedTrackId: string | null = null
): number {
  if (row.kind === "pinned-header") return PINNED_HEADER_HEIGHT;
  if (row.kind === "section") return SECTION_ROW_HEIGHT;
  if (row.kind === "folder") return FOLDER_ROW_HEIGHT;
  if (isDetailedTrackRow(row, detailedTrackId)) return DETAILED_TRACK_ROW_HEIGHT;
  return TRACK_ROW_HEIGHT;
}

export function computeRowOffsets(
  rows: TrackManagerRow[],
  detailedTrackId: string | null = null
): number[] {
  const offsets: number[] = [];
  let y = 0;
  for (const row of rows) {
    offsets.push(y);
    y += rowHeight(row, detailedTrackId);
  }
  return offsets;
}

export function totalRowsHeight(
  rows: TrackManagerRow[],
  detailedTrackId: string | null = null
): number {
  return rows.reduce((sum, row) => sum + rowHeight(row, detailedTrackId), 0);
}

export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  offsetY: number;
  totalHeight: number;
}

export function computeVirtualWindow(
  rows: TrackManagerRow[],
  scrollTop: number,
  viewportHeight: number,
  detailedTrackId: string | null = null,
  overscan = 6
): VirtualWindow {
  const offsets = computeRowOffsets(rows, detailedTrackId);
  const totalHeight = totalRowsHeight(rows, detailedTrackId);

  let startIndex = 0;
  for (let i = 0; i < rows.length; i++) {
    const h = rowHeight(rows[i]!, detailedTrackId);
    if (offsets[i]! + h > scrollTop) {
      startIndex = Math.max(0, i - overscan);
      break;
    }
  }

  let endIndex = rows.length - 1;
  const bottom = scrollTop + viewportHeight;
  for (let i = startIndex; i < rows.length; i++) {
    if (offsets[i]! > bottom) {
      endIndex = Math.min(rows.length - 1, i + overscan);
      break;
    }
  }

  return {
    startIndex,
    endIndex,
    offsetY: offsets[startIndex] ?? 0,
    totalHeight,
  };
}

export { ORCHESTRA_SECTIONS };
