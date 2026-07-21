# Native VST3 Plugin Host Boundary

## Why the renderer cannot host VST3

VST3 plugins are native binaries (DLL/dylib) requiring:

- Real-time audio thread scheduling
- Direct memory access to plugin code
- Crash-prone third-party code in-process

The application is a **browser-only Next.js** web app. The React renderer cannot load VST3 safely. Plugin hosting belongs in a **separate native process** behind a serializable protocol.

## Native-process boundary

```text
Renderer / UI
  ↓ PluginHostService (validated serializable messages)
IPC transport adapter (in-process mock today; pipe/WebSocket future)
  ↓
Native plugin-host process (NOT IN REPO)
  ↓ Steinberg VST3 SDK (requires explicit project approval)
VST3 plugin instance
  ↓
Audio device / offline renderer
```

Phase 6.6 integration:

```text
RealtimeScheduler → ScheduledPlaybackCommand[]
  ↓ Vst3PlaybackBackendBridge
PluginHostService → schedulePluginEvents
```

## Protocol

- Version: `PLUGIN_HOST_PROTOCOL_VERSION = 1`
- Every envelope: `protocolVersion`, `requestId`, `hostSessionId`, `timeoutPolicy`, `request`
- JSON serialization via `protocolSerialization.ts` (IPC-safe)
- All messages validated before send and after receive (`validateHostMessage.ts`)

## Scanning

- Explicit user/system operation only
- Timeout-bounded (`PLUGIN_SCAN_TIMEOUT`)
- Cached separately (`PluginScanCache`)
- Crash → `PLUGIN_SCAN_CRASHED` + `PLUGIN_QUARANTINED`
- Forbidden during `realtimeScheduling` / `scoreRendering`
- Scan roots must be in `SYSTEM_PLUGIN_SCAN_ROOT_ALLOWLIST` — score-embedded paths rejected

## Instance lifecycle

```text
discovered → creating → ready → active ⇄ suspended → destroying → destroyed
                              ↘ failed ↗
```

## Crash isolation

On `PLUGIN_HOST_CRASHED`:

1. Mark backend unavailable (`PluginHostRuntimeState.available = false`)
2. Cancel/stop scheduled events safely (bridge checks availability)
3. Preserve playback configuration snapshot in runtime state
4. Expose manual `restartHost()` — max `MAX_PLUGIN_HOST_RESTART_ATTEMPTS` (no infinite loops)
5. Report affected plugin instance IDs

## Security

Rejected by validation:

| Threat | Policy |
| --- | --- |
| Arbitrary executable paths from score | `searchRoots` allowlist; score-embedded path patterns blocked |
| Shell command strings | `containsShellCommandString()` on all string fields |
| Unbounded payloads | `MAX_PLUGIN_HOST_PAYLOAD_BYTES`, `MAX_PLUGIN_SCHEDULED_EVENTS` |
| Unversioned messages | `PLUGIN_HOST_PROTOCOL_MISMATCH` |
| Plugin UI HTML in renderer | `containsPluginUiHtml()` — future editor windows use controlled host surface |

## Latency

- `queryPluginLatency` reads reported plugin latency samples
- `pluginLatencySamplesToBackendLatency()` exposes `PlaybackBackendLatency` to scheduler
- **Does not alter note positions** — compensation is playback-derived only

## Mock / CI behavior

`createMockPluginHostService()` implements the full protocol in-process for:

- Unit tests
- Development without VST3
- CI / browser-only builds

No VST3 objects are persisted in TypeScript state — only serializable descriptors and instance metadata.

## Native implementation status

| Component | Status |
| --- | --- |
| TypeScript protocol + validation | **Implemented** |
| Mock host | **Implemented** |
| Playback backend bridge | **Implemented** |
| Out-of-process native host | **Not started** |
| Steinberg VST3 SDK | **Not accepted** |
| Electron/Tauri shell | **Not present** |

## Verification

Gate: `src/lib/pluginHost/__tests__/phase67Vst3PluginHostBoundary.test.ts`

Regression: Phase 6.1–6.6 playback segment gates.
