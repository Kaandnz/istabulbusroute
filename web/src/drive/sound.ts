/** Sürülen aracın bütün sesi: gerçek motor, korna, kapı ve düdük kayıtları; lastik, rüzgâr ve su hışırtısı. */
import { context } from "../alive/sound";
import { carOf } from "./garage";
import { blend, CATCH, type EngineVoice, ENGINES, pitchOf, SHOTS, type VoiceId } from "./records";

const FILES = import.meta.glob<string>("./ses/*.m4a", { eager: true, query: "?url", import: "default" });
/** İnen dosyalar; araç seçilirken istenir, direksiyona geçince hazırdır. */
const bytes = new Map<string, Promise<ArrayBuffer | null>>();
function fetched(name: string): Promise<ArrayBuffer | null> {
  let known = bytes.get(name);
  if (!known) {
    known = fetch(FILES[`./ses/${name}.m4a`]).then((r) => (r.ok ? r.arrayBuffer() : null), () => null);
    bytes.set(name, known);
    // İnternet gelince yeniden denensin.
    void known.then((b) => b || bytes.delete(name));
  }
  return known;
}
export function prepare(id: VoiceId) {
  void fetched("ortak");
  const engine = ENGINES[id];
  if (engine) void fetched(engine.file);
}
const shelf = new Map<string, AudioBuffer>();
async function opened(audio: AudioContext, name: string): Promise<AudioBuffer | null> {
  const known = shelf.get(name);
  if (known) return known;
  const data = await fetched(name);
  // Çözülen veri elden çıkar; asıl kopya saklanır.
  const buffer = data && (await audio.decodeAudioData(data.slice(0)).catch(() => null));
  if (buffer) shelf.set(name, buffer);
  return buffer;
}

/** Korna: hangi kayıt, hangi perdede. */
const HORNS: Partial<Record<VoiceId, ["korna" | "otokorna" | "duduk", number]>> = {
  taksi: ["korna", 1], charger: ["korna", 0.8], mustang: ["korna", 0.88], sahin: ["korna", 1.1], accord: ["korna", 1.04], broadway: ["korna", 1.18], tesla: ["korna", 0.96],
  minibus: ["korna", 0.9], dolmus: ["korna", 1.06], otobus: ["otokorna", 1], metrobus: ["otokorna", 0.94], tren: ["otokorna", 1.16], vapur: ["duduk", 1],
}; // prettier-ignore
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

export class CarSound {
  private audio = context();
  private out: GainNode;
  private noise: AudioBuffer;
  private road: { filter: BiquadFilterNode; gain: GainNode };
  private skid: { filter: BiquadFilterNode; gain: GainNode };
  private wind: { filter: BiquadFilterNode; gain: GainNode };
  private steady: AudioScheduledSourceNode[] = [];

