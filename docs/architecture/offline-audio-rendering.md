# Phase 6.8 — Offline Audio Rendering

## Purpose

Render a validated playback projection through the configured audio graph into
deterministic offline audio output with manifest recording.

## Determinism

Same source revision/fingerprint, projection, playback configuration,
sample/plugin versions, render request, and deterministic-random seed must
produce equivalent output within backend-defined floating-point tolerance.

Use `offlineRenderWithinTolerance()` for comparison.

## Pipeline

```text
validated playback projection
→ resolved sample/plugin assignments
→ offline scheduler (latency-compensated)
→ backend render blocks
→ routing/mixer graph
→ master/stem buffers
→ validation
→ WAV encoding
→ optional file writer
→ render manifest
```

## Request and manifest

`OfflineAudioRenderRequest` carries range, output spec, tail policy, and
optional `deterministicRandomSeed`.

`OfflineAudioRenderManifest` records request metadata, backend/plugin
descriptors, output files, diagnostics, and latency compensation — **without**
embedding the complete score document.

## Tail policies

| Mode | Behavior |
| --- | --- |
| `none` | End at range boundary |
| `fixedSeconds` | Extend by fixed seconds |
| `untilSilence` | Extend until threshold/quiet duration met, capped by `maximumTailSeconds` |

Truncation emits `OFFLINE_RENDER_TAIL_TIMEOUT`. No unbounded render.

## Progress states

`preparing` → `rendering` → `finalizing` → `completed` | `cancelled` | `failed`

Cancellation stops backend work, disposes resources, and invalidates incomplete
output without mutating score state.

## File writer boundary

`OfflineRenderFileWriter` validates destination paths, format, bit depth, and
overwrite policy. No shell execution or path traversal.

## Peak and clipping

Tracks peak level, clipping count, and normalization gain (does not modify mixer
configuration or score dynamics).

## Diagnostics

| Code | Meaning |
| --- | --- |
| `OFFLINE_RENDER_SOURCE_STALE` | Fingerprint/revision mismatch |
| `OFFLINE_RENDER_BACKEND_UNAVAILABLE` | Backend not prepared |
| `OFFLINE_RENDER_PLUGIN_UNAVAILABLE` | Sample/plugin assignment missing |
| `OFFLINE_RENDER_FORMAT_UNSUPPORTED` | Output format/bit depth rejected |
| `OFFLINE_RENDER_OUTPUT_INVALID` | Buffer validation failed |
| `OFFLINE_RENDER_CANCELLED` | User/system cancellation |
| `OFFLINE_RENDER_CLIPPING` | Samples at or above clip threshold |
| `OFFLINE_RENDER_TAIL_TIMEOUT` | Tail capped at maximum |
| `OFFLINE_RENDER_WRITE_FAILED` | File write validation failed |
| `OFFLINE_RENDER_NONDETERMINISTIC` | Repeat render mismatch |
| `OFFLINE_RENDER_LATENCY_RECORDED` | Latency compensation applied |

## Gate tests

`src/lib/playback/__tests__/phase68OfflineAudioRendering.test.ts`

Regression: Phase 6.1–6.7 playback and plugin-host segment gates.
