# Full Score Notation Mark Editing

**Status:** Phase 3G complete (3G.10 integration gate).  
**Scope:** Relations, expressive marks, and performance marks on Full Score — reuse of canonical Part helpers, shared selection, exact command allowlisting, history/ID stability, cache invalidation, and Part↔Full synchronization.

**Modules:**
- `src/lib/notationSelection/` — unified canonical selection + hit priority
- `src/lib/fullScoreRelation/` … `fullScoreArpeggioGlissando/` — Full Score ViaStore + policy
- `src/lib/fullScoreMultiScopeMarks/` — atomic multi-staff / multi-instrument batches
- `src/lib/fullScoreMarkEditing/` — allowlist helpers + surface activation + integration gates
- `src/lib/editing/commandBus/fullScore*Commands.ts` — pure handlers
- `src/lib/editing/commandBus/fullScore*Adapter.ts` — EditTransaction + history boundary
- UI: context menu (`FullScoreMarkMenuSection`), Inspector field gates, scoped shortcuts

---

## Canonical metadata reuse

Full Score and Current Part share one engraving metadata model:

- Ties / slurs / tuplets / beams live on the shared document / history snapshot
- Expressive marks (`articulations`, `dynamics`, `hairpins`, `expressionTexts`)
- Performance marks (`pedals`, `ottavas`, `tremolos`, `arpeggios`, `glissandos`)

There is **no** Full Score-specific persistence collection (`fullScoreTies`, duplicate expressive bags, etc.). Handlers delegate to the same pure helpers used by Current Part (e.g. `createTieRelation`, articulation/dynamic/performance command modules).

Rendered `systemEngravingMeta` / hit fragments are ephemeral paint output. History tracks an `engravingMetaFingerprint` derived from canonical slices — never DOM, SVG, VexFlow objects, or pixel anchors.

---

## Shared selection model

`CanonicalNotationSelection` covers notes, chords, ranges, relations, expressive marks, and performance marks. Selection is ephemeral UI state (not history, not persisted).

Hit priority (highest first): notehead → stem/chord → note-attached marks → dynamics/text → span lines → relations → staff caret. Cross-system fragments share one canonical ID; virtualization unmount removes stale system hit indexes.

---

## Full Score command families

Exact allowlist slices (concatenated; counted from repository slices, not a hardcoded total):

| Slice | Examples |
| --- | --- |
| Note edit (8) | `INSERT_FULL_SCORE_NOTE_V1` … voice reassign |
| Clipboard (6) | `COPY_SELECTION_V1` … `TRANSPOSE_RANGE_V1` |
| Structural (6) | `INSERT_MEASURE_V1` … `DELETE_MEASURE_RANGE_V1` |
| Relation (6) | `CREATE_TIE_V1` … `SET_SLUR_PLACEMENT_V1` |
| Tuplet/beam (9) | `CREATE_TUPLET_V1` … `REMOVE_CROSS_STAFF_BEAM_V1` |
| Articulation/dynamic (9) | `ADD_ARTICULATION_V1` … `SET_DYNAMIC_PLACEMENT_V1` |
| Hairpin/expression (11) | `CREATE_HAIRPIN_V1` … `SET_EXPRESSION_STYLE_V1` |
| Pedal/ottava/tremolo (18) | `CREATE_PEDAL_SPAN_V1` … between-event tremolo |
| Arpeggio/glissando (10) | `ADD_ARPEGGIO_V1` … `SET_GLISSANDO_TEXT_V1` |

Prefix matching is rejected (`CREATE_TIE` without `_V1` is not allowlisted). Existing note/clipboard/structural commands remain preserved.

UI path: command construction → surface policy → `EditTransaction` → history → ChangeSet → invalidation. No direct store mutation from mark menus.

---

## Validation and multi-scope policy

- Ties require pitch-compatible adjacent targets; slurs are semantically separate
- Tuplets/beams validate membership; cross-staff beams are **explicit only** (never auto-created)
- Articulations attach to note/chord targets; chord articulations render once
- Dynamics / hairpins / pedals / ottavas use staff/time anchors (Rationals), not pixels
- Ottavas do not mutate stored pitch; tremolo/arpeggio/glissando/portamento are notation metadata only — no generated playback pitches/events

**Multi-scope batches** (`planMultiScopeNotationMutation`):

- Allowed when semantics are unambiguous (same articulation, aligned dynamics, parallel hairpins, etc.)
- One invalid group rejects the entire batch (atomic rollback)
- Ambiguous multi-instrument relation creates (tie, slur, tuplet, arpeggio, glissando) are rejected without grouping
- Mixed Inspector values show a common editable subset; differing fields report `Mixed`

---

## History and ID stability

Every applied mark mutation produces:

- one `EditTransaction`
- one history entry
- one `EditRevision` increment
- exact before/after canonical metadata
- one merged ChangeSet

Undo/Redo restores stable relation/mark IDs, targets, staff/time anchors, range endpoints, placement/style/kind, and multi-instrument generated IDs. Redo must not regenerate IDs, re-infer targets, re-run auto-placement, or replan batch grouping. New IDs come from `EditingIdFactory`.

---

## Cache invalidation

ChangeSets drive `deriveEditInvalidationPlan`:

- Affected systems invalidate (including cross-system relation/hairpin/pedal/ottava spans)
- Unrelated systems remain reusable when mapping is reliable
- Selection-only and Inspector-open changes produce empty ChangeSets → no invalidation
- Page and Continuous views share canonical results; selection survives view-mode/zoom changes
- Virtualized unmount clears stale mark hit fragments for that system

---

## Current Part synchronization

Edits on either surface write the same canonical document. Full Score changes appear immediately in Current Part and vice versa, without duplicated marks or surface-specific metadata copies. Surface switches clear or revalidate ephemeral selection; they do not clone mark collections.

---

## Unsupported or deferred

- Ambiguous multi-instrument tie/slur/tuplet/arpeggio/glissando batch creates
- Prefix-style or non-`_V1` command aliases
- Automatic cross-staff beaming
- Playback/MIDI realization of marks, AI mutations, export-side mark synthesis, collaboration sync
- Phase 3H (out of scope)

---

## Integration gate

`src/lib/fullScoreMarkEditing/__tests__/phase3g10MarkEditingIntegrationGate.test.ts` validates selection, each command family, multi-scope policy, history/ID stability, cache/persistence, surface allowlist, and isolation (clipboard/structure/MIDI/AI/playback/export/collaboration unchanged).
