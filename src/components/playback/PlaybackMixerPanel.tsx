"use client";

import type { InstrumentId } from "@/types/orchestralScore";
import type { PlaybackSurfaceAdapter } from "@/lib/playback/playbackSurfaceAdapter";

type PlaybackMixerPanelProps = {
  readonly adapter: PlaybackSurfaceAdapter;
  readonly instrumentIds: readonly InstrumentId[];
};

export function PlaybackMixerPanel({
  adapter,
  instrumentIds,
}: PlaybackMixerPanelProps) {
  const configuration = adapter.store.getState().configuration;

  return (
    <div data-testid="playback-mixer-panel" className="flex flex-col gap-2 p-2">
      <label className="flex items-center gap-2">
        <span>Master</span>
        <input
          type="range"
          min={-60}
          max={12}
          step={0.1}
          data-testid="playback-master-gain"
          value={configuration.configuration.masterGainDb}
          onChange={(event) =>
            adapter.dispatchMasterGainViaStore(Number(event.target.value))
          }
        />
      </label>
      {instrumentIds.map((instrumentId) => (
        <div key={String(instrumentId)} className="flex items-center gap-2">
          <span>{String(instrumentId)}</span>
          <button
            type="button"
            data-testid={`playback-mute-${String(instrumentId)}`}
            onClick={() => adapter.dispatchMuteViaStore(instrumentId, true)}
          >
            Mute
          </button>
          <button
            type="button"
            data-testid={`playback-solo-${String(instrumentId)}`}
            onClick={() => adapter.dispatchSoloViaStore(instrumentId, true)}
          >
            Solo
          </button>
        </div>
      ))}
    </div>
  );
}
