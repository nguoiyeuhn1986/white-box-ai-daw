# Section Playing and Divisi Semantics

**Status:** Phase 4.4 complete  
**Extends:** Phase 3H.5 `DivisiStructure` (`src/lib/instrumentTopology/`)  
**Gate:** `src/lib/instrumentTopology/__tests__/phase44SectionDivisiSemantics.test.ts`

---

## Canonical model

Section-playing directives are **explicit topology spans** on a stable project instrument.
They reuse `divisiStructures[]` — no second collection.

| Concept | Persistence |
|---------|-------------|
| `SectionPlayingMode` | `unison` \| `divisi` \| `solo` \| `tutti` \| `a2` \| `a3` \| `a4` |
| `SectionModeSpan` | View over `DivisiStructure` (`DivisiAssignmentId` ≡ structure id) |
| `DivisiAssignment` | Optional explicit lanes (staff / voice / desk labels) |
| `labelPolicy` | Abbreviation / custom label / system-start — never glyph bounds |

Legacy modes `unis` / `soloTutti` remain readable; views normalize to `SectionPlayingMode`.

Semantics-only spans (`semanticsOnly: true`) are notation directives:

- no staff creation or deletion  
- no automatic note movement or voice reassignment  
- no note duplication  
- unison/tutti do not merge notes  

---

## Commands

| Command | Role |
|---------|------|
| `CREATE_SECTION_MODE_SPAN_V1` | Create semantics-only span |
| `UPDATE_SECTION_MODE_SPAN_V1` | Update end / mode / labels / assignment |
| `REMOVE_SECTION_MODE_SPAN_V1` | Remove semantics-only span |
| `SET_DIVISI_ASSIGNMENT_V1` | Set or clear explicit lanes |

Existing `CREATE_DIVISI_STRUCTURE_V1` / `RETURN_TO_UNISON_V1` remain for staff-topology divisi (3H.5).

---

## Derived labels

`resolveSectionModeDisplayLabel` → `div.` / `unis.` / `solo` / `tutti` / `a2` / `a3` / `a4`

Cross-system fragments (`resolveSectionModeFragments`) share one canonical span ID.
Rendered text bounds are never persisted.

---

## Layout interaction

Phase 3J layout directives stay separate.

Section modes may influence:

- staff labels (derived)  
- condensing eligibility (`resolveSectionModeCondensingEligibility`)  
- part preparation (same span IDs)  
- hide-empty preservation  

They must not mutate layout profiles.

---

## Structural remaps

`start` / `end` anchors remap through split / join / delete (Phase 3F policies),
same pattern as instrument-change anchors.

---

## Explicit exclusions (not Phase 4.4)

- Automatic note redistribution  
- Cue notes / Phase 4.5 → see [canonical-cue-directives.md](./canonical-cue-directives.md)
- Part definitions / Phase 4.6 → see [canonical-part-definitions.md](./canonical-part-definitions.md)
- MIDI / sample switching
- Pitch-based lane inference
