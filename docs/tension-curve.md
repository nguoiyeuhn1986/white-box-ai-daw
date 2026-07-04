# Tension Curve

Đồ thị **căng thẳng âm nhạc** phía trên Harmonic Timeline — cập nhật tự động khi `measureChords` / `tracks` thay đổi.

## Tính năng

- Phân tích **mọi ô nhịp** (`buildTensionCurve`)
- **musicalTension** = 72% harmonic (H Tension Engine) + 28% melodic (velocity, density)
- Markers: **Build-up**, **Climax**, **Release**, **Cadence**
- Nút **Regenerate weak sections** — tái hòa âm vùng yếu
- Double-click điểm vàng (weak) trên graph để regenerate một ô

## Files

| File | Vai trò |
|------|---------|
| `src/lib/tensionCurve.ts` | `buildTensionCurve`, `regenerateWeakTensionChords` |
| `src/types/tensionCurve.ts` | Types |
| `src/components/TensionCurveGraph.tsx` | SVG curve |
| `src/components/HarmonicTimeline.tsx` | Graph + timeline đồng bộ scroll |
| `src/lib/timelineLayout.ts` | `TIMELINE_MEASURE_WIDTH = 72` |

## Store

```typescript
regenerateWeakTensionSections();
regenerateTensionMeasure(measure);
```

## Tests

```bash
npm test -- src/harmony/__tests__/tensionCurve.test.ts
```
