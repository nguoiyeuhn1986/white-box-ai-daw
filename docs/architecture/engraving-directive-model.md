# Engraving Directive Model

**Status:** Phase 3J complete (3J.10 integration gate).
**Module:** `src/lib/engravingLayoutEditing/`
**Surface:** `src/lib/fullScoreLayout/`
**Companion:** `docs/architecture/score-layout-formatting-overrides.md`
**Gates:**
- `phase3j1CanonicalEngravingDirectiveModel.test.ts`
- `phase3j2SystemPageBreakDirectives.test.ts`
- `phase3j3StaffVisibilityHideEmptyPolicies.test.ts`
- `phase3j4VerticalSpacingOverrides.test.ts`
- `phase3j5MeasureWidthHorizontalSpacing.test.ts`
- `phase3j6StaffGroupBarlineOverrides.test.ts`
- `phase3j7MultimeasureRestPartLayout.test.ts`
- `phase3j8PageTemplatesMarginsHeaders.test.ts`
- `phase3j9LayoutSurfaceActivation.test.ts`
- `phase3j10ScoreLayoutFormattingIntegrationGate.test.ts`

---

## Musical content vs directives vs geometry

| Layer | Owner | Examples |
|-------|--------|----------|
| Musical data | `OrchestralScoreDocument` notes, measures, `scoreEvents`, topology | Pitches, meter, key, relations |
| Engraving directives | Layout profiles + directive collection | Breaks, keep-together, visibility, hide-empty |
| Derived geometry | Renderer / planners (ephemeral) | Page index, system index, SVG bounds, pixel coordinates |

Directives never store copied notes, measures, or score events. Renderer converts canonical units to pixels locally and must not persist those pixels.

---

## Layout profile ownership

- Opaque stable `LayoutProfileId` (survives rename/reorder).
- Kinds: `fullScore` | `part` | `custom`.
- Part profiles reference a **project instrument id**, not a copied part document.
- Full Score and Current Part may resolve different enabled profiles over the same musical content.
- Breaks and visibility are **profile-scoped** â€” a Full Score directive does not apply to a part profile.

---

## System / page breaks (3J.2)

Commands: `ADD_SYSTEM_BREAK_V1` / `REMOVE_SYSTEM_BREAK_V1` / `ADD_PAGE_BREAK_V1` / `REMOVE_PAGE_BREAK_V1`

Anchor: `{ measureId, edge: "before" | "after" }` â€” never page/system index.

- System break forces a new engraved system at the boundary (Page + Continuous).
- Page break implies a system boundary; Continuous preserves a semantic gap without inventing a canonical page object.
- Duplicate same-kind breaks at the same boundary reject (`ENGRAVING_BREAK_DUPLICATE`).
- Break after the last measure rejects (`ENGRAVING_BREAK_END_OF_SCORE_UNSUPPORTED`).
- Materialization: `resolveBreakFlagsForProfile` / `materializeMeasureBreakFlags` â†’ measure `systemBreakBefore` / `pageBreakBefore` for existing planners.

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

## Staff visibility / hide-empty (3J.3)

Commands:
- `SET_STAFF_VISIBILITY_OVERRIDE_V1` / `REMOVE_STAFF_VISIBILITY_OVERRIDE_V1`
- `SET_HIDE_EMPTY_STAVES_POLICY_V1`
- `SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1` / `REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1`

**Not** Phase 3H project-instrument visibility (`SET_INSTRUMENT_VISIBILITY_V1`). Topology visibility controls project participation; 3J.3 controls whether a valid staff is engraved for a profile/range.

### Overrides

- `visibility: forceShow | forceHide | automatic`
- Range: `entireScore` or measure range
- Hiding never deletes staff or content
- `forceHide` on populated staff requires `populatedHidePolicy: "allowHidePopulated"` or rejects (`ENGRAVING_VISIBILITY_POPULATED_HIDE_REJECTED`)
- Piano/Harp upper/lower remain independently addressable for explicit forceShow/forceHide
- Current Part primary staff cannot be force-hidden (`ENGRAVING_PRIMARY_PART_STAFF_HIDE_REJECTED`)

### Semantic emptiness

`resolveStaffSemanticEmptiness` â€” pure; notes/rests, dynamics/expression/performance marks, clefs, staff-local meter context, annotations, divisi, instrument-change labels, optional rehearsal/system context. Never glyph counts / VexFlow / DOM.

### Hide-empty policy

