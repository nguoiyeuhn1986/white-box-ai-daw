import type { Note } from "@/types/music";
import { getMeasureCount } from "@/lib/notationUtils";
import type { SerializableNote } from "./types";

export function serializeNotes(notes: Note[]): SerializableNote[] {
  return notes.map((n) => ({
    id: n.id,
    pitch: n.pitch,
    time: n.time,
    duration: n.duration,
    velocity: n.velocity,
    instrument: n.instrument ?? "",
  }));
}

/** Lightweight layout estimate — safe for Web Worker offload. */
export function estimateMeasureCount(
  notes: SerializableNote[],
  measureBeats: number,
  minMeasures = 8
): number {
  const mapped = notes.map((n) => ({
    ...n,
    velocity: n.velocity,
  })) as Note[];
  return getMeasureCount(mapped, measureBeats, minMeasures);
}

export function runLayoutWorkerTask(
  notes: SerializableNote[],
  measureBeats: number,
  minMeasures: number
): Promise<number> {
  if (typeof Worker === "undefined") {
    return Promise.resolve(estimateMeasureCount(notes, measureBeats, minMeasures));
  }

  return new Promise((resolve, reject) => {
    try {
      const blob = new Blob(
        [
          `self.onmessage = (e) => {
            const { notes, measureBeats, minMeasures } = e.data;
            let maxEnd = 0;
            for (const n of notes) {
              if (n.velocity <= 0) continue;
              maxEnd = Math.max(maxEnd, n.time + n.duration);
            }
            const count = Math.max(minMeasures, Math.ceil(maxEnd / measureBeats) || minMeasures);
            self.postMessage(count);
          };`,
        ],
        { type: "application/javascript" }
      );
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker.onmessage = (e) => {
        URL.revokeObjectURL(url);
        worker.terminate();
        resolve(e.data as number);
      };
      worker.onerror = (err) => {
        URL.revokeObjectURL(url);
        worker.terminate();
        reject(err);
      };
      worker.postMessage({ notes, measureBeats, minMeasures });
    } catch {
      resolve(estimateMeasureCount(notes, measureBeats, minMeasures));
    }
  });
}

export function workerAvailable(): boolean {
  return typeof Worker !== "undefined";
}
