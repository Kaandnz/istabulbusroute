/**
 * Motor sesi: silindirler gerçek ateşleme sırasıyla patlar, her patlama egzozda çınlar. Birkaç devirde kısa
 * döngüler üretilir; çalarken devre göre aralarında geçilir. Web Audio gerektirmez, sınanabilir.
 */
import type { CarId } from "./garage.ts";

export type VoiceId = CarId | "tren" | "tramvay" | "vapur" | "teleferik";
export interface Voice {
  /** Ateşlemelerin çevrimdeki yeri (720 derece = 1), gücü ve hangi egzoza gittiği. */
  fire: [at: number, loud: number, bank: 0 | 1][];
  /** Döngülerin üretildiği devirler. */
  rpms: number[];
  /** İki egzozun çınlaması: [Hz, sönme süresi, güç]. */
  banks: [number, number, number][][];
  /** Hışırtı, dizel vuruntusu, boğukluk (tanh), silindirler arası düzensizlik. */
  rasp: number;
  knock: number;
  drive: number;
  uneven: number;
  /** Üst perdelerin payı: telefon hoparlöründe motoru duyuran burasıdır. */
  bright: number;
  /** Susturucudan yansıma: gecikme ms ve payı. */
  pipe: [number, number];
  /** Gaz kesilince egzozdan patlama olasılığı, saniyede. */
  pops: number;
  /** Marşın süresi, saniye. */
  crank: number;
  loud: number;
}

const even = (n: number, loud: number[], banks: (0 | 1)[] = [0]): Voice["fire"] => Array.from({ length: n }, (_, i) => [i / n, loud[i % loud.length], banks[i % banks.length]]);

const FOUR = { banks: [] as Voice["banks"], uneven: 0.03, pipe: [4.2, 0.3] as [number, number], pops: 0, knock: 0 };
const VAN: Voice = { bright: 1.5,
  fire: even(4, [1, 0.88, 0.96, 0.84]), rpms: [780, 1500, 2500, 3700], banks: [[[72, 0.05, 1], [148, 0.035, 0.6], [310, 0.018, 0.25]]],
  rasp: 0.2, knock: 0.75, drive: 1.7, uneven: 0.05, pipe: [6.4, 0.34], pops: 0, crank: 0.9, loud: 0.95,
}; // prettier-ignore
const BUS: Voice = { bright: 1.7,
  fire: even(6, [1, 0.92, 0.97, 0.9, 0.98, 0.91]), rpms: [560, 950, 1500, 2200], banks: [[[46, 0.09, 1], [92, 0.06, 0.8], [188, 0.03, 0.34]]],
  rasp: 0.24, knock: 0.5, drive: 1.9, uneven: 0.03, pipe: [9.5, 0.4], pops: 0, crank: 1.1, loud: 1.05,
}; // prettier-ignore

