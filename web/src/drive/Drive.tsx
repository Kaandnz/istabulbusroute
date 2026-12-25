/** Sürüş modu: araba ya da görev seçimi, tuvalin üstündeki göstergeler ve olanların duyurulması. */
import { type PointerEvent as Press, useEffect, useMemo, useRef, useState } from "react";
import { type Index, loadLine } from "../api";
import { announce, hush } from "../alive/sound";
import { alive, useAlive } from "../alive/state";
import { clock } from "../clock";
import { mainPattern } from "../components/LinePanel";
import { Icon } from "../components/ui";
import { distance, searchNames } from "../format";
import { getLang, t, useLang } from "../i18n";
import { lineOf } from "../lines";
import { settings, useSettings } from "../settings";
import type { LatLon, LineInfo } from "../types";
import { Ask, type Sketch } from "./Ask";
import { type Act, Controls } from "./controls";
import { DUTIES } from "./fleet";
import { Chooser } from "./Chooser";
import { type CarId, carOf, CARS } from "./garage";
import { planShift, type ShiftPlan } from "./jobs";
import { Duty, Guide, Pads, Result, turnText } from "./Panels";
import { log } from "./record";
import type { Card, ShiftEvent } from "./shift";
import "./drive.css";
import { DriveWorld, type Goal, type Report } from "./world";

const KEY = "araba";
function remembered(): { car: CarId; paint: number } {
  const [car, paint] = (localStorage.getItem(KEY) ?? "").split("/");
  return CARS.some((c) => c.id === car) ? { car: car as CarId, paint: Number(paint) || 0 } : { car: "taksi", paint: 0 };
}
/** Günün gezilen saatleri; ilki şu an. */
const HOURS: { name: string; at: number | null }[] = [
  { name: "Şu an", at: null },
  { name: "Sabah", at: 9.6 * 3600 },
  { name: "Gün batımı", at: 17.05 * 3600 },
  { name: "Gece", at: 22 * 3600 },
];
type Stage = "loading" | "choosing" | "fetching" | "driving" | "result" | "failed";

