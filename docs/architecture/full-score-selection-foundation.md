# Full Score Selection Foundation

**Status:** Phase 3B complete (3B.1–3B.8) — read-only selection, caret, overlay, and command-target preparation.
**Module:** `src/lib/fullScoreInteraction/`
**Non-goals (Phase 3B):** No Full Score note input, delete, repitch, paste, relation/expressive/performance mutation, history, or `EditRevision`. No Phase 3C.

---

## Ownership

| Concern | Owner | Persistence |
|---|---|---|
| Selection | Ephemeral `fullScoreInteractionStore` | Never written to score document / localStorage |
| Caret | Same store | Never persisted |
| Current Part selection | `useMusicStore` | Independent; never copied into Full Score |

Selection and caret carry `systemId` + multi-staff context. Local `revision` is selection-only — not `EditRevision`.

---

## Hit-test index lifecycle

1. Renderer paints a mounted system → emits plain `FullScorePaintGeometryRecord`s.
2. `buildFullScoreSystemHitIndex` builds `Rect` + semantic IDs (no DOM / VexFlow).
3. Mounted indexes merge by `systemId` (replace, never append).
4. Layout revision includes `zoom` + `viewMode`; stale geometry is discarded without touching engraving cache keys.
5. Continuous unmount removes that system's hit index only — semantic selection remains.
6. Remount restores geometry for overlays / hit testing.

Priority: `note` → `chord` → `staff` → `measure` → `system`.

---

## Overlay / cache separation

- Overlay SVG is a sibling under the CSS zoom wrapper — never embedded in cached `svgMarkup`.
- `resolveFullScoreSelectionOverlay` uses semantic selection + mounted hits only.
- `pointer-events: none`; no editing handles.
- Selection/caret changes do **not** change system content hashes or clear the shared system cache.

---

## Virtualization

- Offscreen systems: semantic selection retained; no geometry until remount.
- Prefetch/mount must not duplicate overlay keys.
- Scroll anchors stay musical (`systemId` / `measureId`), not pixel offsets.

---

## Read-only policy

- Command bus: `surface === "fullScore"` or `readOnly` → `EDIT_SURFACE_READ_ONLY` **before** handler validate/execute.
- Keyboard mutation shortcuts (delete, paste, note input, pitch, staff/voice/relations) are blocked with restrained status feedback (cooldown; no held-key spam).
- Inspector: display only when `layoutMode === "full"`; commits blocked.
- Mutation toolbar remains disabled.

---

## Semantic command-target projection

`deriveFullScoreCommandTarget(selection, caret)` → sorted unique `instrumentIds` / `staffIds` / `measureIds` / `noteIds`, optional `range` / `caret`.

Pure Phase 3C payload: no SVG, viewport coords, React events, or store references. Does **not** dispatch.

---

## Phase 3C prerequisites

- Full Score note input / editing command handlers
- Map `FullScoreCommandTarget` into command envelopes
- History + `EditRevision` + invalidation for Full Score mutations
- Keep Current Part and Full Score selection stores independent

Until then, Full Score stays inspect/navigate-only.
