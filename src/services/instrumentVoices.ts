import type { Note, TrackFamily } from "@/types/music";
import { midiToPitch, pitchToMidi } from "@/lib/pitchUtils";
import {
  resolvePlaybackSample,
  resolveNoteDetune,
  SAMPLE_TO_FAMILY,
  type SoundFontName,
} from "@/services/sampleManifest";
import {
  getCachedSampler,
  loadSoundFonts,
  type SampleLoadProgress,
} from "@/services/sampleLoader";
import type { Tracks } from "@/types/music";

type ToneModule = typeof import("tone");

export interface FamilyVoice {
  releaseAll(): void;
  setMixerLevel(level0to100: number): void;
  playNote(note: Note, when: number, durationSec: number): void;
}

function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(1e-6, gain));
}

function clampVel(velocity: number): number {
  return Math.max(0.15, Math.min(1, velocity / 127));
}

export function triggerSamplerNote(
  sampler: import("tone").Sampler,
  pitch: string,
  detuneCents: number,
  durationSec: number,
  when: number,
  velocity: number
): void {
  let notePitch = pitch;
  if (Math.abs(detuneCents) >= 0.5) {
    const midi = pitchToMidi(pitch) + detuneCents / 100;
    notePitch = midiToPitch(Math.round(midi));
  }
  sampler.triggerAttackRelease(notePitch, durationSec, when, velocity);
}

function inst(note: Note): string {
  return note.instrument?.toLowerCase() ?? "";
}

// ─── Synth fallback voices (used when samples fail to load) ─────────────────

function createStringsVoice(Tone: ToneModule): FamilyVoice {
  const reverb = new Tone.Reverb({ decay: 3, wet: 0.32 });
  const chorus = new Tone.Chorus({ frequency: 1.8, delayTime: 4.2, depth: 0.65, wet: 0.5 });
  chorus.start();
  const filter = new Tone.Filter({ type: "lowpass", frequency: 4200, Q: 0.8 });
  const gain = new Tone.Volume(-2);
  const synth = new Tone.PolySynth(Tone.AMSynth, {
    harmonicity: 2.5,
    oscillator: { type: "sine" },
    envelope: { attack: 0.32, decay: 0.18, sustain: 0.78, release: 1.6 },
    modulation: { type: "triangle" },
    modulationEnvelope: { attack: 0.25, decay: 0.12, sustain: 0.45, release: 1.0 },
  });
  synth.chain(filter, chorus, reverb, gain, Tone.getDestination());
  return {
    releaseAll: () => synth.releaseAll(),
    setMixerLevel: (level) => { gain.volume.value = gainToDb(level / 100); },
    playNote(note, when, durationSec) {
      const pitch = midiToPitch(pitchToMidi(note.pitch));
      synth.triggerAttackRelease(pitch, durationSec, when, clampVel(note.velocity));
    },
  };
}

function createWoodwindsVoice(Tone: ToneModule): FamilyVoice {
  const reverb = new Tone.Reverb({ decay: 1.8, wet: 0.22 });
  const filter = new Tone.Filter({ type: "lowpass", frequency: 3600, Q: 1.4 });
  const gain = new Tone.Volume(-1);
  const synth = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "triangle" },
    envelope: { attack: 0.14, decay: 0.2, sustain: 0.62, release: 1.8 },
  });
  synth.chain(filter, reverb, gain, Tone.getDestination());
  return {
    releaseAll: () => synth.releaseAll(),
    setMixerLevel: (level) => { gain.volume.value = gainToDb(level / 100); },
    playNote(note, when, durationSec) {
      const pitch = midiToPitch(pitchToMidi(note.pitch));
      synth.triggerAttackRelease(pitch, durationSec, when, clampVel(note.velocity) * 0.9);
    },
  };
}

