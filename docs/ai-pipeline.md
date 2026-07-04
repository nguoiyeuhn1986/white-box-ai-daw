# AI Pipeline (Prompt 11)

Replaces **Magic Run** with a staged compositional pipeline. Each stage delegates to existing generation engines (`mockAIGenerate`, `executeAiComposer`, `mockCallAndResponse`) — no new synthesis logic.

## Stages

| Stage | Engine |
|-------|--------|
| Motif | `mockAIGenerate` → first 4 string notes |
| Phrase | `executeAiComposer` CONTINUE |
| Theme | `executeAiComposer` DEVELOP |
| Harmony | `executeAiComposer` HARMONIZE |
| Counterpoint | `mockCallAndResponse` on melody |
| Orchestration | `executeAiComposer` ORCHESTRATE |
| Movement | CONTINUE + MAKE_MORE_DRAMATIC |
| Symphony | `executeAiComposer` MAKE_MORE_EPIC |

## UI

- **WorkflowVisualizer** hosts `AiPipelinePanel`
- Per-stage status: **Completed** / **Current** / **Pending**
- **Run [stage]** — single stage with per-stage time estimate
- **Run Full Pipeline** — all eight stages sequentially with total estimate

## Store

- `runAiPipelineStage(stage)`
- `runFullAiPipeline()`
- `aiPipelineCompletedStages`, `aiPipelineRunningStage`

## Files

- `src/types/aiPipeline.ts`
- `src/lib/aiPipeline.ts`
- `src/components/AiPipelinePanel.tsx`
