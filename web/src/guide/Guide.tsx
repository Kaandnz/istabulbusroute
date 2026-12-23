/** Yoldayım ekranı: konumu izler, sıradaki işi büyük yazar, inmeden bir durak önce uyarır. Açılınca iner. */
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { alarm, context } from "../alive/sound";
import { alive } from "../alive/state";
import { loadLine, loadPlan } from "../api";
import { useBack } from "../back";
import { clock, DAY_SECONDS } from "../clock";
import { Badge, Icon } from "../components/ui";
import { type Fix, Guide as Tracker, type GuideEvent, type Part, partsOf, type RidePart } from "../engine/guide";
import { atTime, bound, distance, hhmm, pierName } from "../format";
import { getLang, t, useLang } from "../i18n";
import { groupOfLine, labelOf, lineOf } from "../lines";
import type { MapController } from "../map/MapController";
import type { Prefer } from "../settings";
import type { Group, Journey, LatLon, PlanOption, Service } from "../types";
import { stopTrip } from "./trip";
import "./guide.css";

export interface Going {
  option: PlanOption;
  journey: Journey;
  from: LatLon;
  to: LatLon;
  target: string;
}
interface Ask {
  service: Service;
  groups: ReadonlySet<Group>;
  prefer: Prefer;
  stepfree: boolean;
}

/** Tarife gece yarısını aşınca 24:10 yazar; şu anki saat de o sayıya çevrilir. */
const nowFor = (first: number) => {
  const now = clock.real();
  return first - now > DAY_SECONDS / 2 ? now + DAY_SECONDS : now;
};

async function trackerFor({ option, journey, from, to }: Going): Promise<Tracker> {
  const details = await Promise.all(option.legs.map((leg) => loadLine(leg.line).catch(() => null)));
  const parts = partsOf(from, to, option, journey, (leg) => details[option.legs.indexOf(leg)]?.patterns.find((p) => p.id === leg.pattern)?.stops ?? []);
  return new Tracker(parts, nowFor(journey.times[0]));
}

const door = (o: PlanOption, j: Journey) => [j.times[0] - o.walks[0].seconds, j.times[j.times.length - 1] + o.walks[o.walks.length - 1].seconds];

