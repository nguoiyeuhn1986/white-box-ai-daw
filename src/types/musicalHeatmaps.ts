export interface InstrumentDensityRow {
  family: string;
  label: string;
  percent: number;
  blocks: string;
}

export interface DynamicCurvePoint {
  dynamic: string;
  intensity: number;
}

export interface RegisterHeatmapRow {
  band: "High" | "Mid" | "Low";
  percent: number;
  blocks: string;
}

export interface MusicalHeatmapsSnapshot {
  harmonicTensionStrip: string;
  harmonicTensionValues: number[];
  instrumentDensity: InstrumentDensityRow[];
  dynamicCurve: DynamicCurvePoint[];
  registerHeatmap: RegisterHeatmapRow[];
  measureCount: number;
  hasData: boolean;
}
