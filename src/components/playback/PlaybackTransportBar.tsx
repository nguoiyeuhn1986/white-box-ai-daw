"use client";

import type { PlaybackSurfaceAdapter } from "@/lib/playback/playbackSurfaceAdapter";

type PlaybackTransportBarProps = {
  readonly adapter: PlaybackSurfaceAdapter;
  readonly tempoBpm: number;
  readonly loopEnabled: boolean;
  readonly onToggleLoop: () => void;
  readonly onSeekBackward?: () => void;
  readonly onSeekForward?: () => void;
};

export function PlaybackTransportBar({
  adapter,
  tempoBpm,
  loopEnabled,
  onToggleLoop,
  onSeekBackward,
  onSeekForward,
}: PlaybackTransportBarProps) {
  const state = adapter.store.getState();
  const transport = state.runtime.transportSession.transport;
  const status = state.runtime.engineStatus;

  return (
    <div
      className="flex items-center gap-2 rounded border border-[#d4cfc4] bg-[#faf8f4] px-2 py-1"
      data-testid="playback-transport-bar"
    >
      <button
        type="button"
        aria-label="Play"
        data-testid="playback-play"
        onClick={() => adapter.dispatchPlayViaStore()}
      >
        ▶
      </button>
      <button
        type="button"
        aria-label="Pause"
        data-testid="playback-pause"
        onClick={() => adapter.dispatchPauseViaStore()}
      >
        ⏸
      </button>
      <button
        type="button"
        aria-label="Stop"
        data-testid="playback-stop"
        onClick={() => adapter.dispatchStopViaStore()}
      >
        ⏹
      </button>
      <button
        type="button"
        aria-label="Panic"
        data-testid="playback-panic"
        onClick={() => adapter.dispatchPanicViaStore()}
      >
        Panic
      </button>
      <span data-testid="playback-tempo">{tempoBpm} BPM</span>
      <span data-testid="playback-position">{transport.scoreSeconds ?? 0}s</span>
      <span data-testid="playback-rate">{transport.playbackRate}x</span>
      <span data-testid="playback-engine-status">{status}</span>
      <button
        type="button"
        aria-label="Toggle loop"
        data-testid="playback-loop"
        aria-pressed={loopEnabled}
        onClick={onToggleLoop}
      >
        Loop
      </button>
      {onSeekBackward ? (
        <button type="button" data-testid="playback-seek-back" onClick={onSeekBackward}>
          Seek -
        </button>
      ) : null}
      {onSeekForward ? (
        <button type="button" data-testid="playback-seek-forward" onClick={onSeekForward}>
          Seek +
        </button>
      ) : null}
    </div>
  );
}
