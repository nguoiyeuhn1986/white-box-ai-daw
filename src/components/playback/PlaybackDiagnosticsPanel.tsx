"use client";

import { aggregatePlaybackSurfaceDiagnostics } from "@/lib/playback/playbackSurfaceDiagnostics";
import type { PlaybackDiagnostic } from "@/lib/playback/diagnostics";

type PlaybackDiagnosticsPanelProps = {
  readonly diagnostics: readonly PlaybackDiagnostic[];
};

export function PlaybackDiagnosticsPanel({
  diagnostics,
}: PlaybackDiagnosticsPanelProps) {
  const visible = aggregatePlaybackSurfaceDiagnostics(diagnostics);

  return (
    <div data-testid="playback-diagnostics-panel" className="space-y-1 p-2 text-xs">
      {visible.length === 0 ? (
        <p data-testid="playback-diagnostics-empty">No playback diagnostics</p>
      ) : (
        visible.map((diagnostic, index) => (
          <div key={`${diagnostic.code}-${index}`} data-testid="playback-diagnostic-row">
            <strong>{diagnostic.code}</strong>: {diagnostic.message}
          </div>
        ))
      )}
    </div>
  );
}
