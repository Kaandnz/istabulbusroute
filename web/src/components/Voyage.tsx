import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { placeIdOf } from "../alive/places";
import { spotOf } from "../alive/sights";
import type { Ambience, Around } from "../alive/ambience";
import { announce, chimeOnce, hush } from "../alive/sound";
import { alive, useAlive } from "../alive/state";
import { clock } from "../clock";
import { hhmm, span, upper, useClock } from "../format";
import type { Mode } from "../types";
import { getLang, t, useLang } from "../i18n";
import { inkOn, labelOf, lineOf } from "../lines";
import type { MapController } from "../map/MapController";
import type { Leg, Voyage, VoyageStep } from "../map/voyage";
import { href } from "../route";
import { Miniature } from "./Explore";
import { Badge, Icon } from "./ui";

/** Ekranda oynayan yolculuk. */
export interface Trip {
  kind: "ride" | "plan";
  /** Bindiğimiz ya da ilk bineceğimiz hat. */
  line: string;
  from: string;
  to: string;
  /** Planlanan yolculukta parçalar ve varış özetindeki satır. */
  legs: Leg[];
  lines: string[];
  minutes: number;
  fare: string;
}

export const BOARDING_MS = 1500;

/** Kartı okut, ışık yeşile dönsün, yola çık. */
export function Boarding({ trip, onSkip }: { trip: Trip; onSkip: () => void }) {
  useLang();
  const { sound } = useAlive();
  useEffect(() => {
    if (!sound) return;
    const timer = setTimeout(chimeOnce, 560);
    return () => clearTimeout(timer);
  }, []);
  const ride = trip.legs.find((l) => l.kind === "ride");
  const color = ride?.kind === "ride" ? ride.color : "#d3202e";
  return (
    <div className="boarding" role="status" onClick={onSkip} style={{ "--c": color, "--ink": inkOn(color) } as CSSProperties}>
      <div className="reader">
        <div className="reader-led led">
          <span data-when="before">{t("KARTINI OKUT")}</span>
          <span data-when="after">{t("İYİ YOLCULUKLAR")}</span>
        </div>
        <div className="reader-pad">
          <i />
          <i />
          <i />
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12.500l4.500 4.500L19 7.500" />
          </svg>
        </div>
      </div>
      <div className="fare-card">
        <b>{t("İstanbul")}</b>
        <span>
          {trip.lines.slice(0, 3).map((id) => (
            <Badge key={id} id={id} />
          ))}
        </span>
        <small>
          {trip.from} – {trip.to}
        </small>
      </div>
    </div>
  );
}

const SPEEDS = [1, 4, 12];
const CAMERA: Record<VoyageStep["camera"], string> = {
  auto: "Kamera kendi geziyor",
  behind: "Arkadan",
  front: "Önden",
  beside: "Yandan",
  above: "Yukarıdan",
  free: "Sen çeviriyorsun",
};

