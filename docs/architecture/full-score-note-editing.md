# Full Score Note Editing Foundation

**Status:** Phase 3D.6 — multi-staff / multi-instrument edit transactions (headless).
**Modules:** Full Score command handlers + `src/lib/fullScoreEditing/` planner (`planFullScoreMultiScopeEdit`, `executeFullScoreMultiScopeEdit`)
**Non-goals:** No Full Score UI, no allowlist expansion (until 3D.7), no generic arbitrary-state mutation command, no Phase 3D.7.

Full Score surface allowlist remains exactly:

- `INSERT_FULL_SCORE_NOTE_V1`
- `INSERT_FULL_SCORE_CHORD_V1`

---

## Multi-instrument transactions (3D.6)

One user action → one `EditTransaction` of existing versioned commands.

Supported operations:

- delete / repitch / duration / time-move (one command per instrument group)
- staff / voice reassignment (grouped by instrument; instrument-specific targets)

Planner rules:

- Deterministic instrument grouping (`mutationTarget.instrumentIds` order)
- Duplicate note IDs / stale selection / ambiguous staff|voice mapping reject before dispatch
- `expectedRevision` stamped once on the transaction
- Atomic apply-or-rollback via Phase 3A; one history entry; one revision increment
- Merged ChangeSet + precise invalidation when mapping is reliable; otherwise conservative fallback (`MULTI_EDIT_INVALIDATION_FALLBACK`)

Diagnostics: `MULTI_EDIT_*`.

---

## Prerequisites for Phase 3D.7

- Surface enablement / allowlist decisions for Full Score mutation commands
- Keep non-allowlisted Full Score mutations rejected on `surface: "fullScore"` until then
