# Score Layout, Formatting, and Engraving Overrides

**Status:** Phase 3J complete (3J.10 integration gate).
**Domain:** `src/lib/engravingLayoutEditing/`
**Surface:** `src/lib/fullScoreLayout/`
**Gate:** `phase3j10ScoreLayoutFormattingIntegrationGate.test.ts`

---

## Content / directive / geometry separation

| Layer | Owner | Persisted? |
|-------|--------|------------|
| Musical content | Notes, measures, `scoreEvents`, instrument topology | Yes |
| Engraving directives | Layout profiles + directive collection | Yes |
| Rendered geometry | Page/system plans, SVG, pixels, hitboxes | No |

Profiles and directives reference musical identity only. They never copy notes,
events, or measures. Renderers convert staff-space / millimeter units to pixels
locally and must not persist those pixels.

---

## Layout profiles

- Stable opaque `LayoutProfileId` (survives rename/reorder).
- Kinds: `fullScore` | `part` | `custom`.
- Full Score profiles target the shared canonical document.
- Part profiles target a **project instrument id** (not a copied part score).
- Directives are profile-scoped — Full Score and Current Part do not leak unless
  explicitly shared.

---

## Break directives

- System / page breaks use stable measure-boundary anchors (`measureId` + edge).
- Never page/system index as identity.
- Page break implies a system boundary.
- Continuous view respects the same semantic boundary (gap), without persisting
  page objects.
- Keep-together: `required` | `preferred`; precedence:
  page < system < required keep < preferred keep < automatic.
- Structural insert/delete remaps anchors; does not remint IDs on Undo/Redo.

---

## Visibility and hide-empty

- Force-show / force-hide / automatic overrides.
- Populated-staff hide rejected unless explicit allow policy.
- Hide-empty modes: system / page; first-system and family preservation.
- Emptiness is **semantic** (notes/events/marks), not glyph count.
- Visibility never deletes canonical staff topology.
- Piano/Harp staves resolve independently; Current Part primary staff protected.

---

## Vertical / horizontal spacing

- Vertical: staff-pair, family, system gaps in **staff-space** (or mm where
  physical).
- Collision-safe minimum / strict rejection; hidden staves create no phantom gaps.
- Horizontal: minimum / preferred / fixed / scale measure widths; range overrides;
  automatic fallback from content hints.
- Breaks and keep-together remain authoritative over packing.
- Measure width does not alter rational note positions or musical duration.
- No absolute x/y persistence.

---

## Staff groups and barlines

- Bracket / brace / sub-bracket overrides; non-contiguous and overlap rejected.
- Connected / independent barline policies; repeat navigation semantics unchanged.
- Hidden members shrink effective connector membership.
- Ownership and score order fingerprints unchanged.

---

## Multimeasure rests

- Derived packing only — no canonical rest notes, no measure deletion.
- Full Score default: disabled. Part profiles may enable independently.
- Barriers: rehearsal, tempo, key/meter, instrument change, annotations/marks,
  breaks.
- Safe force-combine; unsafe force-combine rejected.

---

## Page templates and text tokens

- A4 / Letter / A3 / custom sizes; portrait / landscape.
- Margins validated; mirrored and binding margins supported.
- Header/footer plain text + approved `{{token}}` placeholders only.
- `pageNumber` / `pageCount` evaluated at render time — never persisted as
  evaluated values.
- Unknown tokens and HTML/script rejected.
- No PDF / extracted-part export in Phase 3J.

---

## History / cache / persistence

- One EditTransaction → one history entry → one EditRevision per mutation.
- Undo/Redo restores exact profile and directive IDs (no remint, no index
  re-resolution).
- Cache keys hash profile, directive collection, policies, content/topology
  revisions — not object identity alone.
- Semantic invalidation only (breaks → packing; visibility → topology;
  selection-only → empty).
- Persist profiles / directives / templates; migrate legacy margins idempotently;
  no duplicate IDs; never pixels/SVG/DOM/page indices/cache entries.

---

## Full Score and Current Part isolation

- Full Score resolves its selected layout profile.
- Current Part resolves a profile for its project instrument — no musical copy.
- Surface switch re-resolves profile; removed instrument cleans up part profiles.
- UI: Layout menu → profile resolution → surface policy → command bus →
  EditTransaction (no direct Zustand layout mutation).

---

## Deferred (3K+)

- PDF generation / extracted part files
- Freeform raw geometry editing
- Direct Zustand layout mutation
