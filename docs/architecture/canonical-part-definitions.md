# Canonical Part Definitions

**Status:** Phase 4.6 complete  
**Module:** `src/lib/instrumentTopology/` (`partDefinitionTypes`, `resolvePartDefinition`, commands)  
**Gate:** `src/lib/instrumentTopology/__tests__/phase46CanonicalPartDefinitions.test.ts`

---

## Model

`PartDefinition` is a **view/projection** over the canonical orchestral document.
It never stores copied notes, measures, score events, VexFlow objects, or page geometry.

| Field | Role |
|-------|------|
| `id` | Stable `PartDefinitionId` (defaults to `part:${InstrumentId}`) |
| `instrumentIds` | Project instruments owned by the part |
| `staffSelection` | `allOwned` or explicit staff ids |
| `pitchMode` | `written` \| `concert` display preference |
| `layoutProfileId` | Reference to Phase 3J layout profile |
| `cuePolicy` / `multimeasureRestPolicy` / `instrumentChangePolicy` | Part display policies |
| `ordering` | Catalog sort key |

---

## Catalog helpers (pure)

- `buildDefaultPartDefinitions()` — deterministic, one part per project instrument; **no** heuristic multi-player grouping
- `resolvePartProjection()` / `resolvePartStaffSet()` / `resolvePartInstrumentSequence()`
- `resolvePartLayoutProfile()` / `resolvePartDisplayName()` / `normalizePartCatalog()`
- `validatePartDefinition()`
- `resolveCurrentPartDefinition()` — Current Part resolves through `PartDefinitionId`

---

## Commands

- `CREATE_PART_DEFINITION_V1`
- `UPDATE_PART_DEFINITION_V1`
- `REMOVE_PART_DEFINITION_V1`

Topology allowlist length: **28** (was 25 after Phase 4.5).

---

## Lifecycle

| Event | Behavior |
|-------|----------|
| Instrument removed | Invalid part refs cleaned (`cleanupPartDefinitionsForRemovedInstruments`) |
| Part removed | Score music / tracks unchanged; layout profiles use `referenceOnly` ownership (not deleted) |
| Instruments reordered | `PartDefinitionId` remains stable |

---

## Explicit exclusions (not Phase 4.6)

- Copied part score documents
- PDF / MusicXML export
- Condensing eligibility → **Phase 4.7** (complete)
- Percussion mapping → **Phase 4.8** (complete)
- History / persistence / cache / surface activation → **Phase 4.9** (complete)
- Orchestral-specific features integration gate → **Phase 4.10** (complete)
