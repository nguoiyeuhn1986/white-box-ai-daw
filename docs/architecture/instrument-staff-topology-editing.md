# Instrument and Staff Topology Editing

**Status:** Phase 3H.10 complete — see [instrument-staff-divisi-doubling-editing.md](./instrument-staff-divisi-doubling-editing.md).
**Modules:** `src/lib/instrumentTopology/`, `src/lib/fullScoreTopology/`

---

## Registry template vs project instance

| Layer | Identity | Mutable? | Role |
| --- | --- | --- | --- |
| Registry template | `CanonicalInstrumentId` (e.g. `"piano"`) | No | Immutable catalog: `scoreFamily`, `storageFamily`, samples, compose flags |
| Project instance | branded `InstrumentId` | Yes | Live score membership: display names, order, visibility, staff ownership |

Registry templates must never be rewritten by topology commands. Project instances carry a `registryInstrumentId` / `templateKey` pointer back to the template. Identity is never inferred from `displayName`.

---

## Stable instrument / staff identity

- Project instrument IDs and staff IDs are opaque branded strings.
- Doubling / instrument changes keep the same project `InstrumentId`.
- Undo/Redo restores exact IDs through `NotationHistorySnapshot.scoreTopology`.
- Redo never remints IDs or reruns placement heuristics.

---

## Phase 3H commands (activated on Full Score)

Exact allowlisted types (18):

- `ADD_INSTRUMENT_V1` / `REMOVE_INSTRUMENT_V1`
- `REORDER_INSTRUMENT_V1` / `REORDER_FAMILY_V1`
- `ADD_AUXILIARY_STAFF_V1` / `REMOVE_AUXILIARY_STAFF_V1`
- `CREATE_DIVISI_STRUCTURE_V1` / `UPDATE_DIVISI_STRUCTURE_V1` / `RETURN_TO_UNISON_V1` / `REMOVE_DIVISI_STRUCTURE_V1`
- `SET_INSTRUMENT_DOUBLING_V1` / `ADD_INSTRUMENT_CHANGE_V1` / `UPDATE_INSTRUMENT_CHANGE_V1` / `REMOVE_INSTRUMENT_CHANGE_V1`
- `SET_STAFF_CLEF_POLICY_V1` / `SET_STAFF_TYPE_V1` / `SET_INSTRUMENT_TRANSPOSITION_POLICY_V1`
- `SET_INSTRUMENT_VISIBILITY_V1`

UI dispatches only through `useMusicStore` → ViaStore → command bus. Destructive removals with `deleteContents` require `confirmDestructive`.

---

## Invalidation

Topology `ChangeSet` maps to `structuralChange: true`, which yields `invalidateTopology` and `invalidateAllSystems` for Page/Continuous rebuild and stale hitbox cleanup.

---

## Persistence

`migrateOrchestralTopologyFields` normalizes optional topology collections idempotently on load. Unknown compatible fields survive via object spread.

---

## Explicit exclusions

- Print / PDF / MusicXML part generation (deferred)
- Playback sample switching / MIDI program changes
- Phase 3I (not started)

Full Phase 3H behavior (canonical topology through surface activation) is gated by `phase3h10InstrumentStaffDivisiDoublingIntegrationGate.test.ts`.
