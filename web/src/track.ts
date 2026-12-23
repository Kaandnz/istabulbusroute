/** Planlanan yolculuğun parçaları: yürü, bekle, bin. "Yolculuğu izle" bunları sırayla oynatır. */
import { colorOf, groupOfLine } from "./lines";
import type { Leg } from "./map/voyage";
import { t } from "./i18n";
import type { Journey, LatLon, PlanLeg, PlanOption } from "./types";

/** Aracın durduğu nokta, çizgi üstünde. Durağın kendi koordinatı metroda 150 metre öteye düşebiliyor. */
/** Sokaktan yürüyüşün köşeleri; metroda durağın girişinden perona son adım da eklenir. */
const footpath = (walk: PlanOption["walks"][number], a: LatLon, b: LatLon): [number, number][] | undefined =>
  walk.path && [[a.lon, a.lat], ...walk.path, [b.lon, b.lat]];

function onPath(leg: PlanLeg, frac: number): LatLon {
  const i = Math.max(1, leg.shape.findIndex((p) => p[2] >= frac));
  const [a, b] = [leg.shape[i - 1], leg.shape[i] ?? leg.shape[leg.shape.length - 1]];
  const k = b[2] > a[2] ? Math.min(1, Math.max(0, (frac - a[2]) / (b[2] - a[2]))) : 0;
  return { lon: a[0] + (b[0] - a[0]) * k, lat: a[1] + (b[1] - a[1]) * k };
}

export function legsOf(from: LatLon, to: LatLon, option: PlanOption, journey: Journey, night: boolean, target = ""): (Leg & { place?: string })[] {
  const { legs, walks } = option;
  const { times } = journey;
  const out: (Leg & { place?: string })[] = [];
  const last = times[times.length - 1];
  out.push({ kind: "walk", from, to: onPath(legs[0], legs[0].frac[0]), t0: times[0] - Math.max(20, walks[0].seconds), t1: times[0], place: legs[0].board.name, path: footpath(walks[0], from, onPath(legs[0], legs[0].frac[0])) });
  legs.forEach((leg, i) => {
    const [on, off] = [times[i * 2], times[i * 2 + 1]];
    out.push({
      kind: "ride",
      pattern: leg.pattern,
      line: leg.line,
      group: groupOfLine(leg.line),
      color: colorOf(leg.line, night),
      f0: leg.frac[0],
      f1: leg.frac[1],
      t0: on,
      t1: off,
      stops: [],
      trip: -1,
      place: leg.alight.name,
    });
    const next = legs[i + 1];
    if (!next) return;
    // Aktarmada önce yürünür, sonra araç beklenir.
    const board = times[i * 2 + 2];
    const there = Math.min(off + Math.max(15, walks[i + 1].seconds), board);
    out.push({ kind: "walk", from: onPath(leg, leg.frac[1]), to: onPath(next, next.frac[0]), t0: off, t1: there, place: next.board.name, path: footpath(walks[i + 1], onPath(leg, leg.frac[1]), onPath(next, next.frac[0])) });
    if (board - there > 20) out.push({ kind: "wait", at: onPath(next, next.frac[0]), t0: there, t1: board });
  });
  out.push({ kind: "walk", from: onPath(legs[legs.length - 1], legs[legs.length - 1].frac[1]), to, t0: last, t1: last + Math.max(20, walks[walks.length - 1].seconds), place: target || t("Varış"), path: footpath(walks[walks.length - 1], onPath(legs[legs.length - 1], legs[legs.length - 1].frac[1]), to) });
  return out.filter((l) => l.t1 > l.t0);
}
