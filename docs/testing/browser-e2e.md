# Browser E2E foundation

Phase 16.6 uses Playwright with the repository's npm lockfile. Install the
browser once with `npx playwright install chromium`, then run `npm run test:e2e`
against the development server. Build first and run `npm run test:e2e:prod` to
verify the production `next start` server. Tests wait for
`data-application-ready`, `data-renderer-ready`, and
`[data-system-svg-host] svg`; traces and screenshots are retained only when a
test fails.
Visual regression baselines live beside the matrix spec under
`tests/e2e/phase167VisualRegressionMatrix.spec.ts-snapshots/`; update them
intentionally with `npx playwright test tests/e2e/phase167VisualRegressionMatrix.spec.ts --update-snapshots`.
Playwright keeps exact `-win32` and `-linux` baselines via its central
`{platform}` snapshot token. Generate Linux baselines only with the manual
`generate-linux-visual-baselines` workflow; normal E2E runs only compare them.
Export/playback E2E uses real browser downloads and transport controls; run it
with `npx playwright test tests/e2e/phase168ExportPlayback.spec.ts`.
