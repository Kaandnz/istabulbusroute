/** Araba sürme modu: tuvalin üstündeki göstergeler, araba seçimi ve dokunmatik pedallar. */
import { type PointerEvent as Press, useEffect, useRef, useState } from "react";
import type { Landmark } from "../alive/places";
import { alive, useAlive } from "../alive/state";
import { Icon } from "../components/ui";
import { distance } from "../format";
import { t, useLang } from "../i18n";
import type { LatLon } from "../types";
import { type CarId, CARS } from "./cars";
import { type Act, Controls } from "./controls";
import "./drive.css";
import { DriveWorld, type Report } from "./world";

const KEY = "araba";
const remembered = (): CarId => {
  const saved = localStorage.getItem(KEY);
  return CARS.some((c) => c.id === saved) ? (saved as CarId) : "taksi";
};
/** Günün gezilen saatleri; ilki şu an. */
const HOURS: { name: string; at: number | null }[] = [
  { name: "Şu an", at: null },
  { name: "Sabah", at: 9.6 * 3600 },
  { name: "Gün batımı", at: 17.35 * 3600 },
  { name: "Gece", at: 22 * 3600 },
];

export function Drive({ at, onClose }: { at: LatLon; onClose: () => void }) {
  useLang();
  const { sound } = useAlive();
  const view = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLCanvasElement>(null);
  const speed = useRef<HTMLElement>(null);
  const arrow = useRef<HTMLElement>(null);
  const world = useRef<DriveWorld | null>(null);
  const controls = useRef<Controls | null>(null);
  const [stage, setStage] = useState<"loading" | "choosing" | "driving" | "failed">("loading");
  const [car, setCar] = useState(remembered);
  const [hour, setHour] = useState(0);
  const [street, setStreet] = useState({ street: "", quarter: "" });
  const [far, setFar] = useState("");
  const [target, setTarget] = useState<Landmark | null>(null);
  const [goals, setGoals] = useState<{ place: Landmark; distance: number }[] | null>(null);
  const [note, setNote] = useState("");
  const [near, setNear] = useState<Landmark | null>(null);
  const [touch] = useState(() => matchMedia("(pointer: coarse)").matches);

  const act = useRef<(what: Act) => void>(() => {});
  act.current = (what) => {
    if (what === "leave") goals ? setGoals(null) : onClose();
    else if (what === "start") stage === "choosing" && start();
    else if (stage !== "driving") return;
    else if (what === "horn") world.current?.horn();
    else if (what === "rescue") world.current?.rescue();
    else {
      const view = world.current!.nextView();
      setNote(t(view === "chase" ? "Arkadan" : view === "far" ? "Uzaktan" : "Sürücü gözünden"));
    }
  };

  useEffect(() => {
    let paper: CanvasRenderingContext2D | null = null;
    let beat = 0;
    const report = (r: Report) => {
      if (speed.current) speed.current.textContent = String(Math.round(r.speed));
      setStreet((s) => (s.street === r.street && s.quarter === r.quarter ? s : { street: r.street, quarter: r.quarter }));
      setNear(r.near);
      if (r.target) {
        setFar(distance(r.target.distance));
        if (arrow.current) arrow.current.style.rotate = `${r.target.turn}rad`;
      }
      // Haritacık saniyede beş kez yeter.
      if (chart.current && beat++ % 2 === 0) {
        paper ??= chart.current.getContext("2d");
        if (paper) made.chart(paper, chart.current.width);
      }
    };
    const made = new DriveWorld(view.current!, at, remembered(), {
      ready: () => {
        setStage((s) => (s === "loading" ? "choosing" : s));
        // Boş boş gezilmesin: yakındaki bir yapı hedef olarak gelir.
        const first = made.sights().find((s) => s.distance > 650)?.place ?? null;
        made.target = first;
        setTarget(first);
      },
      failed: () => setStage("failed"),
      report,
      arrived: (place) => {
        setTarget(null);
        setNote(t("Vardın: {place}", { place: t(place.name) }));
      },
    });
    world.current = made;
    controls.current = new Controls((what) => act.current(what));
    made.before = () => {
      controls.current!.read(made.pedals);
      made.behind = controls.current!.behind;
    };
    return () => {
      controls.current?.dispose();
      made.dispose();
      world.current = null;
    };
  }, []);
  useEffect(() => {
    if (world.current) world.current.paused = goals !== null;
  }, [goals]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(""), 2600);
    return () => clearTimeout(timer);
  }, [note]);
  // Sürerken ekran kararmasın.
  useEffect(() => {
    if (stage !== "driving" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    const hold = () => !document.hidden && navigator.wakeLock.request("screen").then((l) => (lock = l), () => {});
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, [stage]);

  const start = () => {
    world.current?.begin();
    setStage("driving");
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const choose = (id: CarId) => {
    setCar(id);
    localStorage.setItem(KEY, id);
    world.current?.choose(id);
  };
  const turnClock = () => {
    const next = (hour + 1) % HOURS.length;
    setHour(next);
    if (world.current) world.current.hour = HOURS[next].at;
    setNote(t(HOURS[next].name));
  };
  const aim = (place: Landmark | null) => {
    if (world.current) world.current.target = place;
    setTarget(place);
    setGoals(null);
  };

  // Tuvali sürüklemek etrafa baktırır: ekranın kısa kenarının yarısı kadar kaydırma tam arkaya döndürür.
  const drag = useRef<{ id: number; x: number; y: number; at: number; pace: number } | null>(null);
  const move = (e: Press) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const turn = ((e.clientX - d.x) / Math.min(innerWidth, innerHeight)) * Math.PI * 2;
    world.current?.look(turn, ((e.clientY - d.y) / innerHeight) * 1.5);
    const pace = d.pace + (turn / Math.max(0.004, (e.timeStamp - d.at) / 1000) - d.pace) * 0.35;
    Object.assign(d, { x: e.clientX, y: e.clientY, at: e.timeStamp, pace });
  };
  const drop = (e: Press) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    drag.current = null;
    if (e.timeStamp - d.at < 70) world.current?.fling(d.pace);
  };

  const driving = stage === "driving";
  return (
    <section className="drive" data-stage={stage} data-touch={touch || undefined} aria-label={t("Araba sür")}>
      <div
        ref={view}
        className="drive-view"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, pace: 0 };
        }}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={drop}
      />
      <button type="button" className="drive-exit" onClick={onClose} aria-label={t("Haritaya dön")}>
        <Icon name="back" />
        <span>{t("Haritaya dön")}</span>
      </button>

      {stage === "loading" && (
        <p className="drive-wait" role="status">
          <span className="drive-wheel" aria-hidden="true" />
          {t("Sokaklar kuruluyor…")}
        </p>
      )}
      {stage === "failed" && (
        <div className="drive-wait" role="alert">
          {t("Harita parçaları inemedi. İnternetini kontrol edip yeniden dene.")}
          <button type="button" onClick={onClose}>
            {t("Haritaya dön")}
          </button>
        </div>
      )}

      {stage === "choosing" && (
        <div className="drive-start">
          <div className="drive-cars" role="radiogroup" aria-label={t("Arabanı seç")}>
            {CARS.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={c.id === car} onClick={() => choose(c.id)}>
                <i style={{ background: c.paint }} aria-hidden="true" />
                <b>{t(c.name)}</b>
                <small>{t("{n} km/sa", { n: Math.round((c.top * 3.6) / 5) * 5 })}</small>
              </button>
            ))}
          </div>
          <button type="button" className="drive-go" onClick={start} autoFocus>
            <Icon name="car" />
            {t("Sür")}
          </button>
          <p className="drive-help">
            {touch
              ? t("Solda direksiyon, sağda gaz ve fren.")
              : t("Oklar ya da WASD: sür. Boşluk: el freni. B: arkana bak. C: kamera. H: korna. R: yola dön.")}
          </p>
        </div>
      )}

      {driving && (
        <>
          <header className="drive-top">
            {(street.street || street.quarter) && (
              <p className="drive-sign" key={street.street || street.quarter}>
                {street.street && street.quarter && <small>{street.quarter}</small>}
                <b>{street.street || street.quarter}</b>
              </p>
            )}
            <button type="button" className="drive-goal" onClick={() => setGoals(world.current!.sights().filter((s) => s.distance > 120).slice(0, 14))}>
              {target ? (
                <>
                  <i ref={arrow} aria-hidden="true">
                    <svg viewBox="0 0 24 24">
                      <path d="M12 3l7 17-7-4-7 4z" />
                    </svg>
                  </i>
                  <span>{t(target.name)}</span>
                  <b>{far}</b>
                </>
              ) : (
                <>
                  <Icon name="pin" />
                  <span>{t("Hedef seç")}</span>
                </>
              )}
            </button>
          </header>

          <div className="drive-chart">
            <canvas ref={chart} width={320} height={320} aria-hidden="true" />
            <i aria-hidden="true" />
            <small>© OpenStreetMap</small>
          </div>

          <p className="drive-speed led" aria-label={t("Hız")}>
            <b ref={speed}>0</b>
            <small>{t("km/sa")}</small>
          </p>

          <div className="drive-tools" role="group" aria-label={t("Sürüş")}>
            <button type="button" onClick={() => act.current("view")} aria-label={t("Kamera açısı")} title={`${t("Kamera açısı")} (C)`}>
              <Icon name="camera" />
            </button>
            <button type="button" onClick={turnClock} aria-label={t("Günün saati")} title={t("Günün saati")}>
              <Icon name="clock" />
            </button>
            <button type="button" onClick={() => act.current("rescue")} aria-label={t("Yola dön")} title={`${t("Yola dön")} (R)`}>
              <Icon name="road" />
            </button>
            <button type="button" onClick={() => alive.set({ sound: !sound })} aria-label={t(sound ? "Sesi kapat" : "Sesi aç")} title={t(sound ? "Sesi kapat" : "Sesi aç")}>
              <Icon name={sound ? "sound" : "mute"} />
            </button>
          </div>

          {near && near !== target && (
            <p className="drive-near" key={near.id} aria-live="polite">
              {t(near.name)}
              {near.year > 0 && <small>{near.year}</small>}
            </p>
          )}
          {touch && controls.current && <Pads controls={controls.current} onHorn={() => act.current("horn")} />}
        </>
      )}
      {note && (
        <p className="drive-note" role="status" key={note}>
          {note}
        </p>
      )}

      {goals && (
        <div className="drive-goals" role="dialog" aria-label={t("Hedef seç")}>
          <header>
            <h2>{t("Nereye sürelim?")}</h2>
            <button type="button" aria-label={t("Kapat")} onClick={() => setGoals(null)}>
              <Icon name="close" />
            </button>
          </header>
          <ul>
            {goals.map(({ place, distance: d }) => (
              <li key={place.id}>
                <button type="button" aria-current={place === target || undefined} onClick={() => aim(place)}>
                  <span>
                    {t(place.name)}
                    <small>{t(place.district)}</small>
                  </span>
                  <b>{distance(d)}</b>
                </button>
              </li>
            ))}
          </ul>
          {target && (
            <button type="button" className="drive-free" onClick={() => aim(null)}>
              {t("Hedefsiz gez")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Solda sürüklenen direksiyon, sağda gaz ve fren. Birkaç parmak birlikte çalışır. */
function Pads({ controls, onHorn }: { controls: Controls; onHorn: () => void }) {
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
  return (
    <>
      <div
        className="drive-steer"
        role="slider"
        aria-label={t("Direksiyon")}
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
            <circle cx="50" cy="50" r="43" />
            <path d="M10 46c24-8 56-8 80 0M50 58v34M41 50a9 9 0 0018 0 9 9 0 00-18 0" />
          </svg>
        </i>
      </div>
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
          {t("Fren")}
        </button>
        <button type="button" data-pedal="gas" {...hold((on) => (touch.gas = on ? 1 : 0))}>
          {t("Gaz")}
        </button>
      </div>
    </>
  );
}
