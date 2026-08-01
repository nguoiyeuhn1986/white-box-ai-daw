# White Box AI DAW

White Box is a browser-based orchestration and notation workstation. It turns
canonical musical score data into an interactive Full Score/Current Part
editing surface, playback projections, and deterministic publication exports.

## Architecture

The canonical `ScoreDocument` is the only musical source of truth. Renderer
projections, Full Score selection/caret state, playback state, export jobs,
diagnostics, and UI capabilities are ephemeral and never become musical
history or serialized score data. The production Full Score uses the
orchestral VexFlow renderer; Current Part uses the legacy part renderer.

## Setup

Requirements: Node.js 20+, npm, and (for browser E2E) Playwright Chromium.

```bash
npm ci
npx playwright install chromium
```

## Development

```bash
npm run dev
```

Open <http://localhost:3000>. `npm run build && npm run start` runs the
production server locally.

## Tests and quality gates

```bash
npm run lint
npx tsc --noEmit
npm test
npm run build
```

Focused Vitest suites live beside their subsystem. Existing lint warnings are
tracked in `docs/testing/warning-baseline.md`; new warnings are not accepted.

## Browser E2E

```bash
npm run test:e2e
npm run build
npm run test:e2e:prod
```

Playwright waits for explicit application/renderer readiness markers. Failure
traces and screenshots are retained only on failure. Visual snapshots can be
updated intentionally with the command documented in
`docs/testing/browser-e2e.md`.

## Renderer behavior

Full Score routing is global-capability based and independent of
`activeInstrument` or persisted renderer flags. Empty valid scores remain
eligible. Ineligible documents show a diagnostic recovery surface with an
explicit Current Part action. Renderer geometry is finite-bounded.

## Export and playback verification

Export Center starts immutable export snapshots and produces real browser
downloads for MusicXML, Standard MIDI, and PDF. Playback controls operate on a
projection of the visible score and do not mutate the canonical document,
revision, or undo/redo history. Browser checks validate downloaded headers and
basic structure.

## Troubleshooting

- If Playwright reports a missing browser, run `npx playwright install chromium`.
- If E2E startup is busy, stop the existing Next process and rerun the command.
- If an export is blocked, inspect the Export Center diagnostics and acknowledge
  warnings before retrying.
- If Full Score is ineligible, use the recovery surface to switch to Current
  Part and inspect the concrete eligibility reason.