function createBrassVoice(Tone: ToneModule): FamilyVoice {
  const reverb = new Tone.Reverb({ decay: 2.2, wet: 0.25 });
  const filter = new Tone.Filter({ type: "lowpass", frequency: 3800, Q: 0.9 });
  const gain = new Tone.Volume(-1);
  const synth = new Tone.PolySynth(Tone.FMSynth, {
    harmonicity: 1,
    modulationIndex: 10,
    oscillator: { type: "sine" },
    envelope: { attack: 0.09, decay: 0.18, sustain: 0.58, release: 0.85 },
    modulation: { type: "square" },
    modulationEnvelope: { attack: 0.07, decay: 0.22, sustain: 0.28, release: 0.45 },
  });
  synth.chain(filter, reverb, gain, Tone.getDestination());
  return {
    releaseAll: () => synth.releaseAll(),
    setMixerLevel: (level) => { gain.volume.value = gainToDb(level / 100); },
    playNote(note, when, durationSec) {
      const pitch = midiToPitch(pitchToMidi(note.pitch));
      synth.triggerAttackRelease(pitch, durationSec, when, clampVel(note.velocity));
    },
  };
}

function createPercussionVoice(Tone: ToneModule): FamilyVoice {
  const gain = new Tone.Volume(0);
  const timpani = new Tone.PolySynth(Tone.MembraneSynth, {
    pitchDecay: 0.06,
    octaves: 5,
    oscillator: { type: "sine" },
    envelope: { attack: 0.001, decay: 0.35, sustain: 0.02, release: 0.6 },
  });
  const cymbal = new Tone.PolySynth(Tone.MetalSynth, {
    harmonicity: 5.1,
    modulationIndex: 28,
    resonance: 3800,
    octaves: 1.6,
    envelope: { attack: 0.001, decay: 1.4, sustain: 0, release: 1.8 },
  });
  timpani.connect(gain);
  cymbal.connect(gain);
  gain.toDestination();
  return {
    releaseAll: () => { timpani.releaseAll(); cymbal.releaseAll(); },
    setMixerLevel: (level) => { gain.volume.value = gainToDb(level / 100); },
    playNote(note, when, durationSec) {
      const vel = clampVel(note.velocity);
      if (inst(note).includes("cymbal")) {
        cymbal.triggerAttackRelease("G4", Math.min(durationSec, 2.5), when, vel);
        return;
      }
      const pitch = midiToPitch(pitchToMidi(note.pitch));
      timpani.triggerAttackRelease(pitch, durationSec, when, vel);
    },
  };
}

function createSynthFamilyVoice(Tone: ToneModule, family: TrackFamily): FamilyVoice {
  switch (family) {
    case "strings": return createStringsVoice(Tone);
    case "woodwinds": return createWoodwindsVoice(Tone);
    case "brass": return createBrassVoice(Tone);
    case "percussion": return createPercussionVoice(Tone);
  }
}

// ─── Sample-based orchestra engine ──────────────────────────────────────────

export interface OrchestraPlayback {
  releaseAll(): void;
  setMixerLevel(family: TrackFamily, level0to100: number): void;
  playNote(note: Note & { family: TrackFamily }, when: number, durationSec: number): void;
  usesSamples: boolean;
}

