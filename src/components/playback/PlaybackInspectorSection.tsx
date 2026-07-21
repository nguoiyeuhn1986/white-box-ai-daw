"use client";

import type { PlaybackSurfaceAdapter } from "@/lib/playback/playbackSurfaceAdapter";
import { playbackSurfaceDiagnosticSummary } from "@/lib/playback/playbackSurfaceDiagnostics";

type PlaybackInspectorSectionProps = {
  readonly adapter: PlaybackSurfaceAdapter;
};

export function PlaybackInspectorSection({ adapter }: PlaybackInspectorSectionProps) {
  const state = adapter.store.getState();
  const summary = playbackSurfaceDiagnosticSummary(state.runtime.diagnostics);

  return (
    <section data-testid="playback-inspector-section" className="space-y-2 p-2">
      <h3 className="text-sm font-medium">Playback</h3>
      <div data-testid="playback-assignment-status">
        {summary.missingAssignment ? "Missing assignment" : "Assignments OK"}
      </div>
      <div data-testid="playback-plugin-status">
        {summary.pluginUnavailable ? "Plugin unavailable" : "Plugins ready"}
      </div>
      <div data-testid="playback-backend-status">
        Engine: {state.runtime.engineStatus}
      </div>
      <div data-testid="playback-sample-status">
        Libraries: {Object.keys(state.configuration.sampleRegistry.libraries).length}
      </div>
    </section>
  );
}
