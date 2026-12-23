import type { CSSProperties, ReactNode } from "react";
import { skyNow } from "../alive/sky";
import { skyTone } from "../alive/skytone";
import { useAlive } from "../alive/state";
import { SKYLINE } from "../opening/skyline";
import { clock } from "../clock";
import { useClock } from "../format";
import { t, useLang } from "../i18n";
import { useLive } from "../live";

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
        {SKYLINE.map((d) => <path key={d} d={d} />)}
      </svg>
      <div className="sky-text">
        <small>{sub ?? [t(hello), weather].filter(Boolean).join(", ")}</small>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}
