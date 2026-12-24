/** Sürülen aracın bütün sesi: motor, lastik, ray, su, korna, kapı, marş. Ses dosyası yoktur, hepsi burada üretilir. */
import { context } from "../alive/sound";
import { blend, engineLoop, type Voice, VOICES, type VoiceId } from "./engine";

/** Korna: notalar (Hz), dalga ve uzunluk. */
const HORNS: Record<VoiceId, { notes: number[]; wave: OscillatorType; long: number; breath?: number }> = {
  taksi: { notes: [420, 526], wave: "square", long: 0.34 },
  charger: { notes: [311, 392, 466], wave: "sawtooth", long: 0.62 },
  mustang: { notes: [349, 440], wave: "sawtooth", long: 0.5 },
  sahin: { notes: [523, 659, 784], wave: "square", long: 0.7, breath: 0.12 },
  accord: { notes: [392, 494], wave: "square", long: 0.36 },
  broadway: { notes: [466], wave: "square", long: 0.3 },
  tesla: { notes: [440, 554], wave: "triangle", long: 0.42 },
  minibus: { notes: [370, 466], wave: "square", long: 0.5 },
  dolmus: { notes: [370, 440], wave: "square", long: 0.28 },
  otobus: { notes: [185, 233, 311], wave: "sawtooth", long: 0.75, breath: 0.16 },
  metrobus: { notes: [196, 247, 330], wave: "sawtooth", long: 0.75, breath: 0.16 },
  tren: { notes: [330, 415], wave: "sawtooth", long: 0.9, breath: 0.1 },
  tramvay: { notes: [940, 2594], wave: "sine", long: 0.9 },
  vapur: { notes: [116.5, 146.8, 174.6], wave: "sawtooth", long: 1.9, breath: 0.2 },
  teleferik: { notes: [660], wave: "sine", long: 0.5 },
};
const RAIL = new Set<VoiceId>(["tren", "tramvay", "teleferik"]);

export interface Hearing {
  on: boolean;
  rpm: number;
  load: number;
  gear: number;
  speed: number;
  slip: number;
  paved: boolean;
  braking: boolean;
}
interface Layer {
  gain: GainNode;
  source: AudioBufferSourceNode;
}

/** Üretilen döngüler; aynı arabaya dönünce yeniden hesaplanmaz. */
const shelf = new Map<VoiceId, { load: AudioBuffer[]; coast: AudioBuffer[] }>();
function loops(audio: AudioContext, id: VoiceId, v: Voice) {
  const known = shelf.get(id);
  if (known) return known;
  const rate = Math.min(audio.sampleRate, 32000);
  const make = (load: boolean) =>
    v.rpms.map((rpm) => {
      const data = engineLoop(v, rpm, load, rate);
      const buffer = audio.createBuffer(1, data.length, rate);
      buffer.getChannelData(0).set(data);
      return buffer;
    });
  const made = { load: make(true), coast: make(false) };
  shelf.set(id, made);
  return made;
}

export class CarSound {
  private audio = context();
  private out: GainNode;
  private noise: AudioBuffer;
  private road: { filter: BiquadFilterNode; gain: GainNode };
  private skid: { filter: BiquadFilterNode; gain: GainNode };
  private wind: { filter: BiquadFilterNode; gain: GainNode };
  private steady: AudioScheduledSourceNode[] = [];

  private id: VoiceId = "taksi";
  private voice: Voice | null = null;
  private motor: { gain: GainNode; filter: BiquadFilterNode; load: Layer[]; coast: Layer[] } | null = null;
  /** Elektrik motoru ve tren invertörü. */
  private whine: { tones: OscillatorNode[]; parts: GainNode[]; gain: GainNode } | null = null;
  private awake = 0;
  private gear = 0;
  private fed = 0;
  private stopped = true;
  private joints = 0;

