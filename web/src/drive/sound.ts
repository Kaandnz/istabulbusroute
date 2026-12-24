/** Arabanın sesi: motor, lastik, korna, çarpma. Ses dosyası yoktur, hepsi tarayıcıda üretilir. */
import { context } from "../alive/sound";

export class CarSound {
  private audio = context();
  private out: GainNode;
  private engine: { tones: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode };
  private road: { filter: BiquadFilterNode; gain: GainNode };
  private skid: { filter: BiquadFilterNode; gain: GainNode };
  private noise: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  private gear = 0;

  constructor(private tone: [number, number]) {
    const { audio } = this;
    void audio.resume();
    this.out = audio.createGain();
    this.out.gain.value = 0;
    this.out.connect(audio.destination);
    this.noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 400;
    filter.Q.value = 1.2;
    const gain = audio.createGain();
    gain.gain.value = 0;
    const tones = ([["sawtooth", 1, 0.5], ["square", 0.5, 0.34], ["triangle", 2.01, 0.24]] as const).map(([type, ratio, loud]) => {
      const tone = audio.createOscillator();
      tone.type = type;
      tone.frequency.value = this.tone[0] * ratio;
      const part = audio.createGain();
      part.gain.value = loud;
      tone.connect(part).connect(filter);
      tone.start();
      this.sources.push(tone);
      return tone;
    });
    filter.connect(gain).connect(this.out);
    this.engine = { tones, filter, gain };
    this.road = this.hiss("lowpass", 500);
    this.skid = this.hiss("bandpass", 1500);
    this.skid.filter.Q.value = 3;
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
    source.start();
    this.sources.push(source);
    return { filter, gain };
  }

  voice(tone: [number, number]) {
    this.tone = tone;
  }

  /** `speed` ve `top` m/s; her karede çağrılır. */
  update(on: boolean, speed: number, top: number, gas: number, slip: number, paved: boolean) {
    const at = this.audio.currentTime;
    this.out.gain.setTargetAtTime(on ? 0.5 : 0, at, 0.12);
    // Beş vites: devir her viteste yeniden yükselir.
    const share = Math.min(1, speed / top);
    const gear = Math.min(4, Math.floor(share * 5.2));
    const within = share * 5.2 - gear;
    const [low, high] = this.tone;
    const turns = low + (high - low) * (share < 0.02 ? 0.03 + gas * 0.24 : 0.2 + 0.62 * Math.min(1, within) + gear * 0.035) ;
    const lag = gear !== this.gear ? 0.12 : 0.05;
    this.gear = gear;
    this.engine.tones.forEach((t, i) => t.frequency.setTargetAtTime(turns * [1, 0.5, 2.01][i], at, lag));
    this.engine.filter.frequency.setTargetAtTime(240 + gas * 900 + share * 900, at, 0.08);
    this.engine.gain.gain.setTargetAtTime(0.085 + gas * 0.1 + share * 0.03, at, 0.08);
    this.road.filter.frequency.setTargetAtTime(paved ? 280 + share * 900 : 200, at, 0.1);
    this.road.gain.gain.setTargetAtTime(Math.min(0.2, share * (paved ? 0.17 : 0.42)), at, 0.1);
    this.skid.gain.gain.setTargetAtTime(paved ? slip * 0.2 : 0, at, 0.05);
    this.skid.filter.frequency.setTargetAtTime(1150 + slip * 700, at, 0.05);
  }

  thump(hard: number) {
    const at = this.audio.currentTime;
    const source = this.audio.createBufferSource();
    source.buffer = this.noise;
    const filter = this.audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(900 + hard * 60, at);
    filter.frequency.exponentialRampToValueAtTime(90, at + 0.28);
    const gain = this.audio.createGain();
    gain.gain.setValueAtTime(Math.min(1, 0.15 + hard * 0.07), at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.34);
    source.connect(filter).connect(gain).connect(this.out);
    source.start(at, Math.random());
    source.stop(at + 0.4);
  }

  horn() {
    const at = this.audio.currentTime;
    const gain = this.audio.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.16, at + 0.02);
    gain.gain.setValueAtTime(0.16, at + 0.32);
    gain.gain.linearRampToValueAtTime(0, at + 0.4);
    gain.connect(this.out);
    for (const frequency of [415, 523]) {
      const tone = this.audio.createOscillator();
      tone.type = "square";
      tone.frequency.value = frequency * (this.tone[1] < 130 ? 0.7 : 1);
      tone.connect(gain);
      tone.start(at);
      tone.stop(at + 0.42);
    }
  }

  splash() {
    this.thump(9);
  }

  /** Sekme arkadayken ve oyun dururken; `update` yeniden çağrılınca ses geri gelir. */
  hush() {
    this.out.gain.setTargetAtTime(0, this.audio.currentTime, 0.05);
  }

  stop() {
    this.out.gain.setTargetAtTime(0, this.audio.currentTime, 0.08);
    setTimeout(() => {
      for (const s of this.sources) s.stop();
      this.out.disconnect();
    }, 500);
  }
}
