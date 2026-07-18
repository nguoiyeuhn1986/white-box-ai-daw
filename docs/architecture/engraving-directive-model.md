# Engraving Directive Model

**Status:** Phase 3J.1 complete (canonical model / contracts only).
**Module:** `src/lib/engravingLayoutEditing/`
**Gate:** `phase3j1CanonicalEngravingDirectiveModel.test.ts`

---

## Musical content vs directives vs geometry

| Layer | Owner | Examples |
|-------|--------|----------|
| Musical data | `OrchestralScoreDocument` notes, measures, `scoreEvents`, topology | Pitches, meter, key, relations |
| Engraving directives | Layout profiles + directive collection | Breaks, spacing overrides, visibility, page margins |
| Derived geometry | Renderer / planners (ephemeral) | Page index, system index, SVG bounds, pixel coordinates |

Directives never store copied notes, measures, or score events. Renderer converts canonical units to pixels locally and must not persist those pixels.

---

## Layout profile ownership

- Opaque stable `LayoutProfileId` (survives rename/reorder).
- Kinds: `fullScore` | `part` | `custom`.
- Part profiles reference a **project instrument id**, not a copied part document.
- Full Score and Current Part may resolve different enabled profiles over the same musical content.
- No layout profile IDs existed before 3J.1; legacy `layoutSettings` remain document-global until later migration segments.

---

## Directive scopes

Shared envelope: `{ id, layoutProfileId, enabled, family, scope }`.

Scopes: `document` · `measure` · `measureRange` · `instrument` · `staff` · `family`.

Families (contracts only in 3J.1): system/page break, keep-together, staff visibility, hide-empty policy, vertical/horizontal spacing, measure width, staff-group/barline overrides, multimeasure rest policy, page template, header/footer.

---

## Canonical units

- `staffSpace` — staff-relative score spacing.
- `millimeter` — physical page margins / paper geometry.
- **Pixels forbidden** in canonical directives (`ENGRAVING_PIXEL_UNIT_FORBIDDEN`).
- Values must be finite and range-validated.

---

## Stable identity

- `LayoutProfileId` / `EngravingDirectiveId` minted via `EditingIdFactory`.
- Identity is never array index.
- ChangeSet lists created/updated/removed directive IDs and affected profile / measure / instrument / staff / family IDs, plus packing/spacing/header/part-layout flags — never page/system indices or SVG/cache refs.

---

## Forbidden persisted geometry

Do not persist: page index, system index, SVG/DOM bounds, pixel coordinates, render-cache object references, VexFlow objects.

---

## Audit notes (baseline)

- Spacing/packing currently use hard-coded `ORCHESTRAL_*` / `CONTINUOUS_*` constants; `layoutSettings.staffSpacing` / `systemSpacing` are stored but largely unused in engraving math.
- Hide-empty staves is document-global (`layoutSettings.hideEmptyStaves`).
- No prior Full Score / Current Part layout profile IDs.
- System render cache keys should later incorporate a directive revision (not wired in 3J.1).

---

## Phase 3J exclusions (3J.1)

- System/page break behavior and packing integration
- React UI / Inspector wiring
- Persistence migration of legacy `layoutSettings` into profiles
- Cache-key directive revision wiring
- Phase 3J.2+