```
mode: off | system | page
preserveFirstSystem: allStaves | namedStaves | automatic
preserveFamilies?: string[]
minimumVisibleStavesPerFamily?: number
showWhenContextEventPresent: boolean
```

- System mode resolves per engraved system unit
- Page mode resolves across page unit measures
- **Continuous fallback:** when `scrollMode === "continuous"` and policy mode is `page`, treat as `system` deterministically (no canonical page object)
- Multi-staff instruments: automatic hide-empty keeps paired siblings when any sibling is populated; explicit forceHide/forceShow still address one staff id
- Connectors / staff labels recompute from visible membership via `resolveConnectorMembership` / `resolveStaffLabelMembership`

Document-global `layoutSettings.hideEmptyStaves` in `visibleStaffResolver.ts` remains unchanged.

---

## Vertical spacing (3J.4)

Commands:
- `SET_VERTICAL_SPACING_OVERRIDE_V1` / `REMOVE_VERTICAL_SPACING_OVERRIDE_V1`
- `SET_SYSTEM_SPACING_POLICY_V1`
- `SET_FAMILY_SPACING_OVERRIDE_V1`

Semantic targets only (stable IDs â€” never system index or y):
`afterStaff` | `beforeStaff` | `betweenStaves` | `afterFamily` | `betweenSystems` | `firstSystemTop` | `finalSystemBottom`

- Staff/family gaps: **staff-space** units
- System/page spacing: staff-space or **millimeter**
- Modes: `set` | `add`
- Collision: `strict` (reject below safe minimum) or `minimumSafe` (clamp)
- Precedence: pair override â†’ staff/family override â†’ system policy â†’ canonical defaults
- Hidden staves are omitted from the visible sequence â€” no phantom gaps
- Packing helpers recompute page count / continuous extent from semantic heights; they never persist y-coordinates or mutate notes/topology

---

## Measure width / horizontal spacing (3J.5)

Commands:
- `SET_MEASURE_WIDTH_OVERRIDE_V1` / `REMOVE_MEASURE_WIDTH_OVERRIDE_V1`
- `SET_HORIZONTAL_SPACING_POLICY_V1`
- `SET_MEASURE_RANGE_SPACING_OVERRIDE_V1`

Measure width policies: `automatic` | `minimum` | `preferred` | `fixed` (overflow `reject` | `expandToFit`) | `scale`

- Targets use stable `MeasureId` (never measure index)
- Width never changes duration or Rational note positions
- Fixed width never clips: `reject` fails below safe minimum; `expandToFit` may exceed requested width
- Precedence: measure override â†’ measure-range override â†’ horizontal policy â†’ automatic
- Automatic width derives from rhythmic density, accidentals, clef/key/meter, dynamics/text, annotations
- System packing helpers respect 3J.2 breaks and keep-together; may change system/page membership and signal cross-system relation fragment rebuild
- Never persist absolute x-coordinates

---

## Staff group / barline overrides (3J.6)

Commands:
- `SET_STAFF_GROUP_OVERRIDE_V1` / `UPDATE_STAFF_GROUP_OVERRIDE_V1` / `REMOVE_STAFF_GROUP_OVERRIDE_V1`
- `SET_BARLINE_OVERRIDE_V1` / `REMOVE_BARLINE_OVERRIDE_V1`

**Not** Phase 3H topology. Groups are visual connectors only â€” they never move a staff to another instrument or reorder staves.

- Connectors: `none` | `bracket` | `brace` | `subBracket`
- Barline policy on groups: `independent` | `connectMembers` | `connectThroughFamily`
- Members must exist, be unique, and be contiguous in resolved score order
- Incompatible overlapping groups reject
- Hidden members: connector resolves across survivors; single survivor suppresses bracket/brace while the directive remains canonical
- Barline modes include connection and `breakBefore` / `breakAfter` â€” never SVG geometry; never changes repeat/navigation score events
- Precedence: profile group override â†’ barline override â†’ Phase 3H topology defaults â†’ family defaults

---

## Multimeasure rests / part layout (3J.7)

Commands:
- `SET_MULTIMEASURE_REST_POLICY_V1`
- `SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1` / `REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1`
- `SET_PART_LAYOUT_DIRECTIVE_V1` / `REMOVE_PART_LAYOUT_DIRECTIVE_V1`

A multimeasure rest is a **derived engraving representation** for consecutive
semantically empty measures on a layout profile/part. It is never a sequence of
new canonical rest notes and never changes measure topology.

### Policy