export async function createOrchestraPlayback(
  Tone: ToneModule,
  tracks: Tracks
): Promise<OrchestraPlayback> {
  const families: TrackFamily[] = ["strings", "woodwinds", "brass", "percussion"];
  const familyBuses = {} as Record<TrackFamily, import("tone").Volume>;
  const familyReverb = new Tone.Reverb({ decay: 2.5, wet: 0.18 });
  await familyReverb.generate();

  for (const family of families) {
    const bus = new Tone.Volume(0);
    bus.chain(familyReverb, Tone.getDestination());
    familyBuses[family] = bus;
  }

  const soundFontNames = new Set<SoundFontName>();
  for (const family of families) {
    for (const note of tracks[family]) {
      soundFontNames.add(resolvePlaybackSample(note.instrument, family));
    }
  }

  const loaded = await loadSoundFonts(Tone, [...soundFontNames]);
  const connected = new Set<SoundFontName>();
  const synthFallback = {} as Record<TrackFamily, FamilyVoice | null>;
  const usesSamples = loaded.size > 0;

  for (const [name, sampler] of loaded) {
    const family = SAMPLE_TO_FAMILY[name];
    if (!connected.has(name)) {
      sampler.disconnect();
      sampler.connect(familyBuses[family]);
      sampler.volume.value = name === "reverse_cymbal" ? -4 : -6;
      connected.add(name);
    }
  }

  for (const family of families) {
    synthFallback[family] = usesSamples ? null : createSynthFamilyVoice(Tone, family);
  }

  return {
    usesSamples,
    releaseAll() {
      for (const sampler of loaded.values()) sampler.releaseAll();
      for (const family of families) synthFallback[family]?.releaseAll();
    },
    setMixerLevel(family, level) {
      familyBuses[family].volume.value = gainToDb(level / 100);
      synthFallback[family]?.setMixerLevel(level);
    },
    playNote(note, when, durationSec) {
      const sampleName = resolvePlaybackSample(note.instrument, note.family);
      const sampler = loaded.get(sampleName) ?? getCachedSampler(sampleName);

      if (sampler) {
        const pitch = midiToPitch(pitchToMidi(note.pitch));
        const vel = clampVel(note.velocity);
        const detune = resolveNoteDetune(note.instrument ?? "");
        const dur =
          sampleName === "reverse_cymbal"
            ? Math.min(durationSec, 2.5)
            : durationSec;
        triggerSamplerNote(sampler, pitch, detune, dur, when, vel);
        return;
      }

      const fallback = synthFallback[note.family];
      if (fallback) fallback.playNote(note, when, durationSec);
    },
  };
}

export function createOfflineOrchestraPlayback(
  Tone: ToneModule,
  cachedSamplers: Map<SoundFontName, import("tone").Sampler>
): OrchestraPlayback {
  const families: TrackFamily[] = ["strings", "woodwinds", "brass", "percussion"];
  const familyBuses = {} as Record<TrackFamily, import("tone").Volume>;

  for (const family of families) {
    const bus = new Tone.Volume(0);
    bus.toDestination();
    familyBuses[family] = bus;
  }

  const routed = new Set<SoundFontName>();
  for (const [name, sampler] of cachedSamplers) {
    if (routed.has(name)) continue;
    sampler.disconnect();
    sampler.connect(familyBuses[SAMPLE_TO_FAMILY[name]]);
    routed.add(name);
  }

  return {
    usesSamples: cachedSamplers.size > 0,
    releaseAll() {
      for (const sampler of cachedSamplers.values()) sampler.releaseAll();
    },
    setMixerLevel(family, level) {
      familyBuses[family].volume.value = gainToDb(level / 100);
    },
    playNote(note, when, durationSec) {
      const sampleName = resolvePlaybackSample(note.instrument, note.family);
      const sampler = cachedSamplers.get(sampleName);
      if (!sampler) return;
      const pitch = midiToPitch(pitchToMidi(note.pitch));
      const detune = resolveNoteDetune(note.instrument ?? "");
      const dur = sampleName === "reverse_cymbal" ? Math.min(durationSec, 2.5) : durationSec;
      triggerSamplerNote(sampler, pitch, detune, dur, when, clampVel(note.velocity));
    },
  };
}

export type { SampleLoadProgress };

export function createAllFamilyVoices(Tone: ToneModule): Record<TrackFamily, FamilyVoice> {
  const families: TrackFamily[] = ["strings", "woodwinds", "brass", "percussion"];
  return families.reduce(
    (acc, family) => {
      acc[family] = createSynthFamilyVoice(Tone, family);
      return acc;
    },
    {} as Record<TrackFamily, FamilyVoice>
  );
}
