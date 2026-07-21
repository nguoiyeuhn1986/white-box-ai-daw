"use client";

import { useState } from "react";
import type { OfflineAudioRenderRequest } from "@/lib/playback/offlineRenderTypes";
import type { PlaybackSurfaceAdapter } from "@/lib/playback/playbackSurfaceAdapter";

type OfflineRenderDialogProps = {
  readonly adapter: PlaybackSurfaceAdapter;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly request: OfflineAudioRenderRequest;
};

export function OfflineRenderDialog({
  adapter,
  open,
  onClose,
  request,
}: OfflineRenderDialogProps) {
  const [status, setStatus] = useState<string>("idle");

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="offline-render-dialog"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30"
    >
      <div className="rounded bg-white p-4 shadow">
        <h2 className="text-lg font-medium">Offline Render</h2>
        <p data-testid="offline-render-format">{request.output.format}</p>
        <p data-testid="offline-render-sample-rate">{request.output.sampleRate} Hz</p>
        <button
          type="button"
          data-testid="offline-render-start"
          onClick={async () => {
            setStatus("dispatching");
            const result = await adapter.dispatchOfflineRenderViaStore(request);
            setStatus(result.status);
          }}
        >
          Render
        </button>
        <p data-testid="offline-render-status">{status}</p>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
