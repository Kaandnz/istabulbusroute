/**
 * Sayfanın ilk karesi: o saatin gökyüzü ve İstanbul silueti. Derlemede index.html'in içine gömülür;
 * hiçbir dosyayı beklemez. Harita yerine oturunca `opening/index.ts` bunu yumuşakça kaldırır.
 */
import { skyTone } from "../alive/skytone";
import { daylight } from "../map/sun";
import { HORIZON, isFront, lastTurn, type OpeningPlan, sunSpot } from "./plan";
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
  // Geri sarılan karede güneş, 3D sahnenin güneşiyle aynı yerdedir.
  const sun = name === "once" ? sunSpot(t, innerWidth, innerHeight) : { x: tone.disc.x, y: HORIZON * tone.disc.y };
  const land = blend(tone.horizon, tone.night ? [6, 13, 26] : [44, 38, 66], tone.night ? 0.86 : 0.78);
  const sea = blend(tone.horizon, tone.night ? [5, 22, 40] : [70, 130, 156], tone.night ? 0.72 : 0.5);
  const deep = blend(tone.horizon, tone.night ? [3, 14, 28] : [44, 100, 130], 0.86);
  const path = `<svg viewBox="0 0 384 62" preserveAspectRatio="xMidYMax slice">${SKYLINE.map((d) => `<path d="${d}"/>`).join("")}${tone.night ? LIGHTS : ""}</svg>`;
  return `<div class="an ${name}" style="--z:${tone.zenith};--h:${tone.horizon};--l:${land};--s:${sea};--d:${deep};--x:${(sun.x * 100).toFixed(1)}%;--y:${(sun.y * 100).toFixed(1)}%;--ufuk:${(HORIZON * 100).toFixed(2)}%" ${tone.night ? "data-gece" : ""}>
<i class="gok"></i><i class="gunes"></i>${path}<i class="su"></i><div class="ayna">${path}</div></div>`;
}
/** Siluetin dibinde yanan pencereler; yalnız karanın üstünde. */
const LIGHTS = Array.from({ length: 40 }, (_, i) => `<circle cx="${(6 + ((i * 61.8) % 190)).toFixed(1)}" cy="${(54 + ((i * 37) % 17) * 0.4).toFixed(1)}" r=".55" style="animation-delay:${((i * 0.41) % 3).toFixed(2)}s"/>`).join("");

const box = document.createElement("div");
box.id = "acilis";
box.setAttribute("aria-hidden", "true");
box.innerHTML = scene(now, "simdi") + (plan.kind === "full" && Math.abs(plan.from - now) > 1500 ? scene(plan.from, "once") : "");
document.body.prepend(box);

/** Saat: önce geri sarılır, sonra çekimle birlikte bugüne akar. Göğün neden değiştiğini tek başına anlatır. */
if (plan.kind === "full") {
  const clock = document.createElement("time");
  clock.id = "acilis-saat";
  clock.setAttribute("aria-hidden", "true");
  document.body.append(clock);
  const back = (plan.now - plan.from + 86400) % 86400;
  const show = (t: number) => {
    const m = Math.floor((((t % 86400) + 86400) % 86400) / 60);
    clock.textContent = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  };
  show(now);
  const step = () => {
    if (clock.dataset.akiyor) return;
    const k = Math.min(1, Math.max(0, (performance.now() - plan.begun - 250) / 1100));
    show(now - back * k * k * (3 - 2 * k));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
