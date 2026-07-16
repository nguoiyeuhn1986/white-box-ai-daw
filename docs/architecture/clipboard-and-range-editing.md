# Clipboard and Range Editing Foundation

**Status:** Phase 3E complete (3E.8 integration gate).
**Modules:** `src/lib/clipboard/`

---

## ClipboardFragment format

Serializable musical content relative to an origin:

- `origin` — source measure + Rational position
- `duration` — capture-time span (Rational whole-note units)
- `lanes` — source instrument/staff participation
- `notes[]` — `sourceNoteId` + relative measure/position + pitch/duration payload
- `metadata` — relations, expressive marks, performance marks, staff/time spans

Contains **no** store snapshot, React/Zustand handles, DOM/SVG/VexFlow objects, or pixel geometry.

---

## Relative time model

- Positions are Rationals (whole-note offsets from measure downbeats).
- `relativeMeasureOffset` is whole measures after the fragment origin.
- Paste maps relative onset onto an explicit destination measure + position.
- Overflow rejects; measures are never auto-created.

---

## Source / destination ID remapping

- Source IDs are remap keys only — never reused as live destination IDs.
- Destination note IDs come from `EditingIdFactory` during paste planning.
- Multiple pastes of the same fragment mint new destination IDs each time.
- Undo/Redo restores exact generated destination IDs for paste/duplicate.

---

## Staff / instrument mapping

Paste options:

- Staff: `relative` | `collapseToDestination` | `explicit`
- Instrument: `sameInstrument` | `relativeOrder` | `explicit`
- Voice: `preserveOrdinal` | `destinationVoice`

Paired-staff Piano/Harp relative mapping preserves upper/lower order.
Invalid or ambiguous groups reject the entire paste (no partial apply).

---

## Metadata dependency policy

`ClipboardMetadataPolicy`:

| Mode | Behavior |
|------|----------|
| `notesOnly` | No relation/mark metadata |
| `completeDependencies` (default) | Copy only fully contained dependencies; omit incomplete with diagnostics |
| `strictComplete` | Incomplete requested metadata rejects the operation |

Classes: note-attached (articulations, single tremolo), relations (ties/slurs/arp/gliss/between-tremolo), groups (tuplets/beams/cross-staff beams), staff/time (dynamics/hairpins/expression/pedal/ottava).

Paste remaps note/instrument/staff/voice/anchors, generates new mark IDs, and never creates dangling references. Ottava remapping does not mutate stored pitch.

---

## Transaction / history rules

| Operation | History | Revision | Clipboard store |
|-----------|---------|----------|-----------------|
| Copy | none | none | write after success |
| Cut | one | one | write after successful delete |
| Paste / Duplicate | one | one | unchanged |
| Range delete / transpose | one | one | N/A |

- Cut/Paste use `EditTransaction` + command-bus history.
- Clipboard fragment is **not** stored in `NotationHistorySnapshot` or the project document.
- No OS clipboard dependency.

---

## Cache invalidation flow

```
merged ChangeSet
  → deriveFullScoreMultiEditInvalidation(systemMapping?)
  → precise systems when mapping reliable
  → conservative all-systems fallback + diagnostic when uncertain
```

Copy and selection-only updates produce empty invalidation.
Unrelated systems remain reusable when mapping is complete.

---

## Unsupported structural operations (Phase 3E)

- Measure insertion / deletion / time collapse
- Direct Full Score relation / expressive editing beyond the Phase 3D allowlist
- MIDI / AI / playback / export / collaboration side effects from clipboard commands
- Automatic OS clipboard bridging

Clipboard orchestration commands (`COPY_*`, `CUT_*`, `PASTE_*`, range ops) are Full Score surface-allowlisted as of Phase 3E.9. Domain executors remain headless-safe; UI adapters pass selection/caret into ViaStore bridges.

---

## Future Phase 3F boundary

Phase 3F may cover OS clipboard bridging, broader structural edits, or collaboration.

Phase 3E.9 (surface activation) wires Ctrl/Cmd+C/X/V and range shortcuts into the Full Score UI without changing fragment/planner/history domain logic. Clipboard orchestration types are on the Full Score surface allowlist (6 commands; 14 total with Phase 3D note-edit).
