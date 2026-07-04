import {
  ORCHESTRA_TRACK_CATALOG,
  getOrchestraTrackDef,
} from "@/lib/orchestraTrackCatalog";
import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import type { TrackChannelState, TrackChannels } from "@/types/trackChannel";
import { FAMILY_BUS } from "@/types/trackChannel";
import type { OrchestraSection } from "@/types/orchestraTrackManager";
import { ORCHESTRA_SECTION_COLORS } from "@/types/orchestraTrackManager";
import type { TrackFamily } from "@/types/music";

export const FAMILY_TRACK_COLORS: Record<TrackFamily, string> = {
  strings: "#7ddf7d",
  woodwinds: "#7eb8ff",
  brass: "#ffb86b",
  percussion: "#ff8a7a",
};

export function sectionColor(section: OrchestraSection): string {
  return ORCHESTRA_SECTION_COLORS[section];
}

export function defaultTrackChannel(
  instrumentId: string,
  family?: TrackFamily
): TrackChannelState {
  const inst = getOrchestraInstrument(instrumentId);
  const def = getOrchestraTrackDef(instrumentId);
  const trackFamily = family ?? def?.storageFamily ?? inst?.family ?? "strings";
  const section = def?.section;
  const color =
    (section && ORCHESTRA_SECTION_COLORS[section]) ||
    inst?.family && FAMILY_TRACK_COLORS[inst.family] ||
    FAMILY_TRACK_COLORS[trackFamily];

  return {
    solo: false,
    muted: false,
    record: false,
    locked: false,
    frozen: false,
    hidden: false,
    visible: true,
    volume: 80,
    pan: 0,
    color,
    expression: 80,
    modulation: 0,
    divisi: 1,
    reverb: 22,
    eq: 50,
    compressor: 0,
    send: 0,
    bus: FAMILY_BUS[trackFamily],
  };
}

export function createDefaultTrackChannels(): TrackChannels {
  const channels: TrackChannels = {};
  for (const track of ORCHESTRA_TRACK_CATALOG) {
    if (track.isFolder) continue;
    channels[track.id] = defaultTrackChannel(track.id, track.storageFamily);
  }
  return channels;
}

export function resolveTrackChannel(
  channels: TrackChannels,
  instrumentId: string
): TrackChannelState {
  return channels[instrumentId] ?? defaultTrackChannel(instrumentId);
}
