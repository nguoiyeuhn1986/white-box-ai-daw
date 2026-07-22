# Phase 7.6 — Publication Preflight

## Purpose

Phase 7.6 provides deterministic preflight for full-score and extracted-part
export before PDF or publication output. Preflight may recommend export-only
repairs; it never mutates canonical score content, layout directives, or edit
history.

## Report contract

```typescript
type PublicationPreflightReport = {
  snapshotId: ExportSnapshotId;
  scope: ScoreExportScope;
  status: "ready" | "warnings" | "blocked";
  pageReports: PublicationPagePreflight[];
  issues: PublicationPreflightIssue[];
  suggestions: PublicationRepairSuggestion[];
  diagnostics: ExportDiagnostic[];
};
```

`status` derives from issue severity:

- `blocking` → `blocked`
- `warning` → `warnings`
- `info` only → `ready`

## Check categories

| Category | Examples |
|----------|----------|
| Page geometry | Invalid dimensions/margins, binding conflict, empty pages |
| System layout | Overflow, spacing, orphan systems, break conflicts |
| Staff layout | Collisions, brace spans, implausible part staff size |
| Notation | Clipped text, unresolved fonts, glyph overflow |
| Part preparation | Page-turn quality, cues, MMR barriers, part headers |
| Metadata | Missing title/composer when policy requires |

## Page-turn analysis

Part page-turn quality is derived from musical time (measure/beat ranges), not
playback runtime:

- silence before/after the turn
- sustained notes and pedal/ottava spans crossing the boundary
- cue and instrument-change proximity

Classifications: `safe`, `acceptable`, `risky`, `impossible`.

## Export-only repairs

Repair suggestions create explicit `ExportLayoutVariant` objects:

- insert/move export-only page breaks
- adjust export-only system spacing within bounds
- select alternate part layout profile or larger page template
- move page turn to a safer measure

All repairs set `mutatesCanonicalLayout: false` and preserve the original
snapshot fingerprint.

## Print specification

`buildPrintSpecification()` describes duplex/simplex, binding side, page order,
blank-page policy, crop/bleed, and scale policy without invoking an OS print
dialog.

## Module layout

| Module | Role |
|--------|------|
| `types.ts` | Report, issue, suggestion, and policy contracts |
| `preflightContext.ts` | PDF projection layout context |
| `checks.ts` | Preflight checks and repair suggestions |
| `analyzePageTurns.ts` | Part page-turn quality from musical time |
| `printSpecification.ts` | Deterministic print spec builder |
| `exportLayoutVariant.ts` | Immutable export-layout variants |
| `runPublicationPreflight.ts` | Orchestrator |

## Gate tests

`src/lib/export/publicationPreflight/__tests__/phase76PublicationPreflightGate.test.ts`

Regression: Phase 7.1–7.6 export segment gates.