/** Tabelaya sığmayan ad, gerçek otobüs tabelasındaki gibi kayar. */
function Roll({ text }: { text: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(0);
  useLayoutEffect(() => setOver(Math.max(0, box.current!.scrollWidth - box.current!.clientWidth)), [text]);
  return (
    <span ref={box} data-roll={over > 0 || undefined} style={{ "--over": `${-over - 4}px`, "--roll": `${3 + over / 45}s` } as CSSProperties}>
      <i>{text}</i>
    </span>
  );
}

const SOUNDS: Partial<Record<Mode, Around["on"]>> = { ferry: "sea", tram: "tram", funicular: "tram", metro: "train", train: "train", cable: "walk" };
const isNight = () => document.documentElement.dataset.light === "night";

/** Altta duran çubuk: nerede olduğun, sıradaki ne, nasıl çıkarsın. */
export function VoyageBar({ trip, step, run, onLeave }: { trip: Trip; step: VoyageStep; run: Voyage | null; onLeave: () => void }) {
  useLang();
  const { rate } = useClock();
  const { sound } = useAlive();
  const said = useRef("");
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && leave.current();
    addEventListener("keydown", key);
    return () => {
      removeEventListener("keydown", key);
      hush();
    };
  }, []);

  const leg = trip.legs[step.leg];
  const riding = leg.kind === "ride";
  const next = trip.legs[step.leg + 1];
  const nextRide = trip.legs.slice(step.leg + 1).find((l) => l.kind === "ride");
  const last = riding && leg.stops.length > 0 && step.index >= leg.stops.length - 1;
  const paused = rate === 0;

  useEffect(() => {
    if (!sound || trip.kind !== "ride" || clock.rate > 4 || step.eta > 45 || said.current === String(step.index)) return;
    said.current = String(step.index);
    announce(t(last ? "Son durak, {name}" : "Sıradaki durak, {name}", { name: step.next }), getLang());
  }, [step, sound]);

  // Ortam sesi kendi paketinde iner; ses kapalıysa hiç inmez.
  const ambience = useRef<Ambience | null>(null);
  const on = leg.kind !== "ride" ? "walk" : SOUNDS[lineOf(leg.line).mode] ?? "road";
  useEffect(() => {
    if (!sound) return;
    let gone = false;
    import("../alive/ambience").then(({ Ambience }) => {
      if (gone) return;
      ambience.current = new Ambience();
      ambience.current.set({ on, night: isNight(), paused });
    });
    return () => {
      gone = true;
      ambience.current?.stop();
      ambience.current = null;
    };
  }, [sound]);
  useEffect(() => ambience.current?.set({ on, night: isNight(), paused }), [on, paused]);

  // Planda ara durak adları yok; nerede ineceğin yazar.
  const [small, big] = riding
    ? leg.stops.length
      ? [last ? t("Son durak") : step.stopped ? t("Durakta") : t("Sıradaki durak"), step.next]
      : [t("Şurada in"), next?.kind === "walk" ? nameOf(trip, step.leg) : trip.to]
    : leg.kind === "wait"
      ? [t("Durağa vardın"), t("Bekle, geliyor")]
      : nextRide
        ? [t("Şuraya yürü"), nameOf(trip, step.leg)]
        : [t("Az kaldı, yürü"), trip.to];

  const coded = riding ? leg : leg.kind === "wait" ? nextRide : undefined;
  const code = coded?.kind === "ride" ? upper(labelOf(lineOf(coded.line))) : "";
  return (
    <>
    <p className="voyage-note">{t("Tarifeye göre canlandırma")}</p>
    <section className="voyage" data-kind={trip.kind} aria-label={t("Yolculuk")}>
      <ol className="strip" style={{ "--k": step.progress } as CSSProperties}>
        {trip.legs.map((l, i) => (
          <li
            key={i}
            data-kind={l.kind}
            data-state={i < step.leg ? "done" : i === step.leg ? "now" : undefined}
            style={{ flexGrow: Math.max(6, l.t1 - l.t0), "--c": l.kind === "ride" ? l.color : undefined, "--p": i < step.leg ? 1 : i === step.leg ? step.part : 0 } as CSSProperties}
          >
            <button type="button" disabled={trip.kind === "ride"} onClick={() => run?.jump(i)} aria-label={partName(l, trip, i)}>
              <i />
            </button>
          </li>
        ))}
      </ol>
      <div className="voyage-body led">
        <span className="led-code" key={riding ? leg.line : leg.kind} data-long={code.length > 4 || undefined}>
          {code || <Icon name="paw" />}
        </span>
        <p className="stage-text">
          <small>
            {code.length > 4 && <b>{code}</b>}
            {small}
          </small>
          <Roll key={big} text={upper(big)} />
        </p>
        <p className="stage-eta">
          <b>{step.eta < 45 && riding && leg.stops.length ? t("ŞİMDİ") : `${Math.max(1, Math.round(step.eta / 60))} ${t("DK")}`}</b>
          <small>{hhmm(step.clock)}</small>
        </p>
      </div>
      <div className="voyage-tools">
        <button type="button" aria-label={paused ? t("Devam et") : t("Duraklat")} onClick={() => run?.setPaused(!paused)}>
          <Icon name={paused ? "play" : "pause"} />
        </button>
        {trip.kind === "ride" && (
          <button type="button" title={t("Hızı değiştir")} onClick={() => run?.setRate(SPEEDS[(SPEEDS.indexOf(rate) + 1) % SPEEDS.length])}>
            {paused ? "–" : `${rate}×`}
          </button>
        )}
        <button type="button" className="voyage-leave" onClick={onLeave}>
          {trip.kind === "ride" ? t("Araçtan in") : t("Kapat")}
        </button>
      </div>
      <div className="voyage-side">
        <button type="button" data-camera={step.camera} title={t(CAMERA[step.camera])} aria-label={`${t("Kamera")}: ${t(CAMERA[step.camera])}`} onClick={() => run?.turnCamera()}>
          <Icon name="camera" />
        </button>
        <button type="button" aria-pressed={sound} aria-label={t("Ses")} title={t("Ses")} onClick={() => alive.set({ sound: !sound })}>
          <Icon name={sound ? "sound" : "mute"} />
        </button>
      </div>
    </section>
    </>
  );
}

/** Yürünen parçanın sonunda, binilen parçanın bittiği yerdeki durağın adı. */
export type Named = Leg & { place?: string };
const nameOf = (trip: Trip, i: number) => (trip.legs[i] as Named).place ?? trip.to;
const partName = (l: Leg, trip: Trip, i: number) =>
  l.kind === "ride" ? labelOf(lineOf(l.line)) : l.kind === "wait" ? t("Bekle, geliyor") : `${t("Yürü")}: ${nameOf(trip, i)}`;

