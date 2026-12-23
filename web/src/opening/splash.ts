/**
 * Sayfanın ilk karesi: o saatin gökyüzü ve İstanbul silueti. Derlemede index.html'in içine gömülür;
 * hiçbir dosyayı beklemez. Harita yerine oturunca `opening/index.ts` bunu yumuşakça kaldırır.
 */
import { skyTone } from "../alive/skytone";
import { daylight } from "../map/sun";
import { isFront, lastTurn, type OpeningPlan } from "./plan";
import { SKYLINE } from "./skyline";

const parts = Object.fromEntries(
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((p) => [p.type, Number(p.value)]),
);
const now = parts.hour * 3600 + parts.minute * 60 + parts.second;
const stored = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const lively = !/"on":false/.test(stored("canli") ?? "");
const plan: OpeningPlan = {
  kind: !isFront(location.hash) || !lively ? "none" : matchMedia("(prefers-reduced-motion: reduce)").matches ? "still" : stored("acilis") ? "short" : "full",
  now,
  from: now,
  begun: performance.now(),
};
if (plan.kind === "full") plan.from = lastTurn(now);
if (plan.kind === "short") plan.from = (now - 2700 + 86400) % 86400;
Object.assign(window, { __acilis: plan });

const root = document.documentElement;
root.dataset.light = daylight(now) >= 0.5 ? "day" : "night";
document.querySelector("meta[name=theme-color]")?.setAttribute("content", root.dataset.light === "day" ? "#cfdfe4" : "#0d151a");
if (plan.kind !== "none") root.dataset.acilis = "bekliyor";

const hex = (c: string) => (c.startsWith("#") ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.match(/\d+/g)!.map(Number));
const blend = (a: string, b: number[], k: number) => `rgb(${hex(a).map((v, i) => Math.round(v + (b[i] - v) * k)).join()})`;

/** Bir anın bütün katmanları: gök, güneş ya da ay, siluet ve denizdeki yansıması. */
function scene(t: number, name: string): string {
  const tone = skyTone(t);
  const land = blend(tone.horizon, tone.night ? [6, 13, 26] : [44, 38, 66], tone.night ? 0.86 : 0.78);
  const sea = blend(tone.horizon, tone.night ? [5, 22, 40] : [70, 130, 156], tone.night ? 0.72 : 0.5);
  const deep = blend(tone.horizon, tone.night ? [3, 14, 28] : [44, 100, 130], 0.86);
  const path = `<svg viewBox="0 0 384 62" preserveAspectRatio="xMidYMax slice"><path d="${SKYLINE}"/></svg>`;
  return `<div class="an ${name}" style="--z:${tone.zenith};--h:${tone.horizon};--l:${land};--s:${sea};--d:${deep};--x:${tone.disc.x * 100}%;--y:${(tone.disc.y * 100).toFixed(1)}%" ${tone.night ? "data-gece" : ""}>
<i class="gok"></i><i class="gunes"></i>${path}<i class="su"></i><div class="ayna">${path}</div>${tone.night ? LIGHTS : ""}</div>`;
}
/** Siluetin dibinde yanan pencereler. */
const LIGHTS = `<div class="isik">${Array.from({ length: 34 }, (_, i) => {
  const at = (i * 61.8) % 100;
  return `<b style="left:${at.toFixed(1)}%;bottom:${(2 + ((i * 37) % 17) * 0.55).toFixed(1)}%;animation-delay:${((i * 0.41) % 3).toFixed(2)}s"></b>`;
}).join("")}</div>`;

const box = document.createElement("div");
box.id = "acilis";
box.setAttribute("aria-hidden", "true");
box.innerHTML = scene(now, "simdi") + (plan.kind === "full" && Math.abs(plan.from - now) > 1500 ? scene(plan.from, "once") : "");
document.body.prepend(box);
