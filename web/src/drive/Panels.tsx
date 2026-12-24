/** Sürerken görünenler: dönüş tarifi, vardiya paneli, karne, hedef listesi ve dokunmatik pedallar. */
import { type PointerEvent as Press, useRef } from "react";
import type { Landmark } from "../alive/places";
import { Badge, Icon } from "../components/ui";
import { distance } from "../format";
import { t } from "../i18n";
import type { SavedPlace } from "../settings";
import type { Controls } from "./controls";
import type { ShiftPlan } from "./jobs";
import type { Card, Ground } from "./shift";
import type { Way } from "./track";
import type { Goal, Report } from "./world";

const TURNS: Record<Way, { path: string; text: string }> = {
  left: { path: "M18 20v-8a4 4 0 00-4-4H6M10 4L6 8l4 4", text: "Sola dön" },
  right: { path: "M6 20v-8a4 4 0 014-4h8M14 4l4 4-4 4", text: "Sağa dön" },
  "keep-left": { path: "M16 20v-6L7 5M7 11V5h6", text: "Soldan devam" },
  "keep-right": { path: "M8 20v-6l9-9M11 5h6v6", text: "Sağdan devam" },
  back: { path: "M7 20V9a5 5 0 0110 0v6M13 11l4 4 4-4", text: "Geri dön" },
};
export const turnText = (way: Way) => t(TURNS[way].text);

