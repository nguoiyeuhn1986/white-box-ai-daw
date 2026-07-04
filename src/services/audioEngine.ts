import type { Note, Tracks, TrackFamily } from "@/types/music";
import { beatsToSeconds } from "@/lib/pitchUtils";
import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import {
  createOfflineOrchestraPlayback,
  createOrchestraPlayback,
  triggerSamplerNote,
  type OrchestraPlayback,
} from "@/services/instrumentVoices";
import {
  collectSoundFontsFromTracks,
  loadSoundFont,
  loadSoundFonts,
  subscribeSampleLoad,
  type SampleLoadProgress,
} from "@/services/sampleLoader";
import {
  SPARSE_SAMPLE_URLS,
  resolveNoteDetune,
  resolvePlaybackSample,
  soundFontBaseUrl,
  type SoundFontName,
} from "@/services/sampleManifest";

type ToneModule = typeof import("tone");

let toneModule: ToneModule | null = null;
let orchestra: OrchestraPlayback | null = null;
let animFrame: number | null = null;
let playbackStartMs: number | null = null;
let onTimeUpdate: ((beats: number) => void) | null = null;
let endTimeout: ReturnType<typeof setTimeout> | null = null;

async function getTone(): Promise<ToneModule> {
  if (!toneModule) toneModule = await import("tone");
  return toneModule;
}

export { subscribeSampleLoad, type SampleLoadProgress };

/** Nghe thử một cao độ cụ thể */
export async function previewPitchNote(
  instrumentId: string,
  family: TrackFamily,
  pitch: string
): Promise<void> {
  const Tone = await getTone();
  await Tone.start();
  await Tone.getContext().resume();

  const sampleName = resolvePlaybackSample(instrumentId, family);
  const sampler = await loadSoundFont(Tone, sampleName);
  sampler.disconnect();
  sampler.toDestination();

  const detune = resolveNoteDetune(instrumentId);
  const dur = sampleName === "reverse_cymbal" ? 1.0 : 0.4;
  triggerSamplerNote(sampler, pitch, detune, dur, Tone.now() + 0.02, 0.78);
}

/** Nghe thử một nhạc cụ khi chọn trên thanh công cụ */
export async function previewInstrument(
  instrumentId: string,
  family: TrackFamily
): Promise<void> {
  const Tone = await getTone();
  await Tone.start();
  await Tone.getContext().resume();

  const def = getOrchestraInstrument(instrumentId);
  if (!def) return;

  const sampleName = resolvePlaybackSample(instrumentId, family);
  const sampler = await loadSoundFont(Tone, sampleName);
  sampler.disconnect();
  sampler.toDestination();

  const detune = resolveNoteDetune(instrumentId);
  const pitch = def.previewPitch;
  const dur = sampleName === "reverse_cymbal" ? 1.2 : 0.55;

  triggerSamplerNote(sampler, pitch, detune, dur, Tone.now() + 0.03, 0.82);
}

/** Phát toàn bộ 4 bộ (cả dàn nhạc) */
export async function playFullOrchestra(
  tracks: Tracks,
  tempo: number,
  mixer: Record<TrackFamily, number>,
  onUpdate?: (beats: number) => void
): Promise<void> {
  return playTracks(tracks, tempo, mixer, onUpdate);
}

export async function initAudio(tracks?: Tracks): Promise<void> {
  const Tone = await getTone();
  await Tone.start();
  await Tone.getContext().resume();
  Tone.getDestination().volume.value = 0;

  if (tracks) {
    const names = collectSoundFontsFromTracks(tracks);
    await loadSoundFonts(Tone, names);
  }
}

export function getTotalBeats(tracks: Tracks): number {
  const all = (Object.keys(tracks) as TrackFamily[]).flatMap((f) => tracks[f]);
  if (all.length === 0) return 16;
  return Math.max(16, ...all.map((n) => n.time + n.duration));
}

function scheduleNotes(
  allNotes: (Note & { family: TrackFamily })[],
  playback: OrchestraPlayback,
  tempo: number,
  audioStart: number
): void {
  allNotes.forEach((note) => {
    const when = audioStart + beatsToSeconds(note.time, tempo);
    const dur = Math.max(0.08, beatsToSeconds(note.duration, tempo));
    playback.playNote(note, when, dur);
  });
}