/** Elektrikliler ve raylılar burada yoktur; onların sesi `sound.ts`te doğrudan üretilir. */
export const VOICES: Partial<Record<VoiceId, Voice>> = {
  // Sıra 1-8-4-3-6-5-7-2: aynı yana art arda düşen patlamalar o meşhur "blup"u yapar.
  charger: { bright: 1.0,
    fire: even(8, [1, 0.62, 0.7, 1, 0.6, 0.96, 1, 0.66], [0, 1, 1, 0, 1, 0, 0, 1]), rpms: [720, 1500, 2900, 4800],
    banks: [[[58, 0.075, 1], [112, 0.05, 0.75], [236, 0.022, 0.3]], [[74, 0.06, 0.7], [139, 0.04, 0.6], [300, 0.018, 0.26]]],
    rasp: 0.16, knock: 0, drive: 2.3, uneven: 0.07, pipe: [8.6, 0.42], pops: 0.8, crank: 1.25, loud: 1.12,
  },
  mustang: { bright: 1.5,
    fire: even(8, [1, 0.94, 0.6, 1, 0.64, 0.58, 0.97, 0.62], [1, 1, 0, 1, 0, 0, 1, 0]), rpms: [800, 1800, 3400, 5600],
    banks: [[[78, 0.055, 0.8], [168, 0.034, 0.7], [385, 0.015, 0.36]], [[92, 0.05, 1], [196, 0.03, 0.8], [440, 0.014, 0.4]]],
    rasp: 0.24, knock: 0, drive: 2.7, uneven: 0.05, pipe: [5.9, 0.36], pops: 1.4, crank: 1, loud: 1.08,
  },
  sahin: { bright: 0.7,
    ...FOUR, fire: even(4, [1, 0.74, 0.92, 0.68]), rpms: [900, 1900, 3600, 5900], banks: [[[104, 0.034, 1], [262, 0.02, 0.85], [610, 0.011, 0.6], [1240, 0.005, 0.32]]],
    rasp: 0.46, drive: 3.4, uneven: 0.09, pipe: [3.4, 0.46], pops: 5, crank: 1.5, loud: 1,
  },
  accord: { bright: 3.4,
    ...FOUR, fire: even(4, [1, 0.97, 0.99, 0.96]), rpms: [800, 1900, 3700, 6000], banks: [[[128, 0.03, 1], [342, 0.014, 0.42], [760, 0.006, 0.14]]],
    rasp: 0.1, drive: 1.4, uneven: 0.02, pipe: [5.1, 0.22], crank: 0.65, loud: 0.86,
  },
  broadway: { bright: 0.9,
    ...FOUR, fire: even(4, [1, 0.86, 0.95, 0.8]), rpms: [820, 1700, 3200, 5200], banks: [[[158, 0.024, 0.8], [455, 0.015, 0.8], [1010, 0.007, 0.46]]],
    rasp: 0.28, drive: 1.9, uneven: 0.07, pipe: [2.6, 0.32], pops: 0.4, crank: 1.7, loud: 0.8,
  },
  taksi: { bright: 3.2,
    ...FOUR, fire: even(4, [1, 0.93, 0.98, 0.9]), rpms: [820, 1500, 2600, 4200], banks: [[[88, 0.04, 1], [205, 0.024, 0.5], [520, 0.01, 0.2]]],
    rasp: 0.14, knock: 0.55, drive: 1.5, uneven: 0.03, pipe: [6, 0.26], crank: 0.6, loud: 0.86,
  },
  minibus: VAN,
  dolmus: { ...VAN, uneven: 0.08, knock: 0.9, crank: 1.3 },
  otobus: BUS,
  metrobus: { ...BUS, bright: 1.2, rpms: [600, 1000, 1600, 2300], banks: [[[52, 0.08, 1], [118, 0.05, 0.8], [250, 0.026, 0.4]]], knock: 0.34, loud: 1 },
  vapur: { bright: 1.6,
    fire: even(6, [1, 0.8, 0.94, 0.78, 0.96, 0.82]), rpms: [150, 260, 420], banks: [[[34, 0.13, 1], [66, 0.09, 0.9], [128, 0.05, 0.5]]],
    rasp: 0.2, knock: 0.3, drive: 1.8, uneven: 0.04, pipe: [16, 0.42], pops: 0, crank: 0, loud: 1.1,
  },
}; // prettier-ignore

