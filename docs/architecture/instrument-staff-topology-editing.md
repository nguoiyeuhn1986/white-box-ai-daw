# Instrument and Staff Topology Editing

**Status:** Phase 3H.1 (command model / validation only).  
**Module:** `src/lib/instrumentTopology/`

---

## Registry template vs project instance

| Layer | Identity | Mutable? | Role |
| --- | --- | --- | --- |
| Registry template | `CanonicalInstrumentId` (e.g. `"piano"`) | No | Immutable catalog: `scoreFamily`, `storageFamily`, samples, compose flags |
| Project instance | branded `InstrumentId` | Yes (future commands) | Live score membership: display names, order, visibility, staff ownership |

Registry templates must never be rewritten by topology commands. Project instances carry a `registryInstrumentId` pointer back to the template. Identity is never inferred from `displayName`.

---

## Stable instrument / staff identity

- Project instrument IDs and staff IDs are opaque branded strings.
- Reorder changes order lists / ordinals only — IDs stay put.
- New IDs (future handlers) come from `EditingIdFactory`.
- `instrumentOrder` and per-instrument `staffIds` are explicit; normalization never sorts by display name.

---

## scoreFamily vs storageFamily

- **scoreFamily** — semantic UI / Full Score ordering / family brackets.
- **storageFamily** — legacy track-bucket compatibility only.

Topology contracts and validators use `scoreFamily` exclusively. Module sources must not reference `storageFamily` for ordering or ownership.

---

## Topology command boundaries

Versioned contracts only in 3H.1 (no handlers yet):

- Instrument: add / remove / reorder / family reorder / visibility / transposition policy
- Staff: add/remove auxiliary, clef policy, staff type
- Structure: create divisi / return to unison / doubling / instrument changes

`TopologyChangeSet` records created/removed/reordered instrument and staff IDs plus `topologyChanged: true`. Projection onto the shared `EditChangeSet` is deferred to later segments.

Pure helpers:

- `validateInstrumentTopology`
- `validateInstrumentStaffOwnership`
- `validateTopologyCommandScope`
- `normalizeInstrumentOrder` / `normalizeStaffOrder`
- `createEmptyTopologyChangeSet`

---

## Explicit exclusions (3H.1)

- No add/remove/reorder execution
- No React / Zustand / VexFlow / cache access
- No note, voice, or routing mutation
- No Part picker UI wiring
- No Full Score surface allowlist changes
- Phase 3H.2 not started
