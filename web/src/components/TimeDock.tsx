import { useEffect, useMemo, useRef, useState } from "react";
import { clock, DAY_SECONDS } from "../clock";
import { hhmm, number, serviceName, useClock } from "../format";
import { t, useLang } from "../i18n";
import { activeCounts, countActive, type Network } from "../map/network";
import { daylight } from "../map/sun";
import { useModes } from "../modes";
import type { Service } from "../types";
import { Icon, ModeToggles, Segmented } from "./ui";

const BUCKET = 600;
const RATES = [60, 300, 900];

export function TimeDock({ net, onVideo }: { net: Network | null; onVideo: () => void }) {
  useLang();
  const { service, live, rate } = useClock();
  const groups = useModes();
  const now = clock.now();
  const chart = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const playing = rate > 1;
  const [speed, setSpeed] = useState(RATES[1]);

  const { area, line, counts, peak } = useMemo(() => {
    const counts = net ? activeCounts(net, service, BUCKET, groups) : new Uint16Array(DAY_SECONDS / BUCKET);
    const peak = Math.max(1, ...counts);
    const y = (i: number) => (40 - (counts[i % counts.length] / peak) * 36).toFixed(2);
    const points = Array.from({ length: counts.length + 1 }, (_, i) => `${i},${y(i)}`).join("L");
    return { line: `M${points}`, area: `M0,40L${points}L${counts.length},40Z`, counts, peak };
  }, [net, service, groups]);

  // Grafiğin arkasındaki gece-gündüz: haritanın o saatte alacağı ışık.
  const sky = useMemo(() => {
    const stops = Array.from({ length: 49 }, (_, i) => {
      const k = daylight((i / 48) * (DAY_SECONDS - 1));
      return `rgb(from var(--night-band) r g b / ${((1 - k) * 0.5).toFixed(2)}) ${((i / 48) * 100).toFixed(1)}%`;
    });
    return `linear-gradient(to right, ${stops.join(",")})`;
  }, []);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      chart.current?.style.setProperty("--at", `${(clock.now() / DAY_SECONDS) * 100}%`);
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);

  const active = net ? countActive(net, service, now, groups) : null;
  const pointed = hover ?? 0;
  return (
    <section className="dock" aria-label={t("Saat")}>
      <div className="dock-clock">
        <time>{hhmm(now)}</time>
        <div className="dock-buttons">
          <button
            type="button"
            className="play"
            aria-label={playing ? t("Normal hıza dön") : t("Zamanı hızlandır")}
            title={playing ? t("Normal hıza dön") : t("Zamanı hızlandır")}
            onClick={() => clock.setRate(playing ? 1 : speed)}
          >
            <Icon name={playing ? "pause" : "play"} />
          </button>
          <button
            type="button"
            className="speed"
            title={t("Hızı değiştir")}
            onClick={() => {
              const next = RATES[(RATES.indexOf(speed) + 1) % RATES.length];
              setSpeed(next);
              if (playing) clock.setRate(next);
            }}
          >
            {t("{n} dk/sn", { n: speed / 60 })}
          </button>
          <button type="button" className="now" aria-pressed={live} onClick={() => clock.goLive()}>
            {t("Şimdi")}
          </button>
          <button type="button" className="film" aria-label={t("Günü video yap")} title={t("Günü video yap")} onClick={onVideo}>
            <Icon name="camera" />
          </button>
        </div>
      </div>
      <div className="dock-main">
        <div className="dock-top">
          <p className="dock-count">
            {active != null && (
              <>
                <b>{number.format(active)}</b> {t("araç yolda")} <small>{t("tarifeye göre")}</small>
              </>
            )}
          </p>
          <ModeToggles />
          <Segmented<Service>
            label={t("Gün")}
            value={service}
            onChange={(s) => clock.setService(s)}
            options={([0, 6, 7] as const).map((s) => ({ value: s, label: serviceName(s) }))}
          />
        </div>
        <div
          className="chart"
          ref={chart}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setHover(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * DAY_SECONDS);
          }}
          onPointerLeave={() => setHover(null)}
        >
          <svg viewBox={`0 0 ${counts.length} 40`} preserveAspectRatio="none" aria-hidden="true">
            <path className="area" d={area} />
            <path className="curve" d={line} />
          </svg>
          <div className="sky" style={{ background: sky }} />
          <div className="playhead" />
          <input
            type="range"
            min={0}
            max={DAY_SECONDS - 60}
            step={60}
            value={Math.floor(now / 60) * 60}
            aria-label={t("Günün saati")}
            aria-valuetext={`${hhmm(now)}, ${active ?? 0} ${t("araç yolda")}`}
            onChange={(e) => clock.seek(Number(e.target.value))}
          />
          {hover != null && net && (
            <output className="chart-tip" style={{ left: `${(pointed / DAY_SECONDS) * 100}%` }}>
              <b>{hhmm(pointed)}</b> {number.format(counts[Math.min(counts.length - 1, Math.floor(pointed / BUCKET))])}{" "}
              {t("araç")}
            </output>
          )}
        </div>
        <div className="hours" aria-hidden="true" data-peak={peak}>
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => (
            <span key={h} style={{ left: `${(h / 24) * 100}%` }}>
              {String(h % 24).padStart(2, "0")}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