export async function playTracks(
  tracks: Tracks,
  tempo: number,
  mixer: Record<TrackFamily, number>,
  onUpdate?: (beats: number) => void
): Promise<void> {
  const Tone = await getTone();
  await initAudio(tracks);

  const allNotes: (Note & { family: TrackFamily })[] = [];
  (Object.keys(tracks) as TrackFamily[]).forEach((family) => {
    tracks[family].forEach((note) => allNotes.push({ ...note, family }));
  });

  if (allNotes.length === 0) return;

  stopPlayback();

  orchestra = await createOrchestraPlayback(Tone, tracks);

  onTimeUpdate = onUpdate ?? null;
  const maxEnd = getTotalBeats(tracks);
  const durationSec = beatsToSeconds(maxEnd, tempo) + 0.5;

  (Object.keys(mixer) as TrackFamily[]).forEach((family) => {
    orchestra?.setMixerLevel(family, mixer[family]);
  });

  const audioStart = Tone.now() + 0.12;
  scheduleNotes(allNotes, orchestra, tempo, audioStart);

  playbackStartMs = performance.now();

  return new Promise((resolve) => {
    const tick = () => {
      if (!playbackStartMs) return;
      const elapsedSec = (performance.now() - playbackStartMs) / 1000;
      const elapsedBeats = Math.min(maxEnd, (elapsedSec * tempo) / 60);
      onTimeUpdate?.(elapsedBeats);

      if (elapsedSec < durationSec) {
        animFrame = requestAnimationFrame(tick);
      } else {
        onTimeUpdate?.(0);
        playbackStartMs = null;
        resolve();
      }
    };
    animFrame = requestAnimationFrame(tick);

    endTimeout = setTimeout(() => {
      if (animFrame) cancelAnimationFrame(animFrame);
      animFrame = null;
      playbackStartMs = null;
      onTimeUpdate?.(0);
      resolve();
    }, durationSec * 1000 + 200);
  });
}

export function stopPlayback(): void {
  if (animFrame) cancelAnimationFrame(animFrame);
  animFrame = null;
  if (endTimeout) clearTimeout(endTimeout);
  endTimeout = null;
  playbackStartMs = null;

  orchestra?.releaseAll();
  orchestra = null;

  onTimeUpdate?.(0);
  onTimeUpdate = null;
}

async function loadOfflineSamplers(Tone: ToneModule, names: SoundFontName[]) {
  const samplers = new Map<SoundFontName, import("tone").Sampler>();
  await Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const sampler = new Tone.Sampler({
            urls: SPARSE_SAMPLE_URLS,
            baseUrl: soundFontBaseUrl(name),
            attack: 0.005,
            release: 1.4,
            onload: () => {
              samplers.set(name, sampler);
              resolve();
            },
            onerror: (err) => reject(err),
          });
        })
    )
  );
  return samplers;
}

export async function exportAudioOffline(
  tracks: Tracks,
  tempo: number,
  mixer?: Record<TrackFamily, number>
): Promise<Blob> {
  const Tone = await getTone();
  await Tone.start();

  const allNotes: (Note & { family: TrackFamily })[] = [];
  (Object.keys(tracks) as TrackFamily[]).forEach((family) => {
    tracks[family].forEach((note) => allNotes.push({ ...note, family }));
  });

  const maxEnd = getTotalBeats(tracks);
  const durationSec = beatsToSeconds(maxEnd, tempo) + 0.5;
  const soundFontNames = collectSoundFontsFromTracks(tracks);

  const buffer = await Tone.Offline(async () => {
    const offlineSamplers = await loadOfflineSamplers(Tone, soundFontNames);
    const playback = createOfflineOrchestraPlayback(Tone, offlineSamplers);

    if (mixer) {
      (Object.keys(mixer) as TrackFamily[]).forEach((family) => {
        playback.setMixerLevel(family, mixer[family]);
      });
    }

    scheduleNotes(allNotes, playback, tempo, Tone.now() + 0.05);
  }, durationSec);

  const wav = bufferToWav(buffer.get() as AudioBuffer);
  return new Blob([wav], { type: "audio/wav" });
}

function bufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bitDepth = 16;
  const samples = buffer.length;
  const blockAlign = (numChannels * bitDepth) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return arrayBuffer;
}

function writeString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
}
