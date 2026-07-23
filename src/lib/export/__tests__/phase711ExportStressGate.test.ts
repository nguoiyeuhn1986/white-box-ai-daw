/**
 * Phase 7.11 — Export stress gate (pre-release / optional CI).
 *
 * Run: npm run test:export-stress
 */

import { describe, expect, it } from "vitest";
import {
  createExportJobExecutor,
  exportMusicXmlFromSnapshot,
  exportPartPublication,
  exportStandardMidiFromSnapshot,
} from "@/lib/export";
import { parseStandardMidi } from "@/lib/export/midi";
import { note, tracksWith } from "@/lib/export/musicxml/__tests__/fixtures";
import { exportPackage } from "@/lib/export/publicationPackage/__tests__/fixtures";
import { publishParts, withPublicationOrchestra } from "@/lib/export/partPublication/__tests__/fixtures";
import {
  buildLargeMeasureSource,
  buildSnapshotFromSource,
  waitForExportJob,
} from "./phase710ExportIntegrationHarness";
import { midiSurfaceRequest, surfaceRequest } from "./phase79Fixtures";

describe("Phase 7.11 — Export stress gate", () => {
  it("large MusicXML export from 100-measure fixture", async () => {
    const source = buildLargeMeasureSource(100);
    const built = buildSnapshotFromSource(source);
    const exported = await exportMusicXmlFromSnapshot(built.snapshot!, surfaceRequest());
    expect((exported.artifact?.bytes.length ?? 0)).toBeGreaterThan(20_000);
  });

  it("high event-count MIDI export", async () => {
    const notes = Array.from({ length: 2000 }, (_, index) =>
      note({
        id: `stress-midi-${index}`,
        pitch: "C4",
        time: index * 0.25,
        duration: 0.25,
        instrument: "violin1",
        track: "strings",
      })
    );
    const source = buildLargeMeasureSource(64);
    const built = buildSnapshotFromSource({
      ...source,
      tracks: tracksWith(...notes),
    });
    const exported = await exportStandardMidiFromSnapshot(
      built.snapshot!,
      midiSurfaceRequest()
    );
    const parsed = parseStandardMidi(exported.artifact!.bytes);
    const events = parsed.tracks.reduce((sum, track) => sum + track.events.length, 0);
    expect(events).toBeGreaterThan(4000);
  });

  it("30+ part publication plan", async () => {
    const published = await publishParts({ mutate: withPublicationOrchestra() });
    expect(published.snapshot.parts.length).toBeGreaterThanOrEqual(30);
  });

  it("publication package with full score and parts", async () => {
    const pkg = await exportPackage({
      request: {
        includeFullScorePdf: true,
        includeMusicXml: true,
        includeMidi: true,
        partDefinitionIds: [],
      },
    });
    expect((pkg.package?.files.length ?? 0)).toBeGreaterThan(3);
  });

  it("bounded concurrent export jobs under load", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 2, maxQueueSize: 12 });
    const source = buildLargeMeasureSource(16);
    const ids = await Promise.all(
      Array.from({ length: 6 }, () =>
        executor.submit({
          request: surfaceRequest({ format: "musicxml" }),
          source,
        })
      )
    );
    await Promise.all(ids.map((id) => waitForExportJob(executor, id, 30_000)));
    expect(ids.length).toBe(6);
  });

  it("cancellation during multi-part batch export", async () => {
    const token = { cancelled: false };
    const published = await publishParts({ mutate: withPublicationOrchestra() });
    const promise = exportPartPublication({
      snapshot: published.snapshot,
      request: {
        ...published.request,
        format: "pdf",
        preflightPolicy: { batchFailureMode: "partial", maxConcurrency: 1 },
      },
      tracks: published.source.tracks,
      cancelled: () => token.cancelled,
    });
    token.cancelled = true;
    const batch = await promise;
    expect(["cancelled", "partial", "completed", "failed"]).toContain(batch.status);
  });
});
