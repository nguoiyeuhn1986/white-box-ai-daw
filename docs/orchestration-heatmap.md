# Orchestration Heatmap

Hiển thị **mức sử dụng từng nhạc cụ** — Activity, Density, Register, Dynamics — cảnh báo lạm dụng, lọc theo section.

## Metrics

| Cột | Ý nghĩa |
|-----|---------|
| **Activity** | % thời gian có nốt + số lượng nốt |
| **Density** | Polyphony peak + nốt/beat |
| **Register** | LOW / MID / HIGH (trung bình MIDI) |
| **Dynamics** | Velocity trung bình (0–100) |
| **Share** | % tổng số nốt score |

## Overuse

Cảnh báo khi:
- Share ≥ 28%
- Activity + Density đồng thời cao
- Share > 2.2× fair share

## Section filter

All · Strings · Woodwinds · Brass · Percussion

## Files

- `src/lib/orchestrationHeatmap.ts`
- `src/components/OrchestrationHeatmap.tsx`
- Orchestra Inspector panel

## Tests

```bash
npm test -- src/harmony/__tests__/orchestrationHeatmap.test.ts
```
