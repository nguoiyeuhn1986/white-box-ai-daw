# Engraving Directive Model

**Status:** Phase 3J.2 complete (system/page breaks + keep-together).
**Module:** `src/lib/engravingLayoutEditing/`
**Gates:**
- `phase3j1CanonicalEngravingDirectiveModel.test.ts`
- `phase3j2SystemPageBreakDirectives.test.ts`

---

## Musical content vs directives vs geometry

| Layer | Owner | Examples |
|-------|--------|----------|
| Musical data | `OrchestralScoreDocument` notes, measures, `scoreEvents`, topology | Pitches, meter, key, relations |
| Engraving directives | Layout profiles + directive collection | Breaks, keep-together, (later) spacing/visibility |
| Derived geometry | Renderer / planners (ephemeral) | Page index, system index, SVG bounds, pixel coordinates |

Directives never store copied notes, measures, or score events. Renderer converts canonical units to pixels locally and must not persist those pixels.

---

## Layout profile ownership

- Opaque stable `LayoutProfileId` (survives rename/reorder).
- Kinds: `fullScore` | `part` | `custom`.
- Part profiles reference a **project instrument id**, not a copied part document.
- Full Score and Current Part may resolve different enabled profiles over the same musical content.
- Breaks are **profile-scoped** — a Full Score break does not apply to a part profile.

---

## System / page breaks (3J.2)

Commands: `ADD_SYSTEM_BREAK_V1` / `REMOVE_SYSTEM_BREAK_V1` / `ADD_PAGE_BREAK_V1` / `REMOVE_PAGE_BREAK_V1`

Anchor: `{ measureId, edge: "before" | "after" }` — never page/system index.

- System break forces a new engraved system at the boundary (Page + Continuous).
- Page break implies a system boundary; Continuous preserves a semantic gap without inventing a canonical page object.
- Duplicate same-kind breaks at the same boundary reject (`ENGRAVING_BREAK_DUPLICATE`).
- Break after the last measure rejects (`ENGRAVING_BREAK_END_OF_SCORE_UNSUPPORTED`).
- Materialization: `resolveBreakFlagsForProfile` / `materializeMeasureBreakFlags` → measure `systemBreakBefore` / `pageBreakBefore` for existing planners.

### Precedence

1. page break
2. system break
3. required keep-together
4. preferred keep-together
5. automatic packing

---

## Keep measures together (3J.2)

Commands: `SET_KEEP_MEASURES_TOGETHER_V1` / `REMOVE_KEEP_MEASURES_TOGETHER_V1`

- `strength: "required" | "preferred"`
- Required groups cannot be split; oversized required groups reject safely.
- Preferred groups may break when capacity requires it.
- Reversed / non-contiguous ranges reject; overlapping required groups reject.
- Structural insert/delete/split/join remaps via `remapEngravingDirectivesAfterStructuralEdit` (deleted anchors cleaned up).

---

## History / ChangeSet

- Directives stored on `NotationHistorySnapshot.engravingDirectives` (+ `layoutProfiles`).
- ChangeSet marks packing / continuous / viewport-revalidation flags; never note mutations or page/system indices.
- Undo/Redo restores exact directive IDs and anchors.

---

## Canonical units (3J.1)

- `staffSpace` / `millimeter`; pixels forbidden.

---

## Phase 3J exclusions

- Staff visibility / hide-empty / vertical–horizontal spacing (3J.3+)
- React UI / Inspector / Full Score surface allowlist activation for layout commands
- Persistence migration of legacy measure break flags into profiles
- Phase 3J.3+
