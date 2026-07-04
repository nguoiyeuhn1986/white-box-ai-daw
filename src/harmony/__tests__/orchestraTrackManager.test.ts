import { describe, expect, it } from "vitest";
import { ORCHESTRA_TRACK_CATALOG, leafTracks } from "@/lib/orchestraTrackCatalog";
import {
  buildTrackManagerRows,
  catalogLeafCount,
  computeVirtualWindow,
} from "@/lib/trackManagerView";
import {
  DETAILED_TRACK_ROW_HEIGHT,
  TRACK_ROW_HEIGHT,
} from "@/types/orchestraTrackManager";
import { rowHeight } from "@/lib/trackManagerVirtual";
import { defaultSectionStates } from "@/types/orchestraTrackManager";
import { createDefaultTrackChannels } from "@/lib/trackMixerDefaults";
import { emptyTracks } from "@/types/music";

describe("orchestraTrackCatalog", () => {
  it("provides 100+ orchestral tracks", () => {
    expect(leafTracks().length).toBeGreaterThanOrEqual(100);
    expect(ORCHESTRA_TRACK_CATALOG.length).toBeGreaterThan(leafTracks().length);
  });

  it("organizes eight sections including choir and electronic", () => {
    const sections = new Set(ORCHESTRA_TRACK_CATALOG.map((t) => t.section));
    expect(sections.has("choir")).toBe(true);
    expect(sections.has("electronic")).toBe(true);
    expect(sections.has("soloists")).toBe(true);
  });
});

describe("trackManagerView", () => {
  it("virtualizes long track lists", () => {
    const rows = buildTrackManagerRows({
      tracks: emptyTracks(),
      trackChannels: createDefaultTrackChannels(),
      sectionStates: defaultSectionStates(),
      pinnedTrackIds: ["violin1"],
      selectedTrackIds: [],
      search: "",
      filter: "all",
      collapsedFolders: {},
    });
    expect(rows.length).toBeGreaterThan(100);
    const window = computeVirtualWindow(rows, 200, 300, null, 4);
    expect(window.endIndex - window.startIndex).toBeLessThan(rows.length);
    expect(window.totalHeight).toBeGreaterThan(300);
  });

  it("expands detailed row height for selected track only", () => {
    const rows = buildTrackManagerRows({
      tracks: emptyTracks(),
      trackChannels: createDefaultTrackChannels(),
      sectionStates: defaultSectionStates(),
      pinnedTrackIds: [],
      selectedTrackIds: ["violin1"],
      search: "violin1",
      filter: "all",
      collapsedFolders: {},
    });
    const trackRow = rows.find((r) => r.kind === "track" && r.track?.id === "violin1");
    expect(trackRow).toBeDefined();
    expect(rowHeight(trackRow!, null)).toBe(TRACK_ROW_HEIGHT);
    expect(rowHeight(trackRow!, "violin1")).toBe(DETAILED_TRACK_ROW_HEIGHT);
  });

  it("filters tracks by search instantly", () => {
    const rows = buildTrackManagerRows({
      tracks: emptyTracks(),
      trackChannels: createDefaultTrackChannels(),
      sectionStates: defaultSectionStates(),
      pinnedTrackIds: [],
      selectedTrackIds: [],
      search: "violin",
      filter: "all",
      collapsedFolders: {},
    });
    const trackRows = rows.filter((r) => r.kind === "track");
    expect(trackRows.length).toBeGreaterThan(0);
    expect(trackRows.every((r) => r.track?.label.toLowerCase().includes("violin"))).toBe(
      true
    );
  });

  it("catalog leaf count matches helper", () => {
    expect(catalogLeafCount()).toBe(leafTracks().length);
  });

  it("does not duplicate row ids when a folder child is pinned", () => {
    const rows = buildTrackManagerRows({
      tracks: emptyTracks(),
      trackChannels: createDefaultTrackChannels(),
      sectionStates: defaultSectionStates(),
      pinnedTrackIds: ["violin1_2"],
      selectedTrackIds: [],
      search: "",
      filter: "all",
      collapsedFolders: {},
    });
    const ids = rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("pinned:violin1_2");
    expect(ids.filter((id) => id === "violin1_2")).toHaveLength(0);
  });
});