export function Drive({ at, goal: asked, duty, index, onClose }: { at: LatLon; goal: Goal | null; duty: { line: string; pattern: number | null } | null; index: Index | null; onClose: () => void }) {
  useLang();
  const { sound } = useAlive();
  const names = useMemo(() => index && searchNames(index), [index]);
  const view = useRef<HTMLDivElement>(null);
  const chart = useRef<HTMLCanvasElement>(null);
  const speed = useRef<HTMLElement>(null);
  const revs = useRef<HTMLElement>(null);
  const gear = useRef<HTMLElement>(null);
  const world = useRef<DriveWorld | null>(null);
  const controls = useRef<Controls | null>(null);
  const [stage, setStage] = useState<Stage>("loading");
  const [tab, setTab] = useState<"free" | "duty">(duty ? "duty" : "free");
  const [{ car, paint }, setCar] = useState(remembered);
  const [hour, setHour] = useState(0);
  const [told, setTold] = useState<Report | null>(null);
  const [goal, setGoal] = useState<Goal | null>(asked);
  const [plan, setPlan] = useState<ShiftPlan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [rate, setRate] = useState(1);
  /** "Nereye gidiyorsun?" açık mı ve bulunan yol. */
  const [asking, setAsking] = useState(false);
  const [from, setFrom] = useState(at);
  const [sketch, setSketch] = useState<Sketch | null | undefined>(undefined);
  const [note, setNote] = useState("");
  /** "Neler görünsün?" açık mı. */
  const [tidy, setTidy] = useState(false);
  const [touch] = useState(() => matchMedia("(pointer: coarse)").matches);
  const said = useRef("");
  /** Yalnız şehir: kullanıcı isterse sürerken bütün göstergeler ve düğmeler gizlenir. */
  const { bareDrive, driveCat } = useSettings();
  const bare = bareDrive && stage === "driving" && !asking;
  const wayBack = t(touch ? "Ekrana dokun, düğmeler gelsin" : "Tıkla ya da U'ya bas, düğmeler gelsin");

  const speak = (text: string, gong = false) => alive.get().sound && announce(text, getLang(), gong);
  const act = useRef<(what: Act) => void>(() => {});
  act.current = (what) => {
    if (what === "leave") asking ? setAsking(false) : bare ? settings.set({ bareDrive: false }) : onClose();
    else if (what === "start") stage === "choosing" && tab === "free" ? board() : asking && goal && setAsking(false);
    else if (stage !== "driving" || asking) return;
    else if (what === "bare") settings.set({ bareDrive: !bareDrive });
    else if (what === "cat") settings.set({ driveCat: !driveCat });
    else if (what === "horn") world.current?.horn();
    else if (what === "rescue") {
      if (!plan || DUTIES[plan.mode].ground === "road") world.current?.rescue();
    } else {
      const next = world.current!.nextView();
      setNote(t(next === "chase" ? "Arkadan" : next === "far" ? "Uzaktan" : next === "hood" && ground === "road" ? "Kaput üstünden" : "Sürücü gözünden"));
    }
  };
  const happened = useRef<(what: ShiftEvent, card: Card | null) => void>(() => {});
  happened.current = (what, done) => {
    if (what === "closed" && plan) {
      const stop = world.current?.upcoming;
      if (stop) speak(stop, true);
    } else if (what === "missed") setNote(t("Durağı kaçırdın"));
    else if (what === "finished" && done) {
      log(done);
      setCard(done);
      setStage("result");
    }
  };

  useEffect(() => {
    let paper: CanvasRenderingContext2D | null = null;
    let beat = 0;
    const report = (r: Report) => {
      if (speed.current) speed.current.textContent = String(Math.round(r.speed));
      if (revs.current) revs.current.style.scale = `${r.revs.toFixed(2)} 1`;
      if (gear.current) gear.current.textContent = r.gear;
      beat++;
      if (beat % 2 === 0) setTold(r);
      // Haritacık saniyede beş kez yeter.
      if (chart.current && beat % 2 === 0) {
        paper ??= chart.current.getContext("2d");
        if (paper) made.chart(paper, chart.current.width);
      }
      // Dönüş iki kez söylenir: yaklaşırken ve tam yerinde.
      if (r.next && !r.job) {
        const near = r.next.distance < 45 ? "now" : r.next.distance < Math.max(130, r.speed * 2.6) && r.next.distance > 80 ? "soon" : "";
        const key = near && `${near}/${r.next.way}/${Math.round((r.target?.distance ?? 0) - r.next.distance)}`;
        const [kind, way, spot] = said.current.split("/");
        if (near && !(kind === near && way === r.next.way && Math.abs(Number(spot) - Math.round((r.target?.distance ?? 0) - r.next.distance)) < 60)) {
          said.current = key;
          speak(near === "now" ? turnText(r.next.way) : `${distance(Math.round(r.next.distance / 50) * 50)}, ${turnText(r.next.way)}`);
        }
      }
    };
    const saved = remembered();
    const made = new DriveWorld(view.current!, at, saved.car, {
      ready: () => {
        setStage((s) => (s === "loading" ? "choosing" : s));
        if (asked) made.target = asked;
      },
      failed: () => setStage("failed"),
      report,
      arrived: (place) => {
        setGoal(null);
        setNote(t("Vardın: {place}", { place: place.name }));
        speak(t("Vardın: {place}", { place: place.name }));
      },
      routed: setSketch,
      shift: (what, done) => happened.current(what, done),
    });
    made.tint(carOf(saved.car).paints[saved.paint] ?? carOf(saved.car).paints[0]);
    world.current = made;
    controls.current = new Controls((what) => act.current(what));
    made.before = () => {
      controls.current!.read(made.pedals);
      made.behind = controls.current!.behind;
      // Nereye gidileceği söylenene dek araba yerinde çalışır.
      if (still.current) Object.assign(made.pedals, { gas: 0, brake: 0, steer: 0, hand: true });
    };
    return () => {
      controls.current?.dispose();
      made.dispose();
      hush();
      world.current = null;
    };
  }, []);
  const still = useRef(false);
  still.current = asking;
  useEffect(() => {
    if (world.current) world.current.paused = card !== null;
  }, [card]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(""), 2600);
    return () => clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    if (world.current) world.current.withCat = driveCat;
  }, [driveCat]);
  // Gizleyen, geri getirmenin yolunu bir kez görür.
  useEffect(() => {
    if (!bare) return;
    (document.activeElement as HTMLElement | null)?.blur();
    setNote(wayBack);
    return () => setNote((n) => (n === wayBack ? "" : n));
  }, [bare]);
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
  // Hat sayfasından gelindiyse görev kendiliğinden kurulur; ses için yine bir dokunuş beklenir.
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    if (duty && index && stage === "choosing" && !offered) {
      setOffered(true);
      void take(lineOf(duty.line), duty.pattern, undefined, false);
    }
  }, [index, stage]);

  const start = () => {
    world.current?.go();
    setStage("driving");
    (document.activeElement as HTMLElement | null)?.blur();
  };
  /** Arabaya biner: motor çalışır, gidilecek yer belli değilse sorulur. */
  const board = () => {
    start();
    if (!goal && index) {
      setFrom(world.current?.where() ?? at);
      setAsking(true);
    }
  };
  const choose = (id: CarId, color: number) => {
    setCar({ car: id, paint: color });
    localStorage.setItem(KEY, `${id}/${color}`);
    if (id !== car || !world.current) world.current?.choose(id);
    world.current?.tint(carOf(id).paints[color]);
  };

  /** Hattın bir bölümünü vardiya olarak kurar. */
  const take = async (line: LineInfo, pattern: number | null, first?: number, go = true) => {
    if (busy) return;
    setBusy(line.id);
    try {
      const detail = await loadLine(line.id);
      const chosen = detail.patterns.find((p) => p.id === pattern) ?? mainPattern(detail, null, clock.service);
      const made = planShift(line, chosen, first === undefined && pattern === null ? at : null, first);
      setCard(null);
      setStage("fetching");
      setPlan(made);
      setGoal(null);
      setRate(1);
      // Sesin açılması dokunuşa bağlıdır; araç hazır olunca marş basılır.
      await world.current?.begin(made);
      await world.current?.arrival();
      if (go) start();
      else setStage("choosing");
    } catch {
      setNote(t("Hat yüklenemedi, tekrar dene."));
      setStage("choosing");
    } finally {
      setBusy(null);
    }
  };
  const quit = (next: "free" | "duty") => {
    world.current?.endShift();
    setPlan(null);
    setCard(null);
    setTab(next);
    if (next === "free") {
      choose(car, paint);
      world.current?.rescue();
    }
    setStage("choosing");
  };
  const turnClock = () => {
    const next = (hour + 1) % HOURS.length;
    setHour(next);
    if (world.current) world.current.hour = HOURS[next].at;
    setNote(t(HOURS[next].name));
  };
  const turnRate = () => {
    const next = rate === 1 ? 2 : rate === 2 ? 4 : 1;
    setRate(next);
    if (world.current) world.current.rate = next;
  };
  const aim = (next: Goal | null) => {
    setSketch(undefined);
    setGoal(next);
    if (world.current) world.current.target = next;
  };
  const ask = () => {
    aim(null);
    setFrom(world.current?.where() ?? at);
    setAsking(true);
  };

  // Tuvali sürüklemek etrafa baktırır: ekranın kısa kenarının yarısı kadar kaydırma tam arkaya döndürür.
  const drag = useRef<{ id: number; x: number; y: number; at: number; pace: number; tap: { x: number; y: number; at: number } | null } | null>(null);
  const move = (e: Press) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const turn = ((e.clientX - d.x) / Math.min(innerWidth, innerHeight)) * Math.PI * 2;
    world.current?.look(turn, ((e.clientY - d.y) / innerHeight) * 1.5);
    const pace = d.pace + (turn / Math.max(0.004, (e.timeStamp - d.at) / 1000) - d.pace) * 0.35;
    Object.assign(d, { x: e.clientX, y: e.clientY, at: e.timeStamp, pace });
    if (d.tap && Math.hypot(e.clientX - d.tap.x, e.clientY - d.tap.y) > 10) d.tap = null;
  };
  const drop = (e: Press) => {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    drag.current = null;
    // Sürüklemek etrafa baktırır; kısa bir dokunuş gizlenenleri geri getirir.
    if (bare && e.type === "pointerup" && d.tap && e.timeStamp - d.tap.at < 400) return settings.set({ bareDrive: false });
    if (e.timeStamp - d.at < 70) world.current?.fling(d.pace);
  };

  const driving = stage === "driving";
  const ground = plan ? DUTIES[plan.mode].ground : "road";
  const near = driving && !asking && told?.near && !plan && t(told.near.name) !== goal?.name ? told.near : null;
  return (
    <section className="drive" data-stage={stage} data-touch={touch || undefined} data-ground={ground} data-duty={plan ? true : undefined} data-asking={asking || undefined} data-bare={bare || undefined} aria-label={t("Araba sür")}>
      <div
        ref={view}
        className="drive-view"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setTidy(false);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, pace: 0, tap: { x: e.clientX, y: e.clientY, at: e.timeStamp } };
        }}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={drop}
      />
      <button type="button" className="drive-exit" onClick={onClose} aria-label={t("Haritaya dön")}>
        <Icon name="back" />
        <span>{t("Haritaya dön")}</span>
      </button>

      {(stage === "loading" || stage === "fetching") && (
        <p className="drive-wait" role="status">
          <span className="drive-wheel" aria-hidden="true" />
          {stage === "loading" ? t("Sokaklar kuruluyor…") : t("Sefer hazırlanıyor…")}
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

      {stage === "choosing" && plan && (
        <div className="drive-start">
          <p className="drive-offer">
            <b>{t(DUTIES[plan.mode].title)}</b>
            <span>
              {plan.stops[0].name} – {plan.stops[plan.stops.length - 1].name}
            </span>
          </p>
          <button type="button" className="drive-go" onClick={start} autoFocus>
            {t("Göreve başla")}
          </button>
          <button type="button" className="drive-other" onClick={() => quit("duty")}>
            {t("Başka görev")}
          </button>
        </div>
      )}
      {stage === "choosing" && !plan && (
        <Chooser
          index={index}
          at={at}
          touch={touch}
          tab={tab}
          onTab={setTab}
          car={car}
          paint={paint}
          onCar={choose}
          goal={asked ? (goal?.name ?? null) : null}
          onGo={board}
          onDuty={(line) => void take(line, null)}
          busy={busy}
        />
      )}

      {driving && told && (
        <>
          <header className="drive-top">
            {!plan && (told.street || told.quarter) && (
              <p className="drive-sign" key={told.street || told.quarter}>
                {told.street && told.quarter && <small>{told.quarter}</small>}
                <b>{told.street || told.quarter}</b>
              </p>
            )}
            {plan && told.job ? (
              <Duty plan={plan} job={told.job} ground={ground} />
            ) : goal && told.target ? (
              <Guide goal={goal} target={told.target} next={told.next} onOpen={ask} onSkip={() => world.current?.skip()} />
            ) : (
              !plan && (
                <button type="button" className="drive-goal" onClick={ask}>
                  <Icon name="pin" />
                  <span>{t("Nereye gidelim?")}</span>
                </button>
              )
            )}
          </header>

          <div className="drive-chart">
            <canvas ref={chart} width={320} height={320} aria-hidden="true" />
            <i aria-hidden="true" />
            <small>© OpenStreetMap</small>
          </div>

          <div className="drive-speed led" role="group" aria-label={t("Hız")}>
            <b ref={speed}>0</b>
            <small>{t("km/sa")}</small>
            {ground === "road" && <em ref={gear} aria-label={t("Vites")} />}
            <i aria-hidden="true">
              <u ref={revs} />
            </i>
          </div>

          <div className="drive-tools" role="group" aria-label={t("Sürüş")}>
            <button type="button" onClick={() => act.current("view")} aria-label={t("Kamera açısı")} title={`${t("Kamera açısı")} (C)`}>
              <Icon name="camera" />
            </button>
            <button type="button" onClick={turnClock} aria-label={t("Günün saati")} title={t("Günün saati")}>
              <Icon name="clock" />
            </button>
            {ground === "road" ? (
              <button type="button" onClick={() => act.current("rescue")} aria-label={t("Yola dön")} title={`${t("Yola dön")} (R)`}>
                <Icon name="road" />
              </button>
            ) : (
              <button type="button" onClick={turnRate} aria-label={t("Zamanı hızlandır")} title={t("Zamanı hızlandır")}>
                <b>{rate}×</b>
              </button>
            )}
            <button type="button" onClick={() => alive.set({ sound: !sound })} aria-label={t(sound ? "Sesi kapat" : "Sesi aç")} title={t(sound ? "Sesi kapat" : "Sesi aç")}>
              <Icon name={sound ? "sound" : "mute"} />
            </button>
            <button type="button" onClick={() => setTidy(!tidy)} aria-expanded={tidy} aria-label={t("Neler görünsün?")} title={t("Neler görünsün?")}>
              <Icon name="bare" />
            </button>
            {tidy && (
              <div className="drive-tidy" role="group" aria-label={t("Neler görünsün?")}>
                <button
                  type="button"
                  onClick={() => {
                    setTidy(false);
                    act.current("bare");
                  }}
                >
                  {t("Ekranı temizle")}
                  <small>{t("Yalnız şehir kalır")}</small>
                </button>
                <button type="button" role="switch" aria-checked={driveCat} onClick={() => act.current("cat")}>
                  {t("Arabadaki kedi")}
                  <i aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {near && (
            <p className="drive-near" key={near.id} aria-live="polite">
              {t(near.name)}
              {near.year > 0 && <small>{near.year}</small>}
            </p>
          )}
          {touch && !asking && controls.current && <Pads controls={controls.current} ground={ground} onHorn={() => act.current("horn")} />}
        </>
      )}
      {note && (!bare || note === wayBack) && (
        <p className="drive-note" role="status" key={note}>
          {note}
        </p>
      )}
      {stage === "result" && card && plan && (
        <Result
          card={card}
          plan={plan}
          onNext={plan.first + plan.stops.length < plan.total ? () => void take(lineOf(plan.line), plan.pattern, plan.first + plan.stops.length - 1) : null}
          onOther={() => quit("duty")}
          onFree={() => quit("free")}
        />
      )}
      {driving && asking && index && names && <Ask index={index} names={names} from={from} goal={goal} sketch={sketch} onPick={aim} onGo={() => setAsking(false)} />}
    </section>
  );
}
