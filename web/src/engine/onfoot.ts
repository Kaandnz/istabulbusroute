import type { Plan } from "../types.ts";
import type { StreetWalk } from "./streets.ts";

/**
 * Tahminî yürüyüşlerin yerine sokaktan ölçülenleri koyar. Kalkış ve varış saati buna göre kayar;
 * gerçek yolu yürümeye yetmeyen aktarmalar elenir (geriye yolculuk kalıyorsa).
 */
export function applyStreets(plan: Plan, walks: (StreetWalk | null)[][]): Plan {
  const options = plan.options.map((o, i) => ({ ...o, walks: o.walks.map((w, k) => walks[i]?.[k] ?? w) }));
  const late = (j: Plan["journeys"][number]) =>
    options[j.option].walks.slice(1, -1).some((w, i) => w.path && w.seconds - (j.times[i * 2 + 2] - j.times[i * 2 + 1]) > 45);
  const kept = plan.journeys.filter((j) => !late(j));
  return { ...plan, options, journeys: kept.length ? kept : plan.journeys };
}