/** Navigasyon tabelası: sıradaki dönüş üstte, varılacak yer altta. */
export function Guide({ goal, target, next, onOpen, onSkip }: { goal: Goal; target: NonNullable<Report["target"]>; next: Report["next"]; onOpen: () => void; onSkip: () => void }) {
  return (
    <div className="drive-guide">
      {next && next.distance < 900 && (
        <p className="drive-turn" data-near={next.distance < 60 || undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={TURNS[next.way].path} />
          </svg>
          <b>{distance(Math.max(10, Math.round(next.distance / 10) * 10))}</b>
          <span>{next.street || turnText(next.way)}</span>
        </p>
      )}
      <button type="button" className="drive-goal" onClick={onOpen}>
        <i aria-hidden="true" style={{ rotate: `${target.turn}rad` }}>
          <svg viewBox="0 0 24 24">
            <path d="M12 3l7 17-7-4-7 4z" />
          </svg>
        </i>
        <span>{goal.name}</span>
        <b>
          {distance(target.distance)}
          {target.seconds > 60 && `, ${t("{n} dk", { n: Math.round(target.seconds / 60) })}`}
        </b>
      </button>
      {target.distance > 3000 && target.seconds > 0 && (
        <button type="button" className="drive-skip" onClick={onSkip}>
          {t("Son kilometreye atla")}
        </button>
      )}
    </div>
  );
}

const clockText = (seconds: number) => `${Math.floor(Math.abs(seconds) / 60)}:${String(Math.round(Math.abs(seconds)) % 60).padStart(2, "0")}`;

/** Vardiya tabelası: sıradaki durak, kalan yol, yolcu ve tarife. */
export function Duty({ plan, job, ground }: { plan: ShiftPlan; job: NonNullable<Report["job"]>; ground: Ground }) {
  const boarding = job.phase === "start" || job.phase === "board";
  const close = !boarding && Math.abs(job.left) < (ground === "sea" ? 130 : 70);
  const word = boarding
    ? t(ground === "sea" ? "Yolcu alınıyor" : "Kapılar açık, yolcu biniyor")
    : close
      ? t(job.left < -8 ? "Geçtin, geri gel" : ground === "sea" ? "Yavaşla, iskeleye yanaş" : ground === "rail" ? "Fren, peronda tam dur" : ground === "air" ? "Yavaşla, istasyonda dur" : "Yavaşla, cepte dur")
      : distance(Math.max(0, job.left));
  return (
    <div className="drive-duty" data-close={close || undefined} data-open={boarding || undefined}>
      <Badge id={plan.line} />
      <p>
        <small>{boarding ? t("Durakta") : t("Sıradaki durak {n}/{m}", { n: job.index + 1, m: job.total })}</small>
        <b key={job.stop}>{job.stop}</b>
        <span>{word}</span>
      </p>
      <ul>
        <li title={t("Yolcu")}>
          <Icon name="people" />
          {job.aboard}
        </li>
        <li title={t("Yolcu rahatlığı")} data-low={job.comfort < 60 || undefined}>
          <Icon name="star" />
          {Math.round(job.comfort)}
        </li>
        <li title={t("Tarifeye göre")} data-low={job.late > 45 || undefined}>
          <Icon name="clock" />
          {job.late > 0 ? "+" : "−"}
          {clockText(job.late)}
        </li>
      </ul>
    </div>
  );
}

/** Sefer karnesi. */
export function Result({ card, plan, onNext, onOther, onFree }: { card: Card; plan: ShiftPlan; onNext: (() => void) | null; onOther: () => void; onFree: () => void }) {
  return (
    <div className="drive-card" role="dialog" aria-label={t("Sefer karnesi")}>
      <Badge id={plan.line} />
      <h2>{t(card.stars === 3 ? "Kusursuz sefer" : card.stars === 2 ? "İyi seferdi" : "Yolcular biraz sallandı")}</h2>
      <p className="drive-stars" role="img" aria-label={t("{n} yıldız", { n: card.stars })}>
        {[1, 2, 3].map((n) => (
          <svg key={n} viewBox="0 0 24 24" data-on={n <= card.stars || undefined}>
            <path d="M12 3l2.700 5.800 6.300.8-4.600 4.400 1.200 6.300L12 17.200 6.400 20.300l1.200-6.300L3 9.600l6.300-.8z" />
          </svg>
        ))}
      </p>
      <dl>
        <div>
          <dt>{t("Yolcu")}</dt>
          <dd>{card.carried}</dd>
        </div>
        <div>
          <dt>{t("Rahatlık")}</dt>
          <dd>{card.comfort}</dd>
        </div>
        <div>
          <dt>{t(card.late > 0 ? "Gecikme" : "Erken")}</dt>
          <dd>{clockText(card.late)}</dd>
        </div>
        <div>
          <dt>{t("Kaçan durak")}</dt>
          <dd>{card.missed}</dd>
        </div>
      </dl>
      {onNext && (
        <button type="button" className="drive-go" onClick={onNext} autoFocus>
          {t("Hatta devam et")}
        </button>
      )}
      <div className="drive-card-more">
        <button type="button" onClick={onOther}>
          {t("Başka görev")}
        </button>
        <button type="button" onClick={onFree}>
          {t("Serbest gez")}
        </button>
      </div>
    </div>
  );
}

/** Nereye sürüleceği: önce kayıtlı yerler, sonra yakındaki yapılar. */
export function Goals(props: { sights: { place: Landmark; distance: number; r: number }[]; saved: (SavedPlace & { label: string })[]; current: Goal | null; onPick: (goal: Goal | null) => void; onClose: () => void }) {
  const row = (key: string, name: string, under: string, right: string, goal: Goal) => (
    <li key={key}>
      <button type="button" aria-current={goal.name === props.current?.name || undefined} onClick={() => props.onPick(goal)}>
        <span>
          {name}
          <small>{under}</small>
        </span>
        {right && <b>{right}</b>}
      </button>
    </li>
  );
  return (
    <div className="drive-goals" role="dialog" aria-label={t("Hedef seç")}>
      <header>
        <h2>{t("Nereye sürelim?")}</h2>
        <button type="button" aria-label={t("Kapat")} onClick={props.onClose}>
          <Icon name="close" />
        </button>
      </header>
      <ul>
        {props.saved.map((p) => row(`${p.label}${p.lat}`, p.name, p.label, "", { name: p.name, lat: p.lat, lon: p.lon, r: 35 }))}
        {props.sights.map(({ place, distance: d, r }) => row(place.id, t(place.name), t(place.district), distance(d), { name: t(place.name), lat: place.lat, lon: place.lon, r }))}
      </ul>
      {props.current && (
        <button type="button" className="drive-free" onClick={() => props.onPick(null)}>
          {t("Hedefsiz gez")}
        </button>
      )}
    </div>
  );
}

/** Solda sürüklenen direksiyon, sağda gaz ve fren. Birkaç parmak birlikte çalışır. */
export function Pads({ controls, ground, onHorn }: { controls: Controls; ground: Ground; onHorn: () => void }) {
  const wheel = useRef<HTMLElement>(null);
  const from = useRef<{ id: number; x: number } | null>(null);
  const { touch } = controls;
  const steer = (value: number) => {
    // Ortada ince ayar, uçta tam dönüş.
    touch.steer = -Math.sign(value) * Math.abs(value) ** 1.35;
    if (wheel.current) wheel.current.style.rotate = `${value * 110}deg`;
  };
  const end = (e: Press) => {
    if (from.current?.id !== e.pointerId) return;
    from.current = null;
    steer(0);
  };
  /** Basılı tutulan düğme; parmak kayıp dışarı çıksa da bırakılana dek basılıdır. */
  const hold = (set: (on: boolean) => void) => {
    const free = (e: Press<HTMLButtonElement>) => {
      delete e.currentTarget.dataset.down;
      set(false);
    };
    return {
      onPointerDown: (e: Press<HTMLButtonElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.dataset.down = "true";
        set(true);
      },
      onPointerUp: free,
      onPointerCancel: free,
      onContextMenu: (e: { preventDefault: () => void }) => e.preventDefault(),
    };
  };
  const sea = ground === "sea";
  return (
    <>
      {(ground === "road" || sea) && (
        <div
          className="drive-steer"
          role="slider"
          aria-label={t(sea ? "Dümen" : "Direksiyon")}
          aria-valuemin={-100}
          aria-valuemax={100}
          aria-valuenow={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            from.current = { id: e.pointerId, x: e.clientX };
          }}
          onPointerMove={(e) => from.current?.id === e.pointerId && steer(Math.max(-1, Math.min(1, (e.clientX - from.current.x) / 74)))}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <i ref={wheel} aria-hidden="true">
            <svg viewBox="0 0 100 100">
              <circle cx="50" cy="50" r={sea ? 34 : 43} />
              <path d={sea ? "M50 4v92M4 50h92M17.500 17.500l65 65M82.500 17.500l-65 65" : "M10 46c24-8 56-8 80 0M50 58v34M41 50a9 9 0 0018 0 9 9 0 00-18 0"} />
            </svg>
          </i>
        </div>
      )}
      <div className="drive-pedals">
        <div className="drive-side">
          <button type="button" aria-label={t("Arkana bak")} title={t("Arkana bak")} {...hold((on) => (controls.back = on))}>
            <Icon name="behind" />
          </button>
          <button type="button" aria-label={t("Korna")} onPointerDown={onHorn}>
            <Icon name="horn" />
          </button>
        </div>
        <button type="button" data-pedal="brake" {...hold((on) => (touch.brake = on ? 1 : 0))}>
          {t(sea ? "Geri" : "Fren")}
        </button>
        <button type="button" data-pedal="gas" {...hold((on) => (touch.gas = on ? 1 : 0))}>
          {t(sea ? "İleri" : "Gaz")}
        </button>
      </div>
    </>
  );
}
