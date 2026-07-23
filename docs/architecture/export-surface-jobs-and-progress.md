# Export Surface, Jobs, and Progress

Phase 7.9 exposes a safe export workflow through the Export Center and a runtime-only export job executor.

## Export Center workflow

1. Select format (MusicXML, compressed MusicXML, MIDI, PDF, publication package).
2. Select Full Score, current part, part set, or measure range.
3. Configure format options and metadata overrides.
4. Run publication preflight for PDF and package exports.
5. Review warnings and blockers in the diagnostics panel.
6. Select destination (memory or browser download in the current surface).
7. Start export through `ExportJobExecutor`.
8. View semantic progress (`snapshotting`, `projecting`, `validating`, `serializing`, `writing`).
9. Open or reveal completed artifacts where the destination supports it.

The UI lives in `src/components/ExportCenter.tsx` and `ExportCenterPanel.tsx`. Store state is runtime-only in `src/lib/exportCenter/`.

## Runtime job model

Jobs are defined in `src/lib/export/jobs/types.ts`:

- Status stages: `queued → snapshotting → projecting → validating → serializing → writing → completed | cancelled | failed`
- Progress reports semantic units (for example `8/30 pdfs serialized`) rather than fabricated percentages.
- Jobs never enter canonical score persistence or edit history.

## Executor boundary

`ExportJobExecutor` (`src/lib/export/jobs/exportJobExecutor.ts`) provides:

- `submit`, `cancel`, `retry`, `getSnapshot`, `subscribe`
- Bounded concurrency and FIFO queue ordering
- Cancellation tokens propagated into part-publication batches
- Incomplete artifact cleanup through `createExportArtifactCleanupRegistry`

Heavy work runs in `runExportJobPipeline` using existing Phase 7.1–7.8 export modules. React components and `useMusicStore` only build frozen `ExportDocumentInput` values and dispatch requests.

## Immutable snapshot policy

Each job binds to the `expectedRevision` and immutable `CanonicalExportSnapshot` built at submission time.

- Queued jobs with stale revisions are rejected unless an explicit rebuild policy is enabled.
- Active jobs continue from their bound snapshot; they do not mix revisions mid-flight.
- The Export Center displays source revision alongside job progress.

## Concurrency and cancellation

- Default concurrency: 2 active jobs, queue capacity 16.
- Duplicate execution for the same job ID is prevented.
- Retry is explicit through `executor.retry`; there is no automatic infinite retry.
- Cancellation stops queued work immediately and requests in-flight pipelines and writers to abort; incomplete memory artifacts are cleaned up.

## File-writer boundary

Serialized bytes are written through `createPublicationFileWriter` with `memory` or `browserDownload` destinations. Serializers and archive assembly remain in `src/lib/export/`.

## Full Score / Current Part policies

`resolveExportScopeForSurface` enforces:

- Full Score: full score, part set, range, and publication package exports.
- Current Part: active part MusicXML/MIDI/PDF only; part-set and publication package exports require switching to Full Score surface.

## Persistence boundary

Persisted in `localStorage` (`white-box-export-preferences-v1`):

- Last format and surface mode
- Pitch display and warning confirmation preference
- Safe directory reference token

Not persisted:

- Active jobs, cancellation tokens, file handles, temporary bytes, worker handles, progress state, or absolute paths inside portable score content.

## Gate

`src/lib/export/__tests__/phase79ExportSurfaceGate.test.ts`

Regression: Phase 7.1–7.10 export segment and integration gates.
