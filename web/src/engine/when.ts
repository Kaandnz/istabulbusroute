/** Kaçta çıksam, kaçta dönsem: günün hesaplanmış yolculuklarından süre grafiği ve son rahat dönüş. */
import type { Journey, Plan } from "../types.ts";

const DAY = 86_400;

export interface Slot {
  /** Çubuğun anlattığı çıkış aralığının başı. */
  at: number;
  journey: Journey;
  /** Kapıdan çıkış ve varış. */
  out: number;
  home: number;
  /** Bindiği hatların en dolusu, yüzde; bilinmiyorsa null. */
  crowd: number | null;
}

export const doorTimes = (plan: Plan, j: Journey): [number, number] => {
  const { walks } = plan.options[j.option];
  return [j.times[0] - walks[0].seconds, j.times[j.times.length - 1] + walks[walks.length - 1].seconds];
};

/** Önümüzdeki `span` saniye, `step` aralıkla: o aralıkta çıkan en kısa yolculuk. Çıkış yoksa aralık atlanır. */
export function slotsOf(plan: Plan, now: number, crowdOf: (j: Journey) => number | null, span = 3 * 3600, step = 600): Slot[] {
  const from = Math.floor(now / step) * step;
  const doors = plan.journeys.map((journey) => {
    const [out, home] = doorTimes(plan, journey);
    return { journey, out, home };
  });
  const slots: Slot[] = [];
  for (let at = from; at < now + span; at += step) {
    // Gece yarısından sonraki seferler tarifede 24:00 sonrası yazılır.
    const inside = doors.flatMap((d) => [d, { ...d, out: d.out - DAY, home: d.home - DAY }]).filter((d) => d.out >= Math.max(at, now) && d.out < at + step);
    if (!inside.length) continue;
    const best = inside.reduce((a, b) => (b.home - b.out < a.home - a.out || (b.home - b.out === a.home - a.out && b.home < a.home) ? b : a));
    slots.push({ at, ...best, crowd: crowdOf(best.journey) });
  }
  return slots;
}

/** Süre aynıysa boş olan, o da aynıysa erken olan. Kalabalık saat, altı dakika uzamış sayılır. */
export function bestSlot(slots: Slot[], crowded: number): number {
  const cost = (s: Slot) => (s.home - s.out) / 60 + ((s.crowd ?? 0) >= crowded ? 6 : 0);
  return slots.reduce((best, s, i) => (cost(s) < cost(slots[best]) - 0.9 ? i : best), 0);
}

export interface LastCall {
  /** Son rahat çıkış ve ondan sonraki ilk çıkış (ertesi sabahsa 86400'ü aşar). */
  last: number;
  next: number | null;
}

/**
 * Gece boşluğundan önceki son çıkış. `rahat`: olağan süresinin yarısından fazla uzamayan yolculuk;
 * gece hattıyla dolanan sayılmaz. Boşluk yoksa (bütün gece rahat dönülüyorsa) null.
 */
export function lastCall(plan: Plan, now: number, gap = 75 * 60): LastCall | null {
  const trips = plan.journeys.map((j) => doorTimes(plan, j)).map(([out, home]) => ({ out, took: home - out }));
  if (trips.length < 3) return null;
  const usual = [...trips].sort((a, b) => a.took - b.took)[Math.floor(trips.length / 2)].took;
  const easy = trips.filter((x) => x.took <= Math.max(usual * 1.5, usual + 20 * 60)).map((x) => x.out);
  const outs = [...new Set([...easy, ...easy.map((x) => x + DAY)])].filter((x) => x >= now && x < now + DAY + 6 * 3600).sort((a, b) => a - b);
  // Tarife 24:00 sonrasını önceki günün sonuna yazar; aynı saat iki kez çıkabilir.
  for (let i = 1; i < outs.length; i++) {
    if (outs[i] - outs[i - 1] < gap) continue;
    const clock = (outs[i - 1] / 3600) % 24;
    if (clock > 5 && clock < 19) continue; // gündüz seyrek hat; gece değil
    return { last: outs[i - 1], next: outs[i] };
  }
  return null;
}
