import type { CSSProperties, ReactNode } from "react";
import { skyNow } from "../alive/sky";
import { skyTone } from "../alive/skytone";
import { useAlive } from "../alive/state";
import { clock } from "../clock";
import { useClock } from "../format";
import { t, useLang } from "../i18n";
import { useLive } from "../live";

const minaret = (x: number, h: number) => `M${x - 0.9} 62V${62 - h}h1.8V62zM${x - 1.5} ${62 - h * 0.72}h3v1.1h-3zM${x - 1.1} ${62 - h}L${x} ${55 - h}l1.100 7z`;
const dome = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r * 0.82} 0 0 1 ${r * 2} 0z`;

/** Panelin kendi renginde kesilmiş İstanbul silueti: soldan sağa Süleymaniye, Galata, Ayasofya, Kız Kulesi, köprü. */
const SKYLINE = [
  "M0 62V53c12-2 22-4 34-4 18 0 26 3 40 3 16 0 24-2 36-2 18 0 30 3 46 3 14 0 26 1 44 5v4z",
  // Süleymaniye
  "M18 52h38v-9H18z", dome(37, 43, 10), dome(26, 46, 5.5), dome(48, 46, 5.5), minaret(15, 38), minaret(59, 38), minaret(20, 31), minaret(54, 31),
  // Galata
  "M82 54V28h10v26zM80.500 30h13v-3h-13zM81.500 27L87 15l5.500 12z",
  // Ayasofya
  "M108 53h46V42h-46z", dome(131, 42, 12), dome(116, 45, 7), dome(146, 45, 7), minaret(105, 34), minaret(157, 34), minaret(111, 27), minaret(151, 27),
  // Topkapı
  "M172 56v-9h20v9zM179 47V34h6v13zM178 34l4-8 4 8z",
  // Kız Kulesi
  "M224 62c2-3 5-4 10-4s9 1 11 4zM230 58V46h7v12zM229 46h9v-1.500h-9z", dome(233.5, 44.5, 3), "M233 41.500v-7h1v7z",
  // Boğaz köprüsü
  "M262 62V50h122v2H266v10zM288 62V26h3v36zM358 62V26h3v36z",
  "M262 47Q278 40 289 27Q324 62 360 27Q370 40 384 46V45Q370 38 360 25.600Q324 59.500 289 25.600Q278 38 262 45.800z",
  ...[300, 308, 316, 324, 332, 340, 348].map((x) => `M${x} ${43 - Math.abs(x - 324) * 0.26 + 0.2}h.7V50h-.7z`),
].join("");

const STARS = [[6, 22], [14, 48], [22, 14], [31, 36], [44, 20], [52, 46], [61, 12], [70, 34], [78, 18], [86, 44], [93, 26], [38, 58], [66, 56], [12, 66]];

/** Panelin tepesi: haritayla aynı gökyüzü. */
export function SkyHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  useLang();
  useClock();
  useLive();
  useAlive();
  const now = clock.now();
  const tone = skyTone(now);
  const air = skyNow(now);
  const hour = now / 3600;
  const hello = hour < 5 || hour >= 22 ? "İyi geceler" : hour < 11 ? "Günaydın" : hour < 17.5 ? "İyi günler" : "İyi akşamlar";
  const weather = air.name && `${air.temp != null ? `${air.temp}° ` : ""}${t(air.name)}`;
  return (
    <div
      className="sky-head"
      data-night={tone.night || undefined}
      style={{ "--zenith": tone.zenith, "--horizon": tone.horizon, "--sky-ink": tone.ink, "--x": `${tone.disc.x * 100}%`, "--y": `${tone.disc.y * 100}%` } as CSSProperties}
    >
      {tone.night && STARS.map(([x, y], i) => <i key={x} className="star" style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${i * 0.37}s` }} />)}
      <i className="disc" />
      <svg viewBox="0 0 384 62" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <path d={SKYLINE} />
      </svg>
      <div className="sky-text">
        <small>{sub ?? [t(hello), weather].filter(Boolean).join(", ")}</small>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}