  constructor(id: VoiceId) {
    const { audio } = this;
    void audio.resume();
    this.out = audio.createGain();
    this.out.gain.value = 0;
    // Üst üste binen sesler patlamasın.
    const guard = audio.createDynamicsCompressor();
    guard.threshold.value = -14;
    guard.ratio.value = 5;
    this.out.connect(guard).connect(audio.destination);
    this.noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.road = this.hiss("lowpass", 500);
    this.skid = this.hiss("bandpass", 1500);
    this.skid.filter.Q.value = 3.4;
    this.wind = this.hiss("bandpass", 700);
    this.become(id);
  }

  private hiss(type: BiquadFilterType, cut: number) {
    const source = this.audio.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = this.audio.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = cut;
    const gain = this.audio.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.out);
    source.start(0, Math.random());
    this.steady.push(source);
    return { filter, gain };
  }

  /** Başka bir araca geçer; eski motor susar. */
  become(id: VoiceId) {
    const { audio } = this;
    this.quit();
    this.id = id;
    this.voice = VOICES[id] ?? null;
    this.awake = 0;
    if (this.voice) {
      const { load, coast } = loops(audio, id, this.voice);
      const gain = audio.createGain();
      gain.gain.value = 0;
      const filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 900;
      filter.connect(gain).connect(this.out);
      const layer = (buffer: AudioBuffer): Layer => {
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const part = audio.createGain();
        part.gain.value = 0;
        source.connect(part).connect(filter);
        source.start(0, Math.random() * buffer.duration);
        return { gain: part, source };
      };
      this.motor = { gain, filter, load: load.map(layer), coast: coast.map(layer) };
    } else {
      const gain = audio.createGain();
      gain.gain.value = 0;
      gain.connect(this.out);
      const parts = (this.id === "tesla" ? ["sine", "sine", "triangle"] : ["triangle", "sawtooth", "sine"]).map((type) => {
        const tone = audio.createOscillator();
        tone.type = type as OscillatorType;
        tone.frequency.value = 60;
        const part = audio.createGain();
        part.gain.value = 0;
        tone.connect(part).connect(gain);
        tone.start();
        return { tone, part };
      });
      this.whine = { tones: parts.map((p) => p.tone), parts: parts.map((p) => p.part), gain };
    }
  }
  private quit() {
    const at = this.audio.currentTime;
    if (this.motor) {
      const { gain, load, coast } = this.motor;
      gain.gain.setTargetAtTime(0, at, 0.04);
      for (const l of [...load, ...coast]) l.source.stop(at + 0.3);
      setTimeout(() => gain.disconnect(), 400);
    }
    if (this.whine) {
      const { gain, tones } = this.whine;
      gain.gain.setTargetAtTime(0, at, 0.04);
      for (const t of tones) t.stop(at + 0.3);
      setTimeout(() => gain.disconnect(), 400);
    }
    this.motor = this.whine = null;
  }

  /** Kontağı çevirir. @returns motorun tutuştuğu an, saniye sonra */
  start(): number {
    const at = this.audio.currentTime + 0.05;
    const long = this.voice?.crank ?? 0;
    this.out.gain.setTargetAtTime(0.55, at, 0.02);
    if (!long) {
      // Elektriklide marş yoktur: iki yumuşak nota "hazır" der.
      if (this.id === "tesla") [659, 988].forEach((f, i) => this.note(f, at + i * 0.14, 0.32, 0.1, "sine"));
      this.awake = this.audio.currentTime + 0.1;
      return 0.1;
    }
    // Marş motoru: kompresyona takıla takıla döner
    const beat = this.id === "broadway" ? 0.15 : this.id === "charger" || this.id === "otobus" ? 0.17 : 0.125;
    for (let t = 0; t < long; t += beat) {
      const wobble = 1 + 0.06 * Math.sin(t * 9);
      const tone = this.audio.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.setValueAtTime(128 * wobble, at + t);
      tone.frequency.linearRampToValueAtTime(82 * wobble, at + t + beat * 0.8);
      const gain = this.audio.createGain();
      gain.gain.setValueAtTime(0.001, at + t);
      gain.gain.linearRampToValueAtTime(0.13, at + t + beat * 0.3);
      gain.gain.linearRampToValueAtTime(0.02, at + t + beat * 0.95);
      const filter = this.audio.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 460;
      filter.Q.value = 0.7;
      tone.connect(filter).connect(gain).connect(this.out);
      tone.start(at + t);
      tone.stop(at + t + beat);
    }
    this.awake = at + long;
    if (this.voice!.pops > 0.5) this.burst(at + long + 0.05, 0.5);
    return long;
  }

  private note(frequency: number, at: number, long: number, loud: number, wave: OscillatorType) {
    const tone = this.audio.createOscillator();
    tone.type = wave;
    tone.frequency.value = frequency;
    const gain = this.audio.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + long);
    tone.connect(gain).connect(this.out);
    tone.start(at);
    tone.stop(at + long + 0.02);
  }

  /** Kısa bir hışırtı: patlama, hava freni, kapı pistonu. */
  private puff(at: number, long: number, loud: number, from: number, to: number, type: BiquadFilterType = "bandpass") {
    const source = this.audio.createBufferSource();
    source.buffer = this.noise;
    const filter = this.audio.createBiquadFilter();
    filter.type = type;
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + long);
    const gain = this.audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0006, at + long);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(at, Math.random());
    source.stop(at + long + 0.02);
  }
  /** Egzoz patlaması. */
  private burst(at: number, loud: number) {
    this.puff(at, 0.09, 0.5 * loud, 900, 160, "lowpass");
    this.note(74, at, 0.09, 0.3 * loud, "triangle");
  }

  update(h: Hearing) {
    const at = this.audio.currentTime;
    const { voice } = this;
    this.out.gain.setTargetAtTime(h.on ? 0.55 : 0, at, 0.1);
    const lit = at >= this.awake && this.awake > 0;
    if (this.motor && voice) {
      const near = blend(voice.rpms, Math.max(h.rpm, voice.rpms[0] * 0.9));
      const push = Math.min(1, h.load);
      near.forEach(({ gain, speed }, i) => {
        for (const [layer, share] of [[this.motor!.load[i], Math.sin((push * Math.PI) / 2)], [this.motor!.coast[i], Math.cos((push * Math.PI) / 2)]] as const) {
          layer.source.playbackRate.setTargetAtTime(speed, at, 0.02);
          layer.gain.gain.setTargetAtTime(gain * share, at, 0.03);
        }
      });
      const turn = Math.min(1.1, h.rpm / voice.rpms[voice.rpms.length - 1]);
      this.motor.filter.frequency.setTargetAtTime(700 + push * 2600 + turn * 3800, at, 0.05);
      this.motor.gain.gain.setTargetAtTime(lit ? voice.loud * (0.26 + push * 0.24 + turn * 0.16) : 0, at, 0.04);
      // Vites değişince ince bir "tık"; gaz kesilince Şahin'in egzozu patlar.
      if (h.gear > 0 && this.gear > 0 && h.gear !== this.gear && voice.knock < 0.4) this.puff(at, 0.05, 0.1, 1900, 900);
      if (voice.pops && lit) {
        const lifted = this.fed > 0.6 && h.load < 0.25;
        if (lifted && turn > 0.5) for (let i = 0; i < 1 + voice.pops * 0.5; i++) if (Math.random() < 0.75) this.burst(at + 0.05 + i * (0.05 + Math.random() * 0.09), 0.35 + Math.random() * 0.5);
        if (h.load < 0.15 && turn > 0.55 && Math.random() < voice.pops / 60) this.burst(at, 0.25 + Math.random() * 0.35);
      }
      // Havalı fren: ağır araç dururken tıslar.
      const still = h.speed < 0.3;
      if (still && !this.stopped && (this.id === "otobus" || this.id === "metrobus")) this.puff(at, 0.55, 0.32, 5200, 2600, "highpass");
      this.stopped = still;
    }
    if (this.whine) this.hum(h, at, lit);
    this.gear = h.gear;
    this.fed += (h.load - this.fed) * 0.2;

    const share = Math.min(1, h.speed / 45);
    if (RAIL.has(this.id)) {
      this.road.filter.frequency.setTargetAtTime(170 + share * 900, at, 0.1);
      this.road.gain.gain.setTargetAtTime(Math.min(0.3, share * 0.42), at, 0.1);
      // Ray ekleri: her on sekiz metrede "tak tak"
      this.joints += h.speed / 60;
      if (this.joints > 18 && this.id !== "teleferik") {
        this.joints = 0;
        for (const d of [0, 2.2 / Math.max(h.speed, 3)]) this.puff(at + d, 0.045, 0.05 + share * 0.16, 520, 140, "lowpass");
      }
      this.skid.filter.frequency.setTargetAtTime(2900, at, 0.05);
      this.skid.gain.gain.setTargetAtTime(h.braking && h.speed > 0.6 && h.speed < 7 ? 0.05 : 0, at, 0.12);
    } else if (this.id === "vapur") {
      this.road.filter.frequency.setTargetAtTime(420 + share * 1600, at, 0.2);
      this.road.gain.gain.setTargetAtTime(0.05 + share * 0.5, at, 0.25);
      this.skid.gain.gain.setTargetAtTime(0, at, 0.05);
    } else {
      this.road.filter.frequency.setTargetAtTime(h.paved ? 260 + share * 900 : 210, at, 0.1);
      this.road.gain.gain.setTargetAtTime(Math.min(0.24, share * (h.paved ? (this.id === "tesla" ? 0.3 : 0.18) : 0.5)), at, 0.1);
      this.skid.gain.gain.setTargetAtTime(h.paved ? h.slip * 0.22 : 0, at, 0.04);
      this.skid.filter.frequency.setTargetAtTime(1050 + h.slip * 520 + Math.min(300, h.speed * 9), at, 0.05);
    }
    this.wind.filter.frequency.setTargetAtTime(500 + share * 900, at, 0.2);
    this.wind.gain.gain.setTargetAtTime(share * share * 0.2, at, 0.2);
  }

  /** Tesla'nın ince ıslığı; metroda ve tramvayda kalkarken basamak basamak tizleşen invertör. */
  private hum(h: Hearing, at: number, lit: boolean) {
    const { tones, parts, gain } = this.whine!;
    const v = h.speed;
    if (this.id === "tesla") {
      const turns = h.rpm / 60;
      const force = Math.min(1, h.load + (h.load < 0.1 && v > 4 ? 0.45 : 0));
      const set = [turns * 4 + 90, turns * 8 + 40, 130 + v * 6];
      const loud = [0.05 + force * 0.09, 0.012 + force * 0.05, v < 9 ? 0.06 : 0.015];
      tones.forEach((t, i) => t.frequency.setTargetAtTime(Math.min(9000, set[i]), at, 0.03));
      parts.forEach((p, i) => p.gain.setTargetAtTime(loud[i], at, 0.05));
      gain.gain.setTargetAtTime(lit ? (v < 0.2 && h.load < 0.05 ? 0.25 : 1) : 0, at, 0.08);
      return;
    }
    const cable = this.id === "teleferik";
    const work = cable ? 0.5 : Math.min(1, h.load + (h.braking ? 0.8 : 0));
    // Kalkışta sabit taşıyıcı, sonra hızla kayan perde: metronun "vuuu-uuu-iii"si
    const step = v < 2.4 ? 420 : v < 5 ? 220 + v * 62 : v < 10 ? 160 + v * 44 : 90 + v * 30;
    const set = cable ? [92, 184, 46] : [step, step * 2.01, 70 + v * 11];
    tones.forEach((t, i) => t.frequency.setTargetAtTime(set[i], at, 0.035));
    parts.forEach((p, i) => p.gain.setTargetAtTime([0.13, cable ? 0.02 : 0.026, 0.07][i] * (this.id === "tramvay" ? 0.75 : 1), at, 0.06));
    gain.gain.setTargetAtTime(lit ? (v < 0.15 && work < 0.05 ? 0.12 : 0.16 + work * 0.8) : 0, at, 0.08);
  }

  thump(hard: number) {
    const at = this.audio.currentTime;
    this.puff(at, 0.32, Math.min(1, 0.15 + hard * 0.07), 900 + hard * 60, 90, "lowpass");
    if (hard > 5) for (let i = 0; i < 4; i++) this.puff(at + 0.05 + Math.random() * 0.25, 0.06, 0.12, 5200, 3000, "highpass");
  }

  horn() {
    const { notes, wave, long, breath } = HORNS[this.id];
    const at = this.audio.currentTime;
    if (this.id === "tramvay") {
      // Çan: iki vuruş
      for (const d of [0, 0.32]) notes.forEach((f, i) => this.note(f, at + d, i ? 0.5 : 0.95, i ? 0.07 : 0.16, "sine"));
      return;
    }
    const gain = this.audio.createGain();
    const rise = this.id === "vapur" ? 0.25 : 0.02;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(this.id === "vapur" ? 0.34 : 0.2, at + rise);
    gain.gain.setValueAtTime(this.id === "vapur" ? 0.34 : 0.2, at + long);
    gain.gain.linearRampToValueAtTime(0, at + long + (this.id === "vapur" ? 0.8 : 0.07));
    const filter = this.audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = this.id === "vapur" ? 720 : wave === "sawtooth" ? 2400 : 3600;
    filter.connect(gain).connect(this.out);
    for (const frequency of notes) {
      const tone = this.audio.createOscillator();
      tone.type = wave;
      tone.frequency.value = frequency;
      const part = this.audio.createGain();
      part.gain.value = 1 / notes.length ** 0.7;
      tone.connect(part).connect(filter);
      tone.start(at);
      tone.stop(at + long + 0.9);
    }
    if (breath) this.puff(at, long, breath * 0.5, 2600, 1800);
  }

  /** Kapı: otobüste piston, metroda uyarı sesi. */
  doors(open: boolean) {
    const at = this.audio.currentTime;
    if (this.id === "tren" || this.id === "tramvay") for (let i = 0; i < (open ? 2 : 4); i++) this.note(open ? 880 : 1175, at + i * 0.16, 0.13, 0.14, "sine");
    else if (this.id !== "vapur") this.puff(at, 0.5, 0.26, open ? 3000 : 4200, open ? 4600 : 2400, "highpass");
    this.puff(at + 0.42, 0.09, 0.3, 420, 140, "lowpass");
  }
  /** Para üstü şıngırtısı; yolcu bindikçe. */
  coin(i: number) {
    this.note(1568 + (i % 4) * 196, this.audio.currentTime + 0.01, 0.16, 0.07, "triangle");
  }
  /** Durak tamam. */
  chime(good: boolean) {
    const at = this.audio.currentTime;
    (good ? [659, 784, 1047] : [440, 349]).forEach((f, i) => this.note(f, at + i * 0.1, 0.4, 0.14, "triangle"));
  }

  splash() {
    const at = this.audio.currentTime;
    this.puff(at, 0.9, 0.7, 1800, 240, "lowpass");
  }

  /** Sekme arkadayken ve oyun dururken; `update` yeniden çağrılınca ses geri gelir. */
  hush() {
    this.out.gain.setTargetAtTime(0, this.audio.currentTime, 0.05);
  }

  stop() {
    const { out, audio } = this;
    this.quit();
    out.gain.setTargetAtTime(0, audio.currentTime, 0.08);
    setTimeout(() => {
      for (const s of this.steady) s.stop();
      out.disconnect();
    }, 500);
  }
}
