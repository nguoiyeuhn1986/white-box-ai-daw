# Global Score Event Editing

**Status:** Phase 3I.5 complete (staff-local clef change mutation).
**Module:** `src/lib/scoreEventEditing/`
**Gates:**
- `phase3i1CanonicalScoreEventCommandModel.test.ts`
- `phase3i2CanonicalTimeSignatureEditing.test.ts`
- `phase3i3CanonicalKeySignatureTonalityEditing.test.ts`
- `phase3i4CanonicalTempoMarkEditing.test.ts`
- `phase3i5CanonicalClefChangeEditing.test.ts`

---

## Canonical event ownership

- **Owner:** `OrchestralScoreDocument.scoreEvents` (scoped `ScoreEvent[]`).
- Legacy `ScoreEventsState` arrays remain the **history write-path** mirror.
- Tonality is represented on **key-signature** events — no `TonalityContextEvent`.
- Gradual tempo spans use `TempoTransitionEvent` / `tempoTransition` — one canonical ID across systems.
- Clef changes are **staff-local** on the shared clef timeline (`clefEvents` / `type: "clef"`) — no Full Score-only clef collection.

---

## Time-signature editing (3I.2)

Commands: `SET_TIME_SIGNATURE_V1`, `REMOVE_TIME_SIGNATURE_V1` — see prior segment notes.

---

## Key signature and tonality editing (3I.3)

Commands:

- `SET_KEY_SIGNATURE_V1` / `REMOVE_KEY_SIGNATURE_V1` — engraved concert key (accidentals / keyless)
- `SET_TONALITY_CONTEXT_V1` / `REMOVE_TONALITY_CONTEXT_V1` — analytical mode/church-mode/custom scale on the **same** key timeline

Rules:

- Key changes never repitch notes or alter stored concert pitch / timing.
- Keyless/atonal is explicit (`keyless: true`) — never stored as C major.
- Modal context uses `mode: "modal"` + `churchMode` without forcing a new accidental signature.
- Enharmonic `spellingPolicy`: `preferSharps` | `preferFlats` | `preserve`.
- Mid-measure key events are rejected (renderers only show measure-start keys).
- Courtesy / cancellation signatures are **derived engraving only** — never persisted.
- Written keys for transposing instruments are derived at display time (`writtenKeyFromConcertKey`); no per-part key event copies.

---

## Tempo mark and tempo change editing (3I.4)

Commands:

- `SET_TEMPO_MARK_V1` / `UPDATE_TEMPO_MARK_V1` / `REMOVE_TEMPO_MARK_V1`
- `CREATE_TEMPO_TRANSITION_V1` / `UPDATE_TEMPO_TRANSITION_V1` / `REMOVE_TEMPO_TRANSITION_V1`

See prior segment notes for BPM range, transitions, and text-only continuity.

---

## Clef change editing (3I.5)

Commands:

- `ADD_CLEF_CHANGE_V1` / `UPDATE_CLEF_CHANGE_V1` / `REMOVE_CLEF_CHANGE_V1`

Payload (ADD): `instrumentId`, `staffId`, `measureId`, Rational `position`, canonical `clef`.

Canonical clefs (renderer-supported): `treble` | `bass` | `alto` | `tenor` | `percussion`.

Rules:

- Clef is a **display/context** event — it does not identify a physical staff.
- Clef change never moves notes, never alters stored concert pitch, never alters semantic voice.
- Staff ownership must validate (`staff.instrumentId === payload.instrumentId`).
- Percussion staves accept only `percussion`; pitched staves reject `percussion`.
- Mid-measure Rational anchors are allowed.
- Same-anchor duplicate clefs on the same staff normalize by update-in-place (stable ID).
- Removing restores the previous explicit clef on that staff, else the staff default (not persisted as a derived event).
- Explicit timeline clef events win over instrument-change / registry default clefs; no duplicate derived clef is persisted.
- Courtesy clefs at system breaks remain **derived render artifacts** only.
- Sibling staves (piano/harp upper↔lower, ossia) are independent.

Legacy write-path: `ClefEvent` may carry optional `staffId` / `instrumentId` so multi-staff timelines survive history; materialize prefers those IDs over the document default staff.

---

## Stable event identity

Opaque `ScoreEventId`; in-place update keeps the same ID; `EditingIdFactory` for creates.

---

## Phase 3I exclusions

- React / Full Score allowlist surface activation
- Automatic note respelling
- Playback / MIDI tempo-map / export mutation
- Harmonic analysis engine changes
- Phase 3I.6+
