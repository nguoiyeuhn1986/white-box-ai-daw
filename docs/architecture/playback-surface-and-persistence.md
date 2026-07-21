# Phase 6.9 — Playback Surface, Persistence, and Diagnostics

Activate the validated playback architecture (Phases 6.1–6.8) through compact
DAW-style UI surfaces while preserving strict separation between notation state
and playback state.

## Transport surface

The playback surface exposes a compact transport bar with:

- Play / Pause / Stop
- Seek and loop controls
- Playback position and tempo display
- Playback-rate control
- Master level
- Panic / all-notes-off
- Typed engine status (`unconfigured`, `preparing`, `ready`, `playing`,
  `suspended`, `degraded`, `unavailable`, `error`)

Transport actions dispatch through `dispatchPlaybackRuntimeCommand` and never
mutate canonical score notation.

Keyboard shortcuts (Space = play/pause, Shift+Space = stop) route only when
focus guards pass — typing targets, modal text fields, code editors, and
shortcut-remapping dialogs block transport shortcuts.

## Mixer and configuration surfaces

Mixer mute/solo/master gain dispatch `dispatchPlaybackConfigCommand` against the
Phase 6.4 routing graph. Configuration changes use a separate playback
configuration history inside the surface store and do not enter notation Undo/Redo.

UI components:

- `PlaybackTransportBar`
- `PlaybackMixerPanel`
- `PlaybackInspectorSection`
- `AudioSettingsDialog`
- `OfflineRenderDialog`
- `PlaybackDiagnosticsPanel`

React components access playback only through `createPlaybackSurfaceAdapter` —
no scheduler loops, plugin protocol, or offline render pipelines inside
components or `useMusicStore`.

## Follow playhead

`resolveFollowPlayheadViewHint` derives active-measure highlighting from the
semantic playhead (`TransportSession` + `resolvePlaybackPlayhead`). Page and
Continuous views share the same semantic identity.

Follow mode:

- does not mutate selection
- does not change edit scope
- does not persist x-coordinates

## Persistence policy

Portable project playback state (`PersistedPlaybackProjectState` on
`PersistedScoreProject.playbackProjectState`):

| Persisted | Not persisted |
|-----------|---------------|
| routing graph | transport position |
| mixer values | active voices |
| sample-library assignments | scheduled commands |
| articulation-map assignments | plugin instance handles |
| selected backend kind | audio buffers |
| opaque output-device preference ref | realtime diagnostics |
| offline render defaults | preview meters / device handles |

Local machine paths and device IDs must not appear in score files. Device
resolution uses opaque local preference references such as
`local-pref:default-output`.

## Runtime-only state

Transport session, scheduler state, active voices, backend handles, and
diagnostic streams remain runtime-only. Offline render produces manifests and
files but does not create musical history or score revisions.

## Diagnostics panel

`aggregatePlaybackSurfaceDiagnostics` filters stable diagnostic codes for UI
display:

- missing assignment
- unsupported articulation fallback
- plugin unavailable
- plugin latency
- audio underrun / late event
- output clipping
- device unavailable
- sample-library mismatch
- stale projection

Per-sample and per-audio-block messages are not surfaced.

## Full Score / Current Part policy

`resolvePlaybackSurfacePolicy` supports `fullScore` and `currentPart` scopes.
Current Part playback may apply a runtime solo filter without mutating persisted
mixer configuration unless the user explicitly persists a configuration change.

## History separation

- Transport: no musical history, no `EditRevision`
- Mixer/configuration: playback-configuration history only
- Offline render: no musical history, no score revision

## Module map

| Module | Role |
|--------|------|
| `playbackSurfaceStore.ts` | Runtime + configuration store |
| `playbackSurfaceAdapter.ts` | Narrow UI adapter / ViaStore dispatch |
| `playbackSurfacePersistence.ts` | Portable serialization |
| `playbackKeyboardPolicy.ts` | Shortcut routing guards |
| `playbackFollowPlayhead.ts` | View hints without selection mutation |
| `playbackSurfaceDiagnostics.ts` | Panel aggregation |
| `playbackSurfaceEngineStatus.ts` | Typed engine status |
| `playbackSurfacePolicy.ts` | Full Score / Current Part rules |

## Regression

Phase 6.1–6.8 playback and plugin-host segment gates.

Gate: `npx vitest run src/lib/playback/__tests__/phase69PlaybackSurfaceActivation.test.ts`