export function Guide({ going, ask, map, onClose }: { going: Going; ask: Ask; map: MapController | null; onClose: () => void }) {
  useLang();
  const [trip, setTrip] = useState(going);
  const [tracker, setTracker] = useState<Tracker | null>(null);
  const [, redraw] = useState(0);
  const [note, setNote] = useState("");
  const [trouble, setTrouble] = useState<"" | "denied" | "weak">("");
  const [told, setTold] = useState(() => localStorage.getItem("yolda-bilgi") === "1");
  const fix = useRef<{ at: Fix; heading: number | null; fresh: boolean } | null>(null);
  const live = useRef({ trip, tracker });
  live.current = { trip, tracker };
  useBack(true, onClose);

  useEffect(() => {
    let gone = false;
    trackerFor(trip).then((made) => !gone && setTracker(made));
    return () => void (gone = true);
  }, [trip]);

  // Konum yalnız bu ekran açıkken izlenir; hesap telefonda yapılır.
  useEffect(() => {
    void context().resume();
    if (!navigator.geolocation) return setTrouble("denied");
    const id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        fix.current = { at: { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }, heading: coords.heading, fresh: true };
        setTrouble(coords.accuracy > 250 ? "weak" : "");
      },
      (err) => setTrouble(err.code === err.PERMISSION_DENIED ? "denied" : "weak"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // Ekran açık kalır; sekmeye dönülünce kilit yeniden alınır.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const hold = () => {
      if (document.visibilityState !== "visible" || over) return;
      navigator.wakeLock?.request("screen").then((got) => (over ? void got.release() : (lock = got)), () => {});
    };
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", hold);
      void lock?.release();
    };
  }, []);

  /** Araç kaçtı ya da yoldan çıkıldı: bulunulan yerden yeniden hesaplanır, aynı hat hâlâ iyiyse o seçilir. */
  const searching = useRef(false);
  const again = async (why: "missed" | "astray", part: Part) => {
    if (searching.current) return;
    searching.current = true;
    try {
      const { trip } = live.current;
      const at = fix.current?.at ?? trip.from;
      const now = nowFor(trip.journey.times[0]);
      const plan = await loadPlan({ lat: at.lat, lon: at.lon }, trip.to, ask.service, ask.groups, ask.prefer, ask.stepfree);
      const list = plan.journeys
        .map((journey) => ({ journey, option: plan.options[journey.option] }))
        .filter((x) => door(x.option, x.journey)[0] >= now - 20)
        .sort((a, b) => door(a.option, a.journey)[1] - door(b.option, b.journey)[1]);
      if (!list.length) return setNote(t("Bu saatten sonra başka sefer bulunamadı."));
      const lost = part.kind === "ride" ? part.line : null;
      const best = door(list[0].option, list[0].journey)[1];
      const pick = list.find((x) => x.option.legs[0].line === lost && door(x.option, x.journey)[1] <= best + 300) ?? list[0];
      const next = { line: labelOf(lineOf(pick.option.legs[0].line)), time: atTime(pick.journey.times[0]), end: atTime(door(pick.option, pick.journey)[1]) };
      setNote(
        why === "missed" && lost
          ? t("{line} kaçtı. Sıradaki {next}, {time}. {end} oradasın.", { ...next, line: labelOf(lineOf(lost)), next: next.line })
          : t("Yol değişti. {line} {time} kalkıyor, {end} oradasın.", next),
      );
      setTrip({ ...trip, from: { lat: at.lat, lon: at.lon }, option: pick.option, journey: pick.journey });
    } catch {
      setNote(t("Yeni yol bulunamadı, tekrar deneniyor."));
    } finally {
      searching.current = false;
    }
  };

  const react = (event: GuideEvent, tracker: Tracker) => {
    const view = tracker.view();
    const part = tracker.parts[view.part];
    if (event === "soon" || event === "off") {
      const name = (part as RidePart).alight?.name ?? "";
      alarm(event === "off");
      navigator.vibrate?.(event === "off" ? [350, 120, 350, 120, 350] : [220, 110, 220]);
      if (alive.get().sound) setTimeout(() => say(event === "off" ? t("Şimdi in: {name}", { name }) : `${NEXT_OFF[kindOf(part as RidePart)]()}: ${name}`), 900);
      setNote("");
    } else if (event === "missed") void again("missed", tracker.parts[view.part + 1]);
    else if (event === "astray") void again("astray", part);
    else if (event === "boarded") setNote("");
    else if (event === "arrived") {
      alarm(false);
      navigator.vibrate?.([120, 80, 120]);
      stopTrip();
      if (document.documentElement.dataset.light === "night") map?.celebrate(5);
    }
  };

  useEffect(() => {
    if (!tracker) return;
    const step = () => {
      const last = fix.current;
      const events = tracker.tick(nowFor(live.current.trip.journey.times[0]), last?.fresh ? last.at : null);
      if (last) last.fresh = false;
      for (const event of events) react(event, tracker);
      const at = tracker.where();
      if (at) map?.follow(at, last?.heading ?? tracker.heading(), tracker.ahead());
      redraw((n) => n + 1);
    };
    step();
    const timer = setInterval(step, 1000);
    return () => clearInterval(timer);
  }, [tracker, map]);
  useEffect(() => () => map?.follow(null), [map]);

  const view = tracker?.view();
  const part = view && tracker!.parts[view.part];
  const ride = view && (part?.kind === "ride" ? part : (tracker!.parts[view.part + 1] as RidePart | undefined));
  const end = door(trip.option, trip.journey)[1];
  const now = nowFor(trip.journey.times[0]);
  const text = useMemo(() => (view && part ? words(view, part, ride, trip.target, now) : null), [view?.now, view?.left, view?.part, trip, Math.floor(now / 30)]);

  return (
    <section className="guide" data-now={view?.now} data-soon={(view?.now === "ride" && view.left <= 1) || undefined} aria-label={t("Yoldayım")}>
      {!told && (
        <p className="guide-once">
          {t("Ekranı açık tutarım; kilitlersen takip durur. Konumun telefondan çıkmaz. Haritadaki araçlar tarifeye göre, canlı değil.")}
          <button
            type="button"
            onClick={() => {
              localStorage.setItem("yolda-bilgi", "1");
              setTold(true);
            }}
          >
            {t("Anladım")}
          </button>
        </p>
      )}
      {trouble === "denied" ? (
        <div className="guide-main">
          <p className="guide-small">{t("Konum izni kapalı")}</p>
          <h1>{t("Takip için konumuna bakmam gerek")}</h1>
          <p className="guide-sub">{t("Tarayıcının ayarlarından bu site için konum iznini aç, sonra yeniden başlat.")}</p>
        </div>
      ) : !text || !view ? (
        <p className="guide-small pad">{t("Hazırlanıyor…")}</p>
      ) : (
        <>
          <div className="guide-main" role="status" aria-live="assertive">
            <p className="guide-small">
              {ride && view.now !== "arrived" && <Badge id={ride.line} />}
              {text.small}
            </p>
            <h1 key={text.big.replace(/[\d.,]+/g, "#")}>{text.big}</h1>
            <p className="guide-sub">
              {text.sub}
              {view.guessed && view.now === "ride" && <em data-guess>{t("Konumunu alamıyorum, tarifeye göre tahmin")}</em>}
              {trouble === "weak" && !view.guessed && <em>{t("Konum zayıf")}</em>}
            </p>
          </div>
          {note && (
            <p className="guide-note" role="alert">
              <Icon name="alert" />
              {note}
            </p>
          )}
          <Strip parts={tracker!.parts} at={view.part} progress={view.progress} done={view.now === "arrived"} />
        </>
      )}
      <footer>
        {view?.now !== "arrived" && (
          <p>
            {t("Tarifeye göre {time} oradasın", { time: atTime(end) })}
            {view && upcoming(tracker!.parts, view.part)}
          </p>
        )}
        <button type="button" className={view?.now === "arrived" ? "primary" : undefined} onClick={onClose}>
          {view?.now === "arrived" ? t("Kapat") : t("Bitir")}
        </button>
      </footer>
    </section>
  );
}

