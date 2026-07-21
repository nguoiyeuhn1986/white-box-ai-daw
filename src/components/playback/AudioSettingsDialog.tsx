"use client";

import type { PlaybackSurfaceAdapter } from "@/lib/playback/playbackSurfaceAdapter";

type AudioSettingsDialogProps = {
  readonly adapter: PlaybackSurfaceAdapter;
  readonly open: boolean;
  readonly onClose: () => void;
};

export function AudioSettingsDialog({
  adapter,
  open,
  onClose,
}: AudioSettingsDialogProps) {
  if (!open) return null;
  const configuration = adapter.store.getState().configuration;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="audio-settings-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
    >
      <div className="rounded bg-white p-4 shadow">
        <h2 className="text-lg font-medium">Audio Settings</h2>
        <p data-testid="audio-backend-kind">{configuration.selectedBackendKind}</p>
        <p data-testid="audio-device-preference">
          {configuration.outputDevicePreferenceRef ?? "local-pref:default-output"}
        </p>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
