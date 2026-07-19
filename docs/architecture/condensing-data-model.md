# Condensing Data Model

**Status:** Phase 4.7 complete  
**Module:** `src/lib/instrumentTopology/` (`condensingTypes`, `planCondensingEligibility`, group commands)  
**Gate:** `src/lib/instrumentTopology/__tests__/phase47CondensingEligibilityPlanning.test.ts`

---

## What this phase is

This is an **eligibility and planning model** for future professional score
condensing.

It is **not** professional graphical condensing yet.

- Canonical notes remain untouched
- No fake merged notation is persisted
- Full Score rendering is not substituted with condensed notation
- Derived lanes reference source note IDs only

---

## Model

| Type | Role |
|------|------|
| `CondensingGroup` | Catalog definition (instruments + policy + labels) |
| `CondensingDecision` | `eligible` with plan, or `blocked` with blockers |
| `CondensingPlan` | Source instruments, derived lanes, labels, range |
| `CondensedLanePlan` | Unison / shared-rhythm / independent voices — source IDs only |

Policies:

- `disabled`
- `conservative` (default planning mode; optional contiguous-order requirement)
- `manualGroupOnly`

Full Score defaults to **uncondensed**. Planning requires
`layoutCondensingPlanningEnabled: true` from an explicit layout profile policy.

---

## Eligibility (conservative)

Blocked (among others) when:

- incompatible family / transposition / staff topology
- active divisi or solo
- cues or instrument changes in range
- independent dynamics / articulations under shared rhythm
- conflicting ties/slurs
- incompatible text
- percussion mapping required
- non-contiguous order (unless explicitly allowed)
- layout planning disabled
- ambiguous / unknown cases

---

## Commands

- `CREATE_CONDENSING_GROUP_V1`
- `UPDATE_CONDENSING_GROUP_V1`
- `REMOVE_CONDENSING_GROUP_V1`

Topology allowlist length: **31**.

Group removal never deletes canonical music.

---

## Explicit exclusions (not Phase 4.7)

- Graphical condensed Full Score rendering
- Merging / rewriting canonical notes
- Aggressive automatic condensing
- Percussion mapping → **Phase 4.8** (complete)
- History / persistence / cache / surface activation → **Phase 4.9** (complete)
- Orchestral-specific features integration gate → **Phase 4.10** (complete)
