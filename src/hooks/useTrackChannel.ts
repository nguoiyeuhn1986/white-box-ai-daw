import { useMemo } from "react";
import { defaultTrackChannel } from "@/lib/trackMixerDefaults";
import { useMusicStore } from "@/store/useMusicStore";
import type { TrackChannelState } from "@/types/trackChannel";

/** Stable channel state — avoids Zustand re-subscribe loops from fresh default objects. */
export function useTrackChannel(instrumentId: string): TrackChannelState {
  const stored = useMusicStore((s) => s.trackChannels[instrumentId]);
  return useMemo(
    () => stored ?? defaultTrackChannel(instrumentId),
    [stored, instrumentId]
  );
}
