# Instrument, Staff, Divisi, and Doubling Editing

**Status:** Phase 3H.10 complete.
**Modules:** `src/lib/instrumentTopology/`, `src/lib/fullScoreTopology/`
**Gate:** `src/lib/instrumentTopology/__tests__/phase3h10InstrumentStaffDivisiDoublingIntegrationGate.test.ts`

See also: [instrument-staff-topology-editing.md](./instrument-staff-topology-editing.md)

---

## Canonical topology

- **Registry templates** (`CanonicalInstrumentId`) are immutable catalog entries (`scoreFamily`, `storageFamily`, samples).
- **Project instances** (`InstrumentId`) are branded, mutable score members with `templateKey` / registry pointer.
- Staff IDs are opaque branded strings; they never equal array indices.
- `scoreFamily` drives semantic Full Score order; `storageFamily` is compatibility-only (tracks / legacy keys).
- One registry (no duplicate `harp_kb`); one project topology state on `scoreTopology` history snapshots.

---

## Add / remove / reorder

- `ADD_INSTRUMENT_V1` / `REMOVE_INSTRUMENT_V1` mint or retire project instances (duplicate section instruments get distinct IDs).
- Content policies: `requireEmpty` | `deleteContents`; routing policies reject unsafe leftovers.
- Active Current Part falls back and clears part-scoped UI when the active instrument is removed or hidden.
- `REORDER_INSTRUMENT_V1` / `REORDER_FAMILY_V1`: preserve-family by default; explicit cross-family move allowed when requested. Notes and routing are unchanged by reorder.

---

## Auxiliary staves

- Eligible instruments (e.g. piano, percussion multi-staff) may add/remove auxiliary / ossia / percussion staves.
- Remove policies: `requireEmpty`, `deleteContents`, `moveToStaff`.
- Unsafe cross-staff relations roll back the entire remove. Auxiliary add never invents divisi metadata.

---

## Divisi / unison

- Explicit structures only (`CREATE_DIVISI_STRUCTURE_V1`, update, `RETURN_TO_UNISON_V1`, remove).
- Modes include a2 / a3 / soloTutti; voice-to-staff mapping is explicit when distributing notes.
- Overlaps reject; voice IDs are preserved; divisi never creates duplicate player parts.
- Phase 4.4: semantics-only section-mode spans (`CREATE_SECTION_MODE_SPAN_V1`, solo / tutti / a2–a4 / unison) — see [section-divisi-semantics.md](./section-divisi-semantics.md).

---

## Doubling / change events

- `SET_INSTRUMENT_DOUBLING_V1` defines available registry instruments for one player.
- Timed `ADD_INSTRUMENT_CHANGE_V1` (update/remove) resolves display instrument at an anchor.
- Project `InstrumentId` stays stable; stored concert pitch is not mutated; one player part remains.
- Phase 4.3: `displayPolicy`, effective-instrument / transposition helpers, structural anchor remaps — see [instrument-changes-player-doubling.md](./instrument-changes-player-doubling.md).

---

## Transposition / clef / staff types

- Registry or explicit transposition policies; written pitch is derived for display only.
- Clef and staff-type policies update staff defaults without moving notes.
- Unsafe pitched ↔ percussion conversions with content are rejected.

---

## Part availability

- Descriptors derive from project topology (visibility, order, paired/aux/divisi staves).
- Hidden active parts fall back; doubling/divisi do not duplicate picker entries.
- Full Score and Current Part share the same project instrument list.

---

## History / cache / persistence

- Each topology mutation: one `EditTransaction`, one history entry, one `EditRevision`.
- Undo/Redo restores exact instrument/staff/divisi/change IDs (no remint on redo).
- Invalidation: `invalidateTopology` + `invalidateAllSystems` (Page and Continuous).
- Load path: idempotent `migrateOrchestralTopologyFields`.
- Full Score surface: exact 25-command topology allowlist; UI via `useMusicStore` → ViaStore → command bus.

---

## Deferred features

- Print / PDF / MusicXML part generation
- MIDI / sample switching on instrument change
- Phase 3I.2+ score-event mutation handlers (see [global-score-event-editing.md](./global-score-event-editing.md) for 3I.1 command model)
