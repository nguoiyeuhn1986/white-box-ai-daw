# Orchestral Semantics History, Persistence, Cache, and Surface Activation

**Status:** Phase 4.9 complete  
**Modules:** `src/lib/fullScoreTopology/`, `src/lib/instrumentTopology/changeSet.ts`, cache context helpers  
**Gate:** `src/lib/fullScoreTopology/__tests__/phase49OrchestralSemanticsSurfaceActivation.test.ts`

---

## What this phase is

Activation and hardening of validated Phase 4.1–4.8 orchestral semantics across:

- command bus / history / `EditRevision`
- ChangeSet + invalidation
- persistence / migration
- render/cache invalidation
- Full Score / Current Part / Inspector / layout profiles

No new domain features. Phase 4.10 is the integration gate (`orchestral-specific-features.md`).

---

## History

Applied orchestral mutations produce:

- one `EditTransaction`
- one history entry
- one `EditRevision` increment
- one merged ChangeSet
- exact stable IDs through Undo/Redo

View-only pitch-mode switching stays on the view-history policy and must not create musical history.

Redo must not remint IDs, rerun source inference, part grouping heuristics, cue-source guessing, or regenerate condensing groups.

---

## ChangeSet / invalidation

`TopologyChangeSet` carries Phase 4 entity buckets and narrow flags:

- instrument-change timeline
- section/divisi spans
- cue directives
- part definitions
- condensing groups
- percussion maps
- transposition policies

Invalidation distinguishes pitch spelling/key, staff labels, part/cue projection, condensing eligibility, percussion glyph mapping, and score geometry. Selection-only remains empty invalidation.

---

## Surface policy

| Surface | May mutate |
|---------|------------|
| Full Score | Instrument changes, doubling, section/divisi, cues, parts, condensing, percussion maps |
| Current Part | Canonical notes; display effective changes/cues; part pitch mode / layout profile; limited part-facing props only when explicitly allowlisted |

Current Part must **not** mutate the global part catalog or condensing groups by default (`CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST` is empty).

Exact allowlist only — no prefix matching. Topology allowlist length: **36**.

UI path: construction → surface policy → `EditTransaction` → history → ChangeSet → invalidation. No direct store mutation.

---

## Cache

`buildOrchestralSemanticsCacheContextHash` includes pitch mode, effective instrument segment, part definition, cue projection revision, divisi/section semantics, percussion map revision, condensing plan identity, and layout profile.

System content hashes include `percussionSoundId` / `percussionNotehead`. Layout keys optionally include `orchestralSemanticsContextHash`.

Do not persist written-pitch rendered notes, cue projection notes, condensed notes, SVG/VexFlow objects, page/system coordinates, or cache artifacts.

---

## Explicit exclusions (not Phase 4.9)

- New orchestral domain features  
- Graphical condensing / part export  
- MIDI / AI / playback / sample libraries  
- Phase 5+

Phase 4.10 (integration gate) is documented in `orchestral-specific-features.md`.