  private id: VoiceId = "taksi";
  private voice: EngineVoice | null = null;
  private motor: { gain: GainNode; filter: BiquadFilterNode; layers: Layer[]; revs: [idle: number, red: number] } | null = null;
  /** Rayda giden aracın gerçek yürüyüş sesi. */
  private roll: { gain: GainNode; source: AudioBufferSourceNode } | null = null;
  /** Elektrik motoru ve tren invertörü. */
  private whine: { tones: OscillatorNode[]; parts: GainNode[]; gain: GainNode } | null = null;
  private awake = 0;
  /** Son vites değişiminin anı. */
  private changed = -9;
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
    this.voice = ENGINES[id] ?? null;
    this.awake = 0;
    void opened(audio, "ortak").then((buffer) => buffer && this.id === id && this.rolling(buffer));
    if (this.voice) {
      const { voice } = this;
      void opened(audio, voice.file).then((buffer) => buffer && this.id === id && this.voice === voice && !this.motor && this.build(voice, buffer));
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
  private build(voice: EngineVoice, buffer: AudioBuffer) {
    const { audio, id } = this;
    const gain = audio.createGain();
    gain.gain.value = 0;
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.3;
    filter.frequency.value = voice.dull;
    const body = audio.createBiquadFilter();
    body.type = "lowshelf";
    body.frequency.value = 130;
    body.gain.value = voice.low;
    filter.connect(body).connect(gain).connect(this.out);
    const layers = voice.loops.map(([, at, long]): Layer => {
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      // Döngünün başında ve sonunda onda bir saniye pay vardır; kod çözücü kaydırsa da dikiş duyulmaz.
      [source.loopStart, source.loopEnd] = [at, at + long];
      const part = audio.createGain();
      part.gain.value = 0;
      source.connect(part).connect(filter);
      source.start(0, at + Math.random() * long);
      return { gain: part, source };
    });
    const { idle, red } = id === "vapur" ? { idle: 150, red: 420 } : carOf(id as Parameters<typeof carOf>[0]).engine;
    this.motor = { gain, filter, layers, revs: [idle, red] };
  }
  private rolling(buffer: AudioBuffer) {
    if (this.roll || (this.id !== "tren" && this.id !== "tramvay")) return;
    const [at, long] = SHOTS[this.id === "tren" ? "metro" : "tramvay"];
    const source = this.audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    [source.loopStart, source.loopEnd] = [at, at + long];
    const gain = this.audio.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(this.out);
    source.start(0, at + Math.random() * long);
    this.roll = { gain, source };
  }
  /** Kısa kaydı bir kez çalar; dosya daha inmediyse ses çıkmaz. */
  private play(what: keyof typeof SHOTS, loud: number, rate = 1, at = this.audio.currentTime, fade = 0): boolean {
    const buffer = shelf.get("ortak");
    if (!buffer) return false;
    const [from, long] = SHOTS[what];
    const source = this.audio.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.audio.createGain();
    gain.gain.setValueAtTime(loud, at);
    if (fade) gain.gain.setTargetAtTime(0, at + fade, 0.18);
    source.connect(gain).connect(this.out);
    source.start(at, from, long);
    return true;
  }
  private quit() {
    const at = this.audio.currentTime;
    if (this.motor) {
      const { gain, layers } = this.motor;
      gain.gain.setTargetAtTime(0, at, 0.04);
      for (const l of layers) l.source.stop(at + 0.3);
      setTimeout(() => gain.disconnect(), 400);
    }
    if (this.whine) {
      const { gain, tones } = this.whine;
      gain.gain.setTargetAtTime(0, at, 0.04);
      for (const t of tones) t.stop(at + 0.3);
      setTimeout(() => gain.disconnect(), 400);
    }
    if (this.roll) {
      this.roll.gain.gain.setTargetAtTime(0, at, 0.04);
      this.roll.source.stop(at + 0.3);
    }
    this.motor = this.whine = this.roll = null;
  }

  /** Kontağı çevirir. @returns motorun tutuştuğu an, saniye sonra */
  start(): number {
    const at = this.audio.currentTime + 0.05;
    this.out.gain.setTargetAtTime(0.55, at, 0.02);
    if (!this.voice || this.id === "vapur") {
      this.awake = this.audio.currentTime + 0.1;
      return 0.1;
    }
    // Gerçek marş: motor tutuşunca kendi sesi alttan girer. Kayıt daha inmediyse gelince çalınır.
    const { crank } = this.voice;
    const long = CATCH / crank;
    if (!this.play("mars", 0.8, crank, at, long + 0.12)) void opened(this.audio, "ortak").then(() => this.audio.currentTime < at + 1.2 && this.play("mars", 0.8, crank, undefined, long + 0.12));
    this.awake = at + long;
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
  }

  update(h: Hearing) {
    const at = this.audio.currentTime;
    const { voice } = this;
    this.out.gain.setTargetAtTime(h.on ? 0.55 : 0, at, 0.1);
    const lit = at >= this.awake && this.awake > 0;
    if (this.motor && voice) {
      const [idle, red] = this.motor.revs;
      const u = Math.max(0, (h.rpm - idle) / (red - idle));
      const push = Math.min(1, h.load);
      // Rölanti hiç tam sabit durmaz.
      const waver = 1 + (Math.sin(at * 5.1) + Math.sin(at * 8.7 + 1)) * 0.004 * (1 - Math.min(1, u * 3));
      blend(voice, pitchOf(voice, u) * waver).forEach(({ gain, speed }, i) => {
        const layer = this.motor!.layers[i];
        layer.source.playbackRate.setTargetAtTime(speed, at, 0.03);
        layer.gain.gain.setTargetAtTime(gain, at, 0.04);
      });
      const turn = Math.min(1.1, u);
      // Gazdayken egzoz açılır, gaz kesilince boğulur.
      this.motor.filter.frequency.setTargetAtTime(voice.dull * (1 + turn * 1.6) + push * (this.id === "vapur" ? 240 : 6500), at, push > 0.4 ? 0.05 : 0.12);
      this.motor.gain.gain.setTargetAtTime(lit ? voice.loud * (0.42 + push * 0.42 + turn * 0.22) : 0, at, lit && at < this.awake + 0.5 ? 0.16 : 0.06);
      // Vites değişince motor susmaz: devri tek hamlede yeni vitese kayar, üstüne başka ses binmez.
      if (h.gear > 0 && this.gear > 0 && h.gear !== this.gear) this.changed = at;
      // Gaz kesilince eski V8'in ve Şahin'in egzozu patlar; vites geçişinde patlamaz.
      if (voice.pops && lit && at - this.changed > 0.9) {
        const lifted = this.fed > 0.6 && h.load < 0.25;
        if (lifted && turn > 0.5) for (let i = 0; i < 1 + voice.pops; i++) if (Math.random() < 0.5) this.burst(at + 0.05 + i * (0.05 + Math.random() * 0.09), 0.35 + Math.random() * 0.5);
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
      this.road.gain.gain.setTargetAtTime(Math.min(0.3, share * 0.42) * (this.roll ? 0.3 : 1), at, 0.1);
      this.roll?.source.playbackRate.setTargetAtTime(0.78 + share * 0.5, at, 0.2);
      this.roll?.gain.gain.setTargetAtTime(Math.min(1, share * 9) * (0.8 + share * 0.6), at, 0.15);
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
      this.road.gain.gain.setTargetAtTime(Math.min(0.24, share * (h.paved ? (this.id === "tesla" ? 0.5 : 0.24) : 0.5)), at, 0.1);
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
      const loud = [0.018 + force * 0.04, 0.004 + force * 0.018, v < 9 ? 0.03 : 0.006];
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
    parts.forEach((p, i) => p.gain.setTargetAtTime([0.13, cable ? 0.02 : 0.026, 0.07][i] * (cable ? 0.6 : this.id === "tramvay" ? 0.16 : 0.34), at, 0.06));
    gain.gain.setTargetAtTime(lit ? (v < 0.15 && work < 0.05 ? 0.12 : 0.16 + work * 0.8) : 0, at, 0.08);
  }

  thump(hard: number) {
    const at = this.audio.currentTime;
    this.puff(at, 0.32, Math.min(1, 0.15 + hard * 0.07), 900 + hard * 60, 90, "lowpass");
    if (hard > 5) for (let i = 0; i < 4; i++) this.puff(at + 0.05 + Math.random() * 0.25, 0.06, 0.12, 5200, 3000, "highpass");
  }

  /** Saç duvara sürterken; kısa kısa çağrılır. */
  scrape(speed: number) {
    const at = this.audio.currentTime;
    const k = Math.min(1, speed / 14);
    this.puff(at, 0.14, 0.06 + k * 0.14, 1500 + k * 1900 + Math.random() * 500, 900 + Math.random() * 400);
  }

  horn() {
    const at = this.audio.currentTime;
    const own = HORNS[this.id];
    if (own) this.play(own[0], own[0] === "duduk" ? 1 : 0.6, own[1]);
    // Tramvayın çanı: iki vuruş
    else for (const d of [0, 0.32]) [940, 2594].forEach((f, i) => this.note(f, at + d, i ? 0.5 : 0.95, i ? 0.07 : 0.16, "sine"));
  }

  /** Kapı: havalı piston; metroda önce uyarı sesi. */
  doors(open: boolean) {
    const at = this.audio.currentTime;
    const rail = this.id === "tren" || this.id === "tramvay";
    if (rail && !open) for (let i = 0; i < 3; i++) this.note(1047, at + i * 0.3, 0.2, 0.05, "sine");
    if (this.id !== "vapur") this.play(open ? "ac" : "kapa", 0.5, 1, at + (rail && !open ? 0.7 : 0));
  }
  /** Kart okuyucunun bipi; yolcu bindikçe. */
  coin(i: number) {
    this.note(2050, this.audio.currentTime + 0.01 + (i % 3) * 0.03, 0.09, 0.035, "sine");
  }
  /** Durak tamam. */
  chime(good: boolean) {
    const at = this.audio.currentTime;
    (good ? [587, 880] : [392, 330]).forEach((f, i) => [1, 2.76].forEach((k, n) => this.note(f * k, at + i * 0.16, n ? 0.35 : 1.1, n ? 0.02 : 0.09, "sine")));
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