/** Yanından geçilen yer: maketi, adı ve hangi yanında olduğu. */
export function Passing({ id, side }: { id: string; side: "left" | "right" }) {
  useLang();
  return (
    <div className="passing" data-side={side} role="status" key={id}>
      <Miniature id={id} eager />
      <span>
        <small>{side === "left" ? t("Solunda") : t("Sağında")}</small>
        <b>{t(spotOf(id).name)}</b>
      </span>
    </div>
  );
}

const CONFETTI = Array.from({ length: 34 }, (_, i) => ({
  left: (i * 37) % 100,
  delay: ((i * 53) % 60) / 100,
  spin: ((i * 97) % 360) + 360,
  color: ["#d3202e", "#f0b429", "#0077b0", "#2e7d4f", "#5344ae", "#ffffff"][i % 6],
  drift: ((i * 71) % 120) - 60,
}));

/** Varış: kısa özet ve yolda görülenler. */
export function Arrived({ trip, seen, map, onAgain, onClose, onSteps }: { trip: Trip; seen: string[]; map: MapController | null; onAgain: () => void; onClose: () => void; onSteps: () => void }) {
  useLang();
  const close = useRef<HTMLButtonElement>(null);
  /** Video: çekiliyor ya da paylaşılmaya hazır. Paylaşma menüsü yeni bir dokunuş ister, o yüzden iki adım. */
  const [clip, setClip] = useState<null | "filming" | File>(null);
  const [filmed, setFilmed] = useState(0);
  const film = async () => {
    if (!map) return;
    const { canClip, recordTrip } = await import("../map/clip");
    if (!canClip()) return setClip(null);
    setClip("filming");
    setClip(await recordTrip(map, trip, setFilmed).done);
  };
  const send = async (file: File) => {
    if (navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file], text: t("{place}, kapıdan kapıya {n} dk", { place: trip.to, n: trip.minutes }) });
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
      }
    }
    (await import("../send")).saveFile(file, file.name);
  };
  useEffect(() => {
    close.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  return (
    <div className="arrived" role="dialog" aria-label={t("Vardın!")} data-filming={clip === "filming" || undefined}>
      <div className="confetti" aria-hidden="true">
        {CONFETTI.map((c, i) => (
          <i key={i} style={{ left: `${c.left}%`, background: c.color, animationDelay: `${c.delay}s`, "--spin": `${c.spin}deg`, "--drift": `${c.drift}px` } as CSSProperties} />
        ))}
      </div>
      <div className="arrived-card">
        <button type="button" className="dialog-close" aria-label={t("Kapat")} onClick={onClose}>
          <Icon name="close" />
        </button>
        <h2>{trip.kind === "plan" ? t("Vardın!") : t("Son durak")}</h2>
        <p className="arrived-to">{trip.to}</p>
        <p className="arrived-facts">
          <span>{t(trip.kind === "plan" ? "Kapıdan kapıya {n} dk" : "{n} dk", { n: trip.minutes })}</span>
          {trip.lines.map((id) => (
            <Badge key={id} id={id} />
          ))}
          {trip.fare && <span>{trip.fare}</span>}
        </p>
        {seen.length > 0 && (
          <>
            <p className="arrived-seen">{t("Yolda gördüklerin")}</p>
            <div className="shelf">
              {seen.slice(-6).map((id) => (
                <a key={id} className="seen" href={href({ view: "place", id: placeIdOf(spotOf(id)) })} onClick={onClose}>
                  <Miniature id={id} eager />
                  <small>{t(spotOf(id).name)}</small>
                </a>
              ))}
            </div>
          </>
        )}
        {trip.kind === "plan" && (
          <button type="button" className="arrived-clip" disabled={clip === "filming"} onClick={() => (clip instanceof File ? void send(clip) : void film())}>
            <Icon name={clip instanceof File ? "share" : "camera"} />
            {clip === "filming" ? t("Video çekiliyor, %{n}", { n: Math.round(filmed * 100) }) : clip instanceof File ? t("Videoyu paylaş") : t("10 saniyelik videosunu yap")}
          </button>
        )}
        <div className="arrived-buttons">
          <button type="button" onClick={onAgain}>
            {trip.kind === "plan" ? t("Baştan izle") : t("Yeniden bin")}
          </button>
          <button ref={close} type="button" className="primary" onClick={trip.kind === "plan" ? onSteps : onClose}>
            {trip.kind === "plan" ? t("Adımları göster") : t("Haritaya dön")}
          </button>
        </div>
      </div>
    </div>
  );
}

export const spanMinutes = (legs: Leg[]) => span(legs[0].t0, legs[legs.length - 1].t1);
