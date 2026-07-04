export interface LayoutCacheEntry<T> {
  key: string;
  value: T;
  at: number;
}

export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  offsetY: number;
  totalHeight: number;
}

export interface PerformanceMetrics {
  trackCount: number;
  noteCount: number;
  cacheHits: number;
  cacheMisses: number;
  workerAvailable: boolean;
}

export interface SerializableNote {
  id: string;
  pitch: string;
  time: number;
  duration: number;
  velocity: number;
  instrument: string;
}
