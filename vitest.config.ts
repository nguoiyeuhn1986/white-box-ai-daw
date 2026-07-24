import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: [
      "src/harmony/**/*.test.ts",
      "src/lib/orchestralScore/**/*.test.ts",
      "src/lib/engraving/**/*.test.ts",
      "src/lib/editing/**/*.test.ts",
      "src/lib/fullScoreInteraction/**/*.test.ts",
      "src/lib/fullScoreInput/**/*.test.ts",
      "src/lib/fullScoreEditing/**/*.test.ts",
      "src/lib/fullScoreEdit/**/*.test.ts",
      "src/lib/fullScoreStructural/**/*.test.ts",
      "src/lib/fullScoreRelation/**/*.test.ts",
      "src/lib/fullScoreTupletBeam/**/*.test.ts",
      "src/lib/fullScoreArticulationDynamic/**/*.test.ts",
      "src/lib/fullScoreHairpinExpressionText/**/*.test.ts",
      "src/lib/fullScorePedalOttavaTremolo/**/*.test.ts",
      "src/lib/fullScoreArpeggioGlissando/**/*.test.ts",
      "src/lib/fullScoreMultiScopeMarks/**/*.test.ts",
      "src/lib/fullScoreMarkEditing/**/*.test.ts",
      "src/lib/clipboard/**/*.test.ts",
      "src/lib/structuralEditing/**/*.test.ts",
      "src/lib/notationSelection/**/*.test.ts",
      "src/lib/instrumentTopology/**/*.test.ts",
      "src/lib/fullScoreTopology/**/*.test.ts",
      "src/lib/scoreEventEditing/**/*.test.ts",
      "src/lib/fullScoreScoreEvent/**/*.test.ts",
      "src/lib/engravingLayoutEditing/**/*.test.ts",
      "src/lib/fullScoreLayout/**/*.test.ts",
      "src/lib/orchestralSemantics/**/*.test.ts",
      "src/lib/fullScoreGeneration/**/*.test.ts",
      "src/lib/playback/**/*.test.ts",
      "src/lib/pluginHost/**/*.test.ts",
      "src/lib/export/**/*.test.ts",
      "src/lib/collaboration/**/*.test.ts",
      "src/server/collaboration/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      include: ["src/harmony/transposition/**/*.ts"],
      exclude: ["src/harmony/transposition/types.ts"],
      thresholds: {
        lines: 97,
        functions: 100,
        branches: 90,
        statements: 97,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