```
enabled, minimumMeasureCount,
splitAt: { rehearsalMarks, tempoChanges, keyChanges, meterChanges,
           navigationMarks, instrumentChanges, systemBreaks, pageBreaks },
showCount, countStyle: number | range
```

`splitAt` is a set of independent booleans (not a single exclusive enum).

- Full Score: MMR **disabled by default** unless the profile policy enables it.
- Part profiles may enable independently via policy and/or
  `partLayoutDirective.enableMultimeasureRests`.

### Emptiness / barriers

`resolveMultimeasureRestsForProfile` uses semantic content (notes/rests, clefs,
dynamics/expression/performance marks, annotations, local meter context, divisi,
instrument changes) â€” never glyph counts. Policy `splitAt` barriers split groups
without inventing rests.

### Range overrides

- `forceSplit` / `preventCombine`
- `forceCombine` only when semantically safe; otherwise
  `ENGRAVING_MMR_UNSAFE_COMBINE_REJECTED`
- `customDisplayedCount` only when equal to the truthful measure count

### Part-specific directives

Presentation flags only (part-only breaks/visibility/spacing/measure-width/MMR,
cue-space reservation when cues already exist). Never copy notes/events/topology
into the layout profile.

---

## Page templates / margins / headers (3J.8)

Commands:
- `SET_PAGE_TEMPLATE_V1`
- `SET_PAGE_SIZE_V1` / `SET_PAGE_ORIENTATION_V1`
- `SET_PAGE_MARGINS_V1`
- `SET_HEADER_FOOTER_TEMPLATE_V1` / `REMOVE_HEADER_FOOTER_TEMPLATE_V1`
- `ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1`

Physical page settings use **millimeters**. Templates live on
`NotationHistorySnapshot.pageTemplates`; profiles reference them by stable
`pageTemplateId`. Renderer converts mm â†’ pixels locally â€” never persisted.

### Page template

```
pageSize: A4 | Letter | Legal | A3 | { type: "custom", widthMm, heightMm }
orientation: portrait | landscape
margins: { topMm, rightMm, bottomMm, leftMm, bindingMm? }
mirrorMargins: boolean
firstPagePolicy?: { titleBlockOnFirstMusicPage, dedicatedTitlePage?,
  firstPageMargins?, firstSystemOffsetMm?, suppressFirstPageHeader?,
  pageNumberingStart? }
```

- Invalid / negative margins reject (`ENGRAVING_PAGE_MARGINS_INVALID`)
- Non-positive content area rejects (`ENGRAVING_PAGE_CONTENT_AREA_NON_POSITIVE`)
- Template ID remains stable across size/orientation/margin updates
- Continuous mode ignores physical page division but may use content width
- No PDF objects or print-driver settings

### Header / footer

Safe plain-text slots with approved `{{token}}` placeholders:
`scoreTitle`, `subtitle`, `composer`, `arranger`, `lyricist`, `projectName`,
`partName`, `instrumentName`, `pageNumber`, `pageCount`, `copyright`,
`currentDate` (render/export-time only), `custom.<key>`.

Areas: first/left/right × header/footer. Unknown tokens reject (or placeholder
under policy). HTML/script/CSS/SVG/paths reject. Evaluated page numbers are
never persisted onto the template.

Part profiles may assign a different template (different margins/headers) without
copying canonical score metadata.

---

## History / ChangeSet / Surface (3J.9)

- Directives stored on `NotationHistorySnapshot.engravingDirectives` (+ `layoutProfiles` + `pageTemplates`).
- Layout ChangeSets mark packing / vertical / horizontal flags; never note mutations or page/system indices.
- Undo/Redo restores exact directive IDs, template IDs, and anchors.
- Cache keys hash profile + directive revision + policies + content/topology revisions (not object identity alone).
- Semantic invalidation only (breaks → packing; visibility → topology; selection-only → empty).
- Persist profiles/directives/templates; migrate legacy margins; never persist pixels/SVG/page indices/cache.
- Surface allowlist: exact `ENGRAVING_COMMAND_TYPES` via `FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST` (no prefix matching).
- UI: Layout/Format menu → layout-profile resolution → command bus → EditTransaction (no direct Zustand layout mutation).
- Pixel drag deltas convert to staff-space/mm before persistence; one completed drag = one history entry.

---

## Canonical units (3J.1)

- `staffSpace` / `millimeter`; pixels forbidden.

---

## Phase 3J exclusions

- PDF generation / extracted part files (deferred — Phase 3K+)
- Raw geometry editing / direct Zustand layout mutation
