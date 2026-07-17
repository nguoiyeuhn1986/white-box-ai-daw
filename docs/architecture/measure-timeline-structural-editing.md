# Measure Timeline & Structural Editing

**Status:** Phase 3F complete (3F.10 integration gate).
**Module:** `src/lib/structuralEditing/`
**Surface:** `src/lib/fullScoreStructural/` (allowlist / UI dispatch only)

Durable product architecture for measure topology and structural commands.
Phase status deltas live in `phase3f-structural-editing-model.md`.

---

## Canonical measure topology

- Opaque branded `MeasureId` is identity; `order` is derived sequence metadata only.
- Full Score and Current Part share one `ScoreTimeline`; structural edits update that timeline once.
- Undo/Redo restores exact measure IDs from history snapshots (no heuristic remint on redo).

---

## Structural command types (6)

| Command | Role |
|---------|------|
| `INSERT_MEASURE_V1` | Insert one measure at a structural insertion point |
| `DELETE_MEASURE_V1` | Delete one measure under content/span policy |
| `SPLIT_MEASURE_V1` | Split one measure at a Rational boundary |
| `JOIN_MEASURES_V1` | Join two adjacent measures |
| `INSERT_MEASURE_RANGE_V1` | Insert N measures atomically |
| `DELETE_MEASURE_RANGE_V1` | Delete a contiguous measure range atomically |

All execute through the canonical EditTransaction → history → revision → invalidation pipeline.

---

## Meter-aware Rational model

- Measure duration resolves from meter / inherit / explicit (including pickup) via `resolveMeasureDuration`.
- Cross-measure shifts use exact Rational arithmetic (`addDurationAcrossMeasures`, `shiftAnchorAcrossTopology`).
- Canonical positions remain exact rationals (`isCanonicalExactRational`); no float timelines, no pixel offsets.

---

## Insertion / deletion policies

**Insert**

- Points: before / after a measure, start, end
- Duration: inherit, meter, or explicit (pickup allowed)
- Meter: inherit previous/next or explicit; avoid redundant meter events when inheriting

**Delete**

- `requireEmpty` — reject if the measure has content
- `deleteContents` — remove notes and clean dependencies
- `rejectCrossing` / `remapSafely` for spans and relations
- Last remaining measure is protected (`DELETE_MEASURE_LAST_MEASURE`)
- Range delete is all-or-nothing; one unsafe dependency rolls back the whole range

Insert does not synthesize canonical rests.

---

## Split / join

- Split at an exact Rational inside the measure; left ID preserved, right ID minted via `EditingIdFactory`
- Notes/anchors before the cut stay; after the cut remap into the right measure
- Notes that cross the split boundary reject the command
- Join requires adjacency; non-adjacent pairs reject
- Meter policies derive representable meters or accept explicit combined duration

---

## Relation / span remapping

Structural edits remap existing metadata only — they do not add relation/expressive editors.

- Note-ID relations (ties, slurs, tuplets, beams) follow surviving note IDs
- Point/span anchors (dynamics, hairpins, pedal, ottava) follow measure topology under policy
- Ottava remaps without mutating stored pitch
- Deletes may remove, reject, or safely remap dependent marks
- Post-edit integrity: `validateNoDanglingStructuralMetadata`

---

## History and cache invalidation

- One structural action → one history entry, one revision bump, one structural ChangeSet
- Exact snapshot Undo/Redo (`assertExactStructuralTopologyRestore` / `assertRedoRestoredExactMeasureIds`)
- Topology invalidation from the earliest affected measure forward
- Systems strictly before that boundary may reuse when membership hashes prove safety
- Viewport / caret remaps prefer surviving measure IDs (no spurious jump to measure 1)
- Persistence round-trip preserves topology + events + marks; migration is idempotent
- Stale clipboard destinations reject; clipboard fragment model is not rewritten by structural edits

---

## Surface activation (Phase 3F.9)

- Six structural types are on `FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST` (total mutation allowlist length 20)
- Full Score UI / keyboard / Inspector Structure may dispatch them via EditTransaction adapters
- Shortcuts block when text/Inspector focus is active
- Current Part navigates the shared timeline but structural mutation stays Full Score-only (`layoutMode: "part"` → no enabled structural commands)

---

## Unsupported in Phase 3F

- Arbitrary measure reordering / duplication as structural commands
- Auto-creating measures for clipboard overflow
- Relation / expressive / performance direct-editing UI
- MIDI / AI command sources (remain disabled)
- Pixel- or VexFlow-based structural positions
- React / Zustand / store mutation inside the `structuralEditing` domain module
- Phase 3G work
