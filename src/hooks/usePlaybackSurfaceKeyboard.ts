"use client";

import { useEffect } from "react";
import type { PlaybackSurfaceAdapter } from "@/lib/playback/playbackSurfaceAdapter";
import { shouldHandlePlaybackShortcut } from "@/lib/playback/playbackKeyboardPolicy";

type UsePlaybackSurfaceKeyboardOptions = {
  readonly adapter: PlaybackSurfaceAdapter;
  readonly enabled?: boolean;
  readonly shortcutRemappingDialogOpen?: boolean;
  readonly codeEditorFocused?: boolean;
  readonly modalTextFieldFocused?: boolean;
  readonly onSeekBackward?: () => void;
  readonly onSeekForward?: () => void;
};

export function usePlaybackSurfaceKeyboard(
  options: UsePlaybackSurfaceKeyboardOptions
): void {
  const { adapter, enabled = true } = options;

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const action = shouldHandlePlaybackShortcut(event, {
        shortcutRemappingDialogOpen: options.shortcutRemappingDialogOpen,
        codeEditorFocused: options.codeEditorFocused,
        modalTextFieldFocused: options.modalTextFieldFocused,
      });
      if (!action) return;

      event.preventDefault();
      switch (action) {
        case "togglePlayPause": {
          const status =
            adapter.store.getState().runtime.transportSession.transport.status;
          if (status === "playing") adapter.dispatchPauseViaStore();
          else adapter.dispatchPlayViaStore();
          break;
        }
        case "stop":
          adapter.dispatchStopViaStore();
          break;
        case "seekBackward":
          options.onSeekBackward?.();
          break;
        case "seekForward":
          options.onSeekForward?.();
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [adapter, enabled, options]);
}
