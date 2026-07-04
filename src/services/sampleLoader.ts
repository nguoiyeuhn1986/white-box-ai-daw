import {
  DEFAULT_SOUND_FONTS,
  FAMILY_DEFAULT_SAMPLE,
  resolvePlaybackSample,
  SPARSE_SAMPLE_URLS,
  soundFontBaseUrl,
  type SoundFontName,
} from "@/services/sampleManifest";
import type { TrackFamily, Tracks } from "@/types/music";
import { allOrchestraSampleNames } from "@/lib/orchestraInstruments";

type ToneModule = typeof import("tone");
type ToneSampler = import("tone").Sampler;

export interface SampleLoadProgress {
  loaded: number;
  total: number;
  current?: string;
  ready: boolean;
}

let progress: SampleLoadProgress = { loaded: 0, total: 0, ready: false };
const listeners = new Set<(p: SampleLoadProgress) => void>();
const samplerCache = new Map<SoundFontName, ToneSampler>();
const loadPromises = new Map<SoundFontName, Promise<ToneSampler>>();

function notify(): void {
  listeners.forEach((fn) => fn(progress));
}

export function getSampleLoadProgress(): SampleLoadProgress {
  return { ...progress };
}

export function subscribeSampleLoad(listener: (p: SampleLoadProgress) => void): () => void {
  listeners.add(listener);
  listener(progress);
  return () => listeners.delete(listener);
}

export function collectSoundFontsFromTracks(tracks: Tracks): SoundFontName[] {
  const names = new Set<SoundFontName>();
  for (const family of Object.keys(tracks) as TrackFamily[]) {
    names.add(FAMILY_DEFAULT_SAMPLE[family]);
    for (const note of tracks[family]) {
      names.add(resolvePlaybackSample(note.instrument, family));
    }
  }
  if (names.size === 0) {
    DEFAULT_SOUND_FONTS.forEach((n) => names.add(n));
    allOrchestraSampleNames().forEach((n) => names.add(n));
  }
  return [...names];
}

function createSampler(Tone: ToneModule, name: SoundFontName): Promise<ToneSampler> {
  return new Promise((resolve, reject) => {
    const sampler = new Tone.Sampler({
      urls: SPARSE_SAMPLE_URLS,
      baseUrl: soundFontBaseUrl(name),
      attack: 0.005,
      release: 1.4,
      onload: () => resolve(sampler),
      onerror: (err) => reject(err),
    });
  });
}

export async function loadSoundFont(Tone: ToneModule, name: SoundFontName): Promise<ToneSampler> {
  const cached = samplerCache.get(name);
  if (cached) return cached;

  const pending = loadPromises.get(name);
  if (pending) return pending;

  const promise = createSampler(Tone, name)
    .then((sampler) => {
      samplerCache.set(name, sampler);
      loadPromises.delete(name);
      return sampler;
    })
    .catch((err) => {
      loadPromises.delete(name);
      console.warn(`[samples] Failed to load ${name}:`, err);
      throw err;
    });

  loadPromises.set(name, promise);
  return promise;
}

export async function loadSoundFonts(
  Tone: ToneModule,
  names: SoundFontName[]
): Promise<Map<SoundFontName, ToneSampler>> {
  const unique = [...new Set(names)];
  const result = new Map<SoundFontName, ToneSampler>();

  progress = { loaded: 0, total: unique.length, ready: false, current: undefined };
  notify();

  for (const name of unique) {
    progress = { ...progress, current: name };
    notify();
    try {
      const sampler = await loadSoundFont(Tone, name);
      result.set(name, sampler);
    } catch {
      // skip failed instrument; orchestra falls back to synth
    }
    progress = { loaded: progress.loaded + 1, total: unique.length, current: name, ready: false };
    notify();
  }

  progress = { ...progress, ready: true, current: undefined };
  notify();

  return result;
}

export function getCachedSampler(name: SoundFontName): ToneSampler | undefined {
  return samplerCache.get(name);
}

export function getAllCachedSamplers(): Map<SoundFontName, ToneSampler> {
  return new Map(samplerCache);
}

export async function waitForToneBuffers(Tone: ToneModule): Promise<void> {
  await Tone.getContext().resume();
  await Tone.loaded();
}
