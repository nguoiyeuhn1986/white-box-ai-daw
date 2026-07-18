# Instrument and Staff Topology Editing

**Status:** Phase 3H.6 (instrument doubling and timed instrument changes).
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
- Doubling / instrument changes keep the same project `InstrumentId`.
- Undo/Redo restores exact IDs through `NotationHistorySnapshot.scoreTopology`.

---

## Phase 3H.2–3H.6 commands

Registered handlers:

- `ADD_INSTRUMENT_V1` / `REMOVE_INSTRUMENT_V1` (3H.2)
- `REORDER_INSTRUMENT_V1` / `REORDER_FAMILY_V1` (3H.3)
- `ADD_AUXILIARY_STAFF_V1` / `REMOVE_AUXILIARY_STAFF_V1` (3H.4)
- `CREATE_DIVISI_STRUCTURE_V1` / `UPDATE_DIVISI_STRUCTURE_V1` / `RETURN_TO_UNISON_V1` / `REMOVE_DIVISI_STRUCTURE_V1` (3H.5)
- `SET_INSTRUMENT_DOUBLING_V1` / `ADD_INSTRUMENT_CHANGE_V1` / `UPDATE_INSTRUMENT_CHANGE_V1` / `REMOVE_INSTRUMENT_CHANGE_V1` (3H.6)

Doubling / change rules:

- Eligibility from canonical registry compatibility groups
- Timed `InstrumentChangeEvent` records; continuous deterministic sequences
- Same-anchor conflicts reject
- Note IDs and stored concert pitch are never rewritten
- No playback / MIDI / sample switching in this phase
- Percussion pitched↔unpitched with content rejects (staff-type policy is 3H.7)

---

## Explicit exclusions (still deferred)

- Staff clef / staff type policy (Phase 3H.7+)
- Playback sample switching / MIDI program changes
