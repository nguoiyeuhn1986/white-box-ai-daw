# Symphony Dashboard (Prompt 12)

Live project overview between the workflow strip and AI Conductor. Recomputes automatically when the Zustand store changes (tracks, chords, project tree, theme library, validation).

## Metrics

| Field | Source |
|-------|--------|
| Current Project | Selected project node name (falls back to symphony root) |
| Movement Count | `movement` nodes in project tree |
| Motif / Phrase / Theme Count | Score layers + theme library entries |
| Instrument Count | Unique pitched instruments in score |
| Duration | `computeDurationBeats` formatted with time signature |
| Current Key / Tempo | Global settings + theme analysis |
| Harmony / Counterpoint / Orchestration | `stageCompletion` from workflow engine |
| Quality Metrics | Eight scores: Composition, Harmony, Counterpoint, Orchestration, Voice Leading, Originality, Balance, Form |
| Overall Quality | Average of quality metrics (minus validation penalty); exposed as `qualityMetrics.overallScore` and `aiQualityScore` |
| Overall Progress | `evaluateWorkflow` overall % |

## Files

- `src/types/symphonyDashboard.ts`
- `src/lib/symphonyDashboard.ts`
- `src/components/SymphonyDashboard.tsx` — mounted in `DAWLayout`
