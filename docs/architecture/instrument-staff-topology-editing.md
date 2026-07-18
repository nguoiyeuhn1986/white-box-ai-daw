# Instrument and Staff Topology Editing

**Status:** Phase 3H.2 (ADD / REMOVE project instruments).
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
- Reorder (future) changes order lists / ordinals only — IDs stay put.
- New IDs come from `EditingIdFactory` via `createTopologyIdFactory`.
- Undo/Redo restores exact IDs through `NotationHistorySnapshot.scoreTopology` (never remints on redo).

---

## scoreFamily vs storageFamily

- **scoreFamily** — semantic UI / Full Score ordering / family brackets.
- **storageFamily** — legacy track-bucket compatibility only.

Topology contracts and validators use `scoreFamily` exclusively. Module sources must not reference `storageFamily` for ordering or ownership.

---

## Phase 3H.2 commands

Registered handlers:

- `ADD_INSTRUMENT_V1` — validate registry, mint IDs, insert by semantic `insertionPoint`, paired staves for Piano/Harp, percussion staff type, explicit `visible`
- `REMOVE_INSTRUMENT_V1` — `analyzeInstrumentRemoval()`, `requireEmpty` | `deleteContents`, routing policy, dependency cleanup, Current Part fallback

Execution guarantees:

- one EditTransaction / one history entry / one revision
- `TopologyChangeSet` → `EditChangeSet` with `structuralChange: true` (Full Score topology invalidation)
- no notes or rests created on ADD
- no silent content deletion on REMOVE

---

## Explicit exclusions (still deferred)

- Reorder instrument / family
- Divisi / return to unison
- Auxiliary staff add/remove
- Doubling / instrument changes
- Part picker UI polish beyond store fallback
- Phase 3H.3 not started
