# Global Score Event Editing

**Status:** Phase 3I.3 complete (key signature + tonality mutation).
**Module:** `src/lib/scoreEventEditing/`
**Gates:**
- `phase3i1CanonicalScoreEventCommandModel.test.ts`
- `phase3i2CanonicalTimeSignatureEditing.test.ts`
- `phase3i3CanonicalKeySignatureTonalityEditing.test.ts`

---

## Canonical event ownership

- **Owner:** `OrchestralScoreDocument.scoreEvents` (scoped `ScoreEvent[]`).
- Legacy `ScoreEventsState` arrays remain the **history write-path** mirror.
- Tonality is represented on **key-signature** events — no `TonalityContextEvent`.
- Tempo transitions remain deferred (Phase 3I.4+).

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

## Stable event identity

Opaque `ScoreEventId`; in-place update keeps the same ID; `EditingIdFactory` for creates.

---

## Phase 3I exclusions

- Tempo mutation handlers (3I.4+)
- React / Full Score allowlist surface activation
- Automatic note respelling
- Playback / MIDI / export mutation
- Harmonic analysis engine changes
