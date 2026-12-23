/**
 * Yolculuğun kısık ortam sesi: dalga, martı, vapur düdüğü, tramvay çanı, şehrin uğultusu.
 * Ses dosyası yoktur, hepsi tarayıcıda üretilir. Yalnızca yolculuk sürerken ve ses ayarı açıkken çalar.
 */
import { context } from "./sound";

export interface Around {
  /** Yürürken "walk", araçta aracın türü. */
  on: "walk" | "sea" | "tram" | "train" | "road";
  night: boolean;
  paused: boolean;
}

const LOUD = 0.5;

/** Birkaç saniyelik, başı sonuna uyan hışırtı. */
function hiss(audio: AudioContext, brown: number): AudioBuffer {
  const n = audio.sampleRate * 4;
  const buffer = audio.createBuffer(1, n, audio.sampleRate);
  const data = buffer.getChannelData(0);
  let low = 0;
  for (let i = 0; i < n; i++) {
    low += (Math.random() * 2 - 1 - low) * brown;
    data[i] = low;
  }
  const join = 4000;
  for (let i = 0; i < join; i++) data[i] = (data[i] * i + data[n - join + i] * (join - i)) / join;
  const top = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < n; i++) data[i] /= top;
  return buffer;
}

export class Ambience {
  private audio = context();
  private out: GainNode;
  private sea: GainNode;
  private city: GainNode;
  private hum: GainNode;
  private sources: AudioScheduledSourceNode[] = [];
  private around: Around | null = null;
  private gulls = 0;

  constructor() {
    const { audio } = this;
    void audio.resume();
    this.out = audio.createGain();
    this.out.gain.value = 0;
    this.out.gain.setTargetAtTime(LOUD, audio.currentTime, 0.8);
    this.out.connect(audio.destination);
    const loop = (brown: number, cut: number, type: BiquadFilterType) => {
      const source = audio.createBufferSource();
      source.buffer = hiss(audio, brown);
      source.loop = true;
      const filter = audio.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = cut;
      const gain = audio.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(this.out);
      source.start();
      this.sources.push(source);
      return { gain, filter };
    };
    const sea = loop(0.08, 620, "lowpass");
    this.sea = sea.gain;
    // Dalganın gelişi gidişi
    const swell = audio.createOscillator();
    swell.frequency.value = 0.13;
    const depth = audio.createGain();
    depth.gain.value = 330;
    swell.connect(depth).connect(sea.filter.frequency);
    swell.start();
    this.sources.push(swell);
    this.city = loop(0.02, 260, "lowpass").gain;
    const engine = audio.createOscillator();
    engine.type = "triangle";
    engine.frequency.value = 48;
    this.hum = audio.createGain();
    this.hum.gain.value = 0;
    engine.connect(this.hum).connect(this.out);
    engine.start();
    this.sources.push(engine);
  }

  private to(gain: GainNode, value: number) {
    gain.gain.setTargetAtTime(value, this.audio.currentTime, 0.6);
  }

  set(next: Around) {
    const before = this.around;
    this.around = next;
    const quiet = next.paused ? 0 : 1;
    this.to(this.sea, quiet * { sea: 0.42, walk: 0.1, tram: 0.03, train: 0, road: 0.03 }[next.on]);
    this.to(this.city, quiet * { sea: 0.05, walk: 0.3, tram: 0.34, train: 0.42, road: 0.4 }[next.on]);
    this.to(this.hum, quiet * { sea: 0.16, walk: 0, tram: 0.05, train: 0.1, road: 0.12 }[next.on]);
    if (before?.on !== next.on) {
      if (next.on === "sea") this.horn();
      else if (before?.on === "sea") this.horn(0.55);
      if (next.on === "tram") this.bell();
    }
    clearTimeout(this.gulls);
    if (!next.paused && !next.night && (next.on === "sea" || next.on === "walk")) this.call(next.on === "sea" ? 1 : 0.45);
  }

  /** Martılar düzensiz aralıklarla bağırır. */
  private call(loud: number) {
    this.gulls = window.setTimeout(() => {
      const at = this.audio.currentTime;
      const cries = 2 + Math.floor(Math.random() * 4);
      const pitch = 1150 + Math.random() * 450;
      const far = 0.35 + Math.random() * 0.65;
      for (let i = 0; i < cries; i++) this.cry(at + i * (0.2 + Math.random() * 0.06), pitch * (1 - i * 0.03), 0.07 * loud * far);
      this.call(loud);
    }, 1800 + Math.random() * 4200);
  }
  private cry(at: number, pitch: number, loud: number) {
    const { audio } = this;
    const tone = audio.createOscillator();
    tone.type = "sawtooth";
    tone.frequency.setValueAtTime(pitch * 0.82, at);
    tone.frequency.linearRampToValueAtTime(pitch * 1.18, at + 0.05);
    tone.frequency.exponentialRampToValueAtTime(pitch * 0.72, at + 0.19);
    const throat = audio.createBiquadFilter();
    throat.type = "bandpass";
    throat.frequency.value = pitch * 1.7;
    throat.Q.value = 3.2;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0004, at + 0.2);
    tone.connect(throat).connect(gain).connect(this.out);
    tone.start(at);
    tone.stop(at + 0.22);
  }

  /** Vapur düdüğü: üç pes ses, yavaşça dolup söner. */
  private horn(seconds = 1.5) {
    const { audio } = this;
    const at = audio.currentTime + 0.25;
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(260, at);
    filter.frequency.linearRampToValueAtTime(720, at + 0.3);
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.2, at + 0.22);
    gain.gain.setValueAtTime(0.2, at + seconds);
    gain.gain.exponentialRampToValueAtTime(0.0006, at + seconds + 0.9);
    filter.connect(gain).connect(this.out);
    for (const frequency of [116.5, 146.8, 174.6]) {
      const tone = audio.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.value = frequency;
      const part = audio.createGain();
      part.gain.value = 0.34;
      tone.connect(part).connect(filter);
      tone.start(at);
      tone.stop(at + seconds + 1);
    }
  }

  /** Tramvay çanı: iki çın. */
  private bell() {
    const { audio } = this;
    for (const start of [0.2, 0.52]) {
      const at = audio.currentTime + start;
      [1, 2.76, 5.4].forEach((ratio, i) => {
        const tone = audio.createOscillator();
        tone.frequency.value = 940 * ratio;
        const gain = audio.createGain();
        gain.gain.setValueAtTime([0.13, 0.06, 0.025][i], at);
        gain.gain.exponentialRampToValueAtTime(0.0004, at + [1.1, 0.6, 0.3][i]);
        tone.connect(gain).connect(this.out);
        tone.start(at);
        tone.stop(at + 1.2);
      });
    }
  }

  stop() {
    clearTimeout(this.gulls);
    this.out.gain.setTargetAtTime(0, this.audio.currentTime, 0.25);
    setTimeout(() => {
      for (const s of this.sources) s.stop();
      this.out.disconnect();
    }, 1200);
  }
}
