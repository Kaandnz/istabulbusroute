/** Seçili yolculuğun zaman içindeki yolu: "Yolculuğu izle" kamerası bunu takip eder. */
import { groupOfLine } from "./lines";
import type { Journey, LatLon, PlanOption } from "./types";

export interface TrackPoint {
  /** Günün saniyesi; gece yarısını aşan yolculukta 86400'ü geçer. */
  t: number;
  lon: number;
  lat: number;
  zoom: number;
}

const ZOOM = { walk: 16.4, bus: 15, metrobus: 14.6, rail: 14.2, ferry: 14.2, minibus: 15 };

export function trackOf(from: LatLon, to: LatLon, option: PlanOption, journey: Journey): TrackPoint[] {
  const { legs, walks } = option;
  const { times } = journey;
  const track: TrackPoint[] = [];
  const add = (t: number, at: LatLon, zoom: number) => track.push({ t, lon: at.lon, lat: at.lat, zoom });

  add(times[0] - walks[0].seconds, from, ZOOM.walk);
  legs.forEach((leg, i) => {
    const [on, off] = [times[i * 2], times[i * 2 + 1]];
    const [f0, f1] = leg.frac;
    const zoom = ZOOM[groupOfLine(leg.line)];
    add(on, leg.board, ZOOM.walk);
    for (const [lon, lat, f] of leg.shape) {
      if (f > f0 && f < f1) track.push({ t: on + ((f - f0) / (f1 - f0)) * (off - on), lon, lat, zoom });
    }
    add(off, leg.alight, ZOOM.walk);
    const next = legs[i + 1];
    // Aktarmada önce yürünür, sonra araç beklenir.
    if (next) add(Math.min(off + walks[i + 1].seconds, times[i * 2 + 2]), next.board, ZOOM.walk);
  });
  add(times[times.length - 1] + walks[walks.length - 1].seconds, to, ZOOM.walk);
  return track;
}