/** Aynı araba her açılışta aynı ses verir. */
function dice(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

/** Başı sonuna uyan döngü. `load`: gazda mı, gaz kesikken mi. */
export function engineLoop(v: Voice, rpm: number, load: boolean, rate: number, seconds = 1.15): Float32Array {
  const cycle = 120 / rpm;
  const cycles = Math.max(2, Math.round(seconds / cycle));
  const n = Math.round(cycles * cycle * rate);
  const out = new Float32Array(n);
  const random = dice(Math.round(rpm * 7 + (load ? 1 : 2)));
  // Bir patlamanın egzozdaki izi, iki egzoz için birer kez hesaplanır.
  const long = Math.round(0.11 * rate);
  const soft = load ? 1 : 0.72;
  const pulses = v.banks.map((bank) => {
    const p = new Float32Array(long);
    for (const [hz, fade, gain] of bank) {
      const w = (2 * Math.PI * hz) / rate;
      const top = gain * (load ? 1 : hz > 200 ? 0.4 : 0.85);
      for (let i = 0; i < long; i++) p[i] += top * Math.exp(-i / (fade * soft * rate)) * Math.sin(w * i);
    }
    // İlk basınç dalgası: sesi keskinleştiren bu.
    const edge = Math.round(0.0016 * rate);
    for (let i = 0; i < edge; i++) p[i] += (load ? 0.9 : 0.35) * Math.sin((Math.PI * i) / edge);
    return p;
  });
  const hiss = Math.round(0.012 * rate);
  for (let c = 0; c < cycles; c++) {
    for (const [at, loud, bank] of v.fire) {
      const start = Math.round((c + at + random() * v.uneven * 0.06) * cycle * rate) + n;
      const power = loud * (1 + random() * v.uneven * (load ? 1.4 : 3));
      const pulse = pulses[Math.min(bank, pulses.length - 1)];
      for (let i = 0; i < long; i++) out[(start + i) % n] += power * pulse[i];
      const breath = v.rasp * power * (load ? 1 : 0.5);
      let low = 0;
      for (let i = 0; i < hiss * 2; i++) {
        low += (random() - low) * 0.55;
        out[(start + i) % n] += breath * low * Math.exp(-i / (hiss * 0.6)) * 1.6;
      }
      if (v.knock)
        for (let i = 0; i < hiss; i++) out[(start + i) % n] += v.knock * power * 0.34 * Math.exp(-i / (0.0016 * rate)) * Math.sin((i * 2 * Math.PI * (1500 + 900 * bank)) / rate + random() * 0.8);
    }
  }
  // Susturucu yansıması; döngü kapandığı için sonu başına da düşer.
  const back = Math.round((v.pipe[0] / 1000) * rate);
  const dry = out.slice();
  for (let echo = 1, share = v.pipe[1]; echo < 5; echo++, share *= v.pipe[1]) for (let i = 0; i < n; i++) out[i] += share * dry[(i - ((back * echo) % n) + n) % n];
  // 340 Hz'in üstünü yükselten yumuşak eğim
  const tilt = (v.bright * (load ? 1 : 0.6) * rate) / (2 * Math.PI * 300);
  let last = out[n - 1];
  for (let i = 0; i < n; i++) {
    const now = out[i];
    out[i] = now + (now - last) * tilt;
    last = now;
  }
  // Yükseltme iki kilohertzde biter; ötesi motor değil hışırtıdır. İlk tur süzgeci döngüye alıştırır.
  const keep = 1 - Math.exp((-2 * Math.PI * 1700) / rate);
  let [one, two] = [0, 0];
  for (let i = -Math.min(n, 2000); i < n; i++) {
    const from = out[(i + n) % n];
    one += (from - one) * keep;
    two += (one - two) * keep;
    if (i >= 0) out[i] = two;
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i] / n;
  let power = 0;
  for (let i = 0; i < n; i++) power += (out[i] - mean) ** 2 / n;
  const scale = 0.55 / Math.sqrt(power);
  for (let i = 0; i < n; i++) out[i] = Math.tanh((out[i] - mean) * scale * v.drive * (load ? 1 : 0.7)) * (load ? 0.8 : 0.62);
  return out;
}

/** Devre komşu iki döngünün payı ve çalma hızı. */
export function blend(rpms: number[], rpm: number): { gain: number; speed: number }[] {
  const at = Math.log2(Math.max(rpm, 1));
  return rpms.map((ref, i) => {
    const here = Math.log2(ref);
    const [below, above] = [i ? Math.log2(rpms[i - 1]) : -Infinity, i < rpms.length - 1 ? Math.log2(rpms[i + 1]) : Infinity];
    const k = at < here ? (below === -Infinity ? 1 : (at - below) / (here - below)) : above === Infinity ? 1 : (above - at) / (above - here);
    return { gain: Math.sin((Math.min(1, Math.max(0, k)) * Math.PI) / 2), speed: Math.min(2.6, Math.max(0.35, rpm / ref)) };
  });
}
