# Instrument and Staff Topology Editing

**Status:** Phase 3H.3 (instrument / family reordering).
**Module:** `src/lib/instrumentTopology/`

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
- Reorder changes order lists / `scoreOrder` only — IDs stay put.
- New IDs come from `EditingIdFactory` via `createTopologyIdFactory` (ADD only).
- Undo/Redo restores exact IDs and order through `NotationHistorySnapshot.scoreTopology`.

---

## scoreFamily vs storageFamily

- **scoreFamily** — semantic UI / Full Score ordering / family brackets.
- **storageFamily** — legacy track-bucket compatibility only.

Topology contracts and validators use `scoreFamily` exclusively. Module sources must not reference `storageFamily` for ordering or ownership.

---

## Phase 3H.2–3H.3 commands

Registered handlers:

- `ADD_INSTRUMENT_V1` / `REMOVE_INSTRUMENT_V1` (3H.2)
- `REORDER_INSTRUMENT_V1` — semantic destination + `preserveFamily` | `allowFamilyMove`
- `REORDER_FAMILY_V1` — atomic family-block move; relative order inside family preserved

Also provided (planner only, never auto-run):

- `planRestoreCanonicalInstrumentOrder()` using `CANONICAL_SCORE_FAMILY_ORDER`

Execution guarantees:

- one EditTransaction / one history entry / one revision
- `TopologyChangeSet` → `EditChangeSet` with `structuralChange: true` (Full Score topology invalidation)
- reorder does not mutate notes, routing, relation IDs, or staff IDs
- paired-staff brace order within an instrument is preserved

---

## Explicit exclusions (still deferred)

- Divisi / return to unison
- Auxiliary staff add/remove
- Doubling / instrument changes
- Phase 3H.4 not started