function say(text: string) {
  if (!("speechSynthesis" in window)) return;
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = getLang() === "tr" ? "tr-TR" : "en-GB";
  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
}

const kindOf = (ride: RidePart) => {
  const group = groupOfLine(ride.line);
  return group === "rail" || group === "ferry" ? group : "road";
};
const LEFT = {
  road: (n: number) => t("{n} durak sonra in", { n }),
  rail: (n: number) => t("{n} istasyon sonra in", { n }),
  ferry: (n: number) => t("{n} iskele sonra in", { n }),
};
const NEXT_OFF = {
  road: () => t("Sıradaki durakta in"),
  rail: () => t("Sıradaki istasyonda in"),
  ferry: () => t("Sıradaki iskelede in"),
};

/** Ekrandaki üç satır. */
function words(view: ReturnType<Tracker["view"]>, part: Part, ride: RidePart | undefined, target: string, now: number): { small: string; big: string; sub: string } {
  if (view.now === "arrived") return { small: t("Yolculuk bitti"), big: t("Vardın!"), sub: target };
  if (part.kind === "ride") {
    const name = pierName(part.alight.name);
    if (view.left > 1) return { small: t("{place} yönüne", { place: bound(part.headsign) }), big: LEFT[kindOf(part)](view.left), sub: name };
    return { small: name, big: view.left === 1 ? NEXT_OFF[kindOf(part)]() : t("Şimdi in"), sub: t("Tarifeye göre {time}", { time: hhmm(part.off) }) };
  }
  if (!part.stop) return { small: t("Az kaldı"), big: t("{distance} yürü", { distance: distance(view.left) }), sub: target };
  const sub = t("{line} tarifeye göre {time}", { line: labelOf(lineOf(ride!.line)), time: hhmm(ride!.on) });
  if (view.now === "wait") {
    const left = Math.round((ride!.on - now) / 60);
    return { small: part.stop.name, big: t("Burada bekle"), sub: left > 0 ? `${sub}, ${t("{n} dk sonra", { n: left })}` : sub };
  }
  return { small: part.stop.name, big: t("{distance} yürü", { distance: distance(view.left) }), sub };
}

/** Bir sonraki işin kısacık özeti. */
function upcoming(parts: Part[], at: number): string {
  const next = parts.slice(at + 1).find((p): p is RidePart => p.kind === "ride");
  if (!next || parts[at].kind !== "ride") return "";
  return ` · ${t("Sonra {line}, {time}", { line: labelOf(lineOf(next.line)), time: hhmm(next.on) })}`;
}

function Strip({ parts, at, progress, done }: { parts: Part[]; at: number; progress: number; done: boolean }) {
  return (
    <ol className="guide-strip" aria-hidden="true" style={{ "--k": progress } as CSSProperties}>
      {parts.map((p, i) => (
        <li key={i} data-kind={p.kind} data-state={done || i < at ? "done" : i === at ? "now" : undefined} style={{ flexGrow: p.kind === "ride" ? p.off - p.on : Math.max(40, p.distance / 1.25) }}>
          <i />
        </li>
      ))}
    </ol>
  );
}
