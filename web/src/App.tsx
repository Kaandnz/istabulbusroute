import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useBack } from "./back";
import {
  type Index,
  loadDrawing,
  loadAround,
  loadIndex,
  loadLine,
  loadMeta,
  loadNetwork,
  loadPlan,
  loadReach,
  loadStop,
  NotFound,
  warm,
} from "./api";
import { LANDMARKS, placeIdOf, STREET_CATS } from "./alive/places";
import { alive, useAlive } from "./alive/state";
import { clock, DAY_SECONDS } from "./clock";
import { trailOf } from "./alive/sights";
import { ExplorePanel, TrailPanel } from "./components/Explore";
import { GamePanel, type Quiz } from "./components/GamePanel";
import { HomePanel } from "./components/HomePanel";
import { LinePanel, LineSkeleton, mainPattern } from "./components/LinePanel";
import { Mascot } from "./components/Mascot";
import { PlacePanel } from "./components/PlacePanel";
import { describe, type End } from "./components/PlaceField";
import { ClockPill, Layers, Overview, Tabs } from "./components/Phone";
import { PlanPanel } from "./components/PlanPanel";
import { ReachPanel } from "./components/ReachPanel";
import { Drawer, Grip, type SheetView, useSheet } from "./components/Sheet";
import { Board, VideoDialog } from "./components/extras";
import { TourBar } from "./components/StageBar";
import { Arrived, Boarding, BOARDING_MS, Passing, spanMinutes, type Trip, VoyageBar } from "./components/Voyage";
import { StopPanel } from "./components/StopPanel";
import { TimeDock } from "./components/TimeDock";
import { Icon, Notice } from "./components/ui";
import { searchNames, useClock } from "./format";
import { t, useLang } from "./i18n";
import { later } from "./later";
import { useLayout } from "./layout";
import { MapController } from "./map/MapController";
import type { VoyageStep } from "./map/voyage";
import type { Network } from "./map/network";
import { lift, opening, useOpening } from "./opening";
import { Where } from "./components/Where";
import { go, goBack, href, useRoute } from "./route";
import { colorOf, groupOfLine, labelOf, lineOf } from "./lines";
import { startLive, useLive } from "./live";
import { headTo, me, useMe } from "./me";
import { meetField, reachField } from "./map/reach";
import { modes, useModes } from "./modes";
import { type Prefer, settings, useSettings } from "./settings";
import { isVenue, loadVenue } from "./venues";
import { legsOf } from "./track";
import type { Errand } from "./engine/errand";
import type { Going } from "./guide/Guide";
import { journeyKey, startedTrip, stopTrip } from "./guide/trip";
import type { Around, Journey, LatLon, LineDetail, Meta, Pattern, Place, Plan, PlanOption, Scene, StopDetail } from "./types";

/** Yeni ekranların kodu ilk açılışta inmez, kullanılınca iner. */
const guide = later(() => import("./guide/Guide").then((m) => m.Guide));
const drive = later(() => import("./drive/Drive").then((m) => m.Drive));
/** Bakılan yer belli değilse sürüş Karaköy'den başlar. */
const DRIVE_FROM: LatLon = { lat: 41.0225, lon: 28.9755 };

type Loaded<T> = { key: string; value: T | null; error: "missing" | "failed" | null };

/** Telefonda haritanın görünen yeri: üstte saat, altta panel. A ve B işaretleri noktanın üstünde durur. */
const phonePadding = (visible: number) => {
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-t")) || 0;
  return { left: 36, right: 76, top: safe + 92, bottom: visible + 12 };
};

/** `key` değişince yükler; eski isteği iptal eder. `key` null ise boşta bekler. */
function useLoaded<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<Loaded<T>>({ key: "", value: null, error: null });
  useEffect(() => {
    if (key == null) return;
    const abort = new AbortController();
    load(abort.signal).then(
      (value) => setState({ key, value, error: null }),
      (err) => {
        if (!abort.signal.aborted)
          setState({ key, value: null, error: err instanceof NotFound ? "missing" : "failed" });
      },
    );
    return () => abort.abort();
  }, [key]);
  return state.key === key ? state : { key: "", value: null, error: null };
}

const NOBODY: LatLon[] = [];
const NOWHERE: { name: string; lat: number; lon: number }[] = [];

export function App() {
  const route = useRoute();
  const { service, rate } = useClock();
  const { prefer: usual, stepfree } = useSettings();
  /** Yalnız bu arama için seçilen tercih: karttan "manzaralı yol"a geçmek kayıtlı tercihi değiştirmez. */
  const [mood, setMood] = useState<Prefer | null>(null);
  const prefer = mood ?? usual;
  useLang();
  const host = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapController | null>(null);
  const [index, setIndex] = useState<Index | null>(null);
  const [net, setNet] = useState<Network | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const { notices } = useLive();
  const groups = useModes();
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [picking, setPicking] = useState<End | null>(null);
  const layout = useLayout();
  const phone = layout !== "wide";
  const { at: here, state: meState } = useMe();
  const [editing, setEditing] = useState(false);
  const [steps, setSteps] = useState(false);
  const [timing, setTiming] = useState(false);
  const [layering, setLayering] = useState(false);
  /** Kısa süre görünen bilgi satırı. */
  const [note, setNote] = useState("");
  const [filming, setFilming] = useState(false);
  const { on: lively, cats } = useAlive();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  /** Oynayan yolculuk: önce kart okutulur, sonra yola çıkılır, en sonda varış özeti görünür. */
  const [trip, setTrip] = useState<{ trip: Trip; stage: "boarding" | "going" | "arrived"; seen: string[]; again: () => void } | null>(null);
  const [step, setStep] = useState<VoyageStep | null>(null);
  /** Yola çıkıldı: konum izleniyor. */
  const [going, setGoing] = useState<Going | null>(null);
  // Varış kartı açıkken de seçili yolculuk değişmesin: arkadaki kare ve video ona bağlı.
  const watching = trip?.trip.kind === "plan";
  const [touring, setTouring] = useState<string | null>(null);
  const [found, setFound] = useState<string | null>(null);

  const names = useMemo(() => index && searchNames(index), [index]);

  const line = useLoaded<LineDetail>(route.view === "line" ? route.id : null, (s) =>
    loadLine((route as { id: string }).id, s),
  );
  const stop = useLoaded<StopDetail>(route.view === "stop" || route.view === "board" ? `${route.id}/${service}` : null, (s) =>
    loadStop((route as { id: number }).id, service, s),
  );
  const venueId = route.view === "place" && isVenue(route.id) ? route.id : null;
  const venue = useLoaded<Place>(venueId, (s) => loadVenue(venueId!, s));
  const place = venueId ? venue.value : route.view === "place" ? (index?.placeById.get(route.id) ?? null) : null;
  const around = useLoaded<Around>(place ? `${place.id}/${service}` : null, (s) =>
    loadAround(place!, service, s),
  );
  const from = route.view === "plan" ? route.from : null;
  const to = route.view === "plan" ? route.to : null;
  const asked = useLoaded<Plan>(
    from && to ? `${href(route)}/${service}/${[...groups].sort().join()}/${prefer}/${stepfree}` : null,
    (s) => loadPlan(from!, to!, service, groups, prefer, stepfree, s),
  );
  /** Yolda uğranacak yer; kart, harita, izleme ve takip hep bu hâliyle görür. */
  const [errand, setErrand] = useState<{ option: number; found: Errand } | null>(null);
  useEffect(() => setErrand(null), [asked.value]);
  const plan = useMemo(() => {
    if (!asked.value || !errand) return asked;
    const options = asked.value.options.map((o, i) => (i === errand.option ? { ...o, walks: o.walks.map((w, k) => (k === errand.found.walk ? errand.found.way : w)), errand: errand.found } : o));
    return { ...asked, value: { ...asked.value, options } };
  }, [asked.value, asked.error, errand]);

  // Erişim haritası çeyrek saatte bir tazelenir; zaman hızla akarken her adımda sorulmaz.
  const origin = route.view === "reach" ? route.at : null;
  /** Ortada buluşulacak öteki kişiler. */
  const friends = (route.view === "reach" && route.friends) || NOBODY;
  const [friendPick, setFriendPick] = useState<number | null>(null);
  const [meet, setMeet] = useState<{ name: string; lat: number; lon: number }[]>(NOWHERE);
  const quarter = Math.floor(clock.now() / 900);
  const settled = useRef(quarter);
  if (rate <= 60) settled.current = quarter;
  const reach = useLoaded(
    origin && index
      ? `${[origin, ...friends].map((p) => `${p.lat},${p.lon}`).join("_")}/${service}/${settled.current}/${[...groups].sort().join()}/${stepfree}`
      : null,
    async (s) => {
      const fields = await Promise.all(
        [origin!, ...friends].map(async (at) => {
          const stops = await loadReach(at, settled.current * 900, service, groups, stepfree, s);
          return reachField(at, stops.flatMap(([id, t]) => {
            const stop = index!.stopById.get(id);
            return stop ? [[stop, t] as [typeof stop, number]] : [];
          }));
        }),
      );
      return { fields, all: meetField(fields) };
    },
  );
  // Yeni saat hesaplanırken eski alan ekranda kalsın, harita yanıp sönmesin.
  const lastField = useRef<{ key: string; value: typeof reach.value }>({ key: "", value: null });
  const originKey = origin ? [origin, ...friends].map((p) => `${p.lat},${p.lon}`).join("_") : "";
  if (reach.value) lastField.current = { key: originKey, value: reach.value };
  const field = reach.value ?? (lastField.current.key === originKey ? lastField.current.value : null);

  const shownHeight = useRef(0);
  const sheetView: SheetView =
    route.view === "plan"
      ? !from && !to && !picking
        ? "idle"
        : from && to && !editing && !picking
          ? "plan"
          : "ends"
      : route.view === "explore" && route.trail
        ? "trail"
        : route.view === "board"
          ? "stop"
          : route.view === "drive"
            ? "home"
            : route.view;
  const sheet = useSheet(
    sheetView,
    route.view === "plan" ? href(route) : route.view === "explore" ? (route.trail ?? "") : "id" in route ? String(route.id) : "",
    index !== null,
    (visible, snap) => {
      shownHeight.current = visible;
      // Tam açıkken harita görünmüyor; kadrajı bozmaya gerek yok.
      if (snap !== "full") map?.setPadding(phonePadding(visible), true);
    },
  );
  const { panel } = sheet;
  // Yolculuk bulununca takip ekranı da iner: yola çıkıldığında internet olmayabilir.
  useEffect(() => {
    if (plan.value?.journeys.length) guide.warm();
  }, [plan.value]);
  useEffect(() => {
    setEditing(false);
    setMood(null);
  }, [from, to]);
  useEffect(() => setMood(null), [usual]);

  // Haritadan gelen olaylar her zaman güncel ekrana göre yorumlanır.
  const onGrab = useRef(() => {});
  onGrab.current = sheet.on ? sheet.collapse : () => {};
  const onPoint = useRef<(at: { lat: number; lon: number }) => void>(() => {});
  onPoint.current = (at) => {
    if (route.view === "reach") {
      if (friendPick !== null) {
        const next = [...friends];
        next[friendPick] = at;
        go({ view: "reach", at: route.at, friends: next }, true);
      } else go({ view: "reach", at, friends }, true);
      setFriendPick(null);
      setPicking(null);
      return;
    }
    if (route.view !== "plan") return;
    // Telefonda haritaya yanlışlıkla dokunmak kolay; nokta yalnızca "Haritadan seç" deyince alınır.
    const end = picking ?? (phone ? null : !from ? "from" : !to ? "to" : null);
    if (!end) return;
    if (phone && end === "to" && !from) {
      setPicking(null);
      headTo(at);
      return;
    }
    const next = { from, to, [end]: at };
    go({ view: "plan", ...next }, true);
    setPicking(end === "from" && !next.to ? "to" : null);
  };

  useEffect(() => {
    const controller = new MapController(host.current!, {
      onStop: (id) => go({ view: "stop", id }),
      onLine: (id, pattern) => go({ view: "line", id, pattern }),
      onPoint: (at) => onPoint.current(at),
      onGrab: () => onGrab.current(),
      onLandmark: (id) => go({ view: "place", id: placeIdOf(LANDMARKS.find((l) => l.id === id)!) }),
      onCat: (id) => {
        const { cats } = alive.get();
        setFound(id);
        if (cats.includes(id)) return;
        alive.set({ cats: [...cats, id] });
        if (cats.length + 1 === STREET_CATS.length) controller.celebrate(14);
      },
    });
    controller.onDaylight((k) => {
      document.documentElement.dataset.light = k >= 0.5 ? "day" : "night";
      document.querySelector("meta[name=theme-color]")?.setAttribute("content", k >= 0.5 ? "#cfdfe4" : "#0d151a");
    });
    if (import.meta.env.DEV) Object.assign(window, { __harita: controller });
    setMap(controller);
    const { plan } = opening;
    if (plan.kind === "none") lift(500);
    else {
      // İkinci gelişte ekran hemen kullanıma açılır; ilk gelişte manzara ve tek soru kalır.
      const over = () => plan.kind === "short" || hurried;
      controller.open(plan, {
        began: () => {
          lift(600);
          opening.set("oynuyor");
        },
        nearly: () => !over() && opening.set("duruldu"),
        done: () => {
          opening.set(over() ? "bitti" : "duruldu");
          if (over()) controller.endOpening();
        },
      });
    }
    let hurried = false;
    /** Dokunan, yazan, kaydıran beklemez. Aramaya dokunduysa onu `Where` karşılar. */
    const touch = (e: Event) => {
      if (opening.get() === "bitti") return stop();
      if ((e.target as Element | null)?.closest?.(".where")) return;
      hurried = true;
      if (opening.get() === "duruldu") {
        opening.set("bitti");
        controller.endOpening();
      } else controller.hurry();
    };
    const kinds = ["pointerdown", "keydown", "wheel"] as const;
    const stop = () => kinds.forEach((kind) => removeEventListener(kind, touch, true));
    kinds.forEach((kind) => addEventListener(kind, touch, { capture: true, passive: true }));
    const fail = () => setFailed(true);
    // Açılışta sıra manzaranın: dosyalar inerken işlenmez, arayüz ancak kamera durulunca kurulur.
    const rolling = opening.after("bekliyor");
    // Soru belirirken kamera daha oturuyor; liste kurulurken takılmasın.
    const settled = opening.after("oynuyor").then(() => new Promise((r) => setTimeout(r, plan.kind === "full" && !hurried ? 1100 : 0)));
    const index = rolling.then(loadIndex);
    index.then(async (i) => {
      await settled;
      setIndex(i);
      controller.setStops(i.stops);
    }, fail);
    // Ağın renkleri hat dizininden gelir; ikisi birlikte inse de önce dizin işlenir.
    index.then(loadNetwork).then(async (n) => {
      controller.setNetwork(n, await loadDrawing());
      await settled;
      setNet(n);
      // Yol tarifi ilk soruda hazır olsun; ana ekrana eklenmişse aramayı da indir ki internetsiz çalışsın.
      setTimeout(() => {
        warm("routes");
        if (matchMedia("(display-mode: standalone)").matches) warm("venues");
      }, 1500);
    }, fail);
    loadMeta().then(setMeta, () => {});
    startLive();
    return () => {
      stop();
      controller.destroy();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const fit = () => {
      if (layout === "sheet") map.setPadding(phonePadding(shownHeight.current));
      else {
        const { right } = panel.current!.getBoundingClientRect();
        map.setPadding(layout === "wide" ? { left: right + 24, right: 72, top: 32, bottom: 168 } : { left: right + 16, right: 64, top: 24, bottom: 16 });
      }
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [map, layout]);

  useEffect(() => {
    setPicking(null);
  }, [route.view]);
  const wantsPoint =
    (route.view === "plan" && (picking !== null || (!phone && (!from || !to)))) ||
    (route.view === "reach" && (picking !== null || friendPick !== null || (!phone && !route.at)));
  useEffect(() => map?.setPicking(wantsPoint), [map, wantsPoint]);

  const pattern = useMemo(() => {
    if (route.view !== "line" || !line.value) return null;
    return (
      line.value.patterns.find((p) => p.id === route.pattern) ??
      mainPattern(line.value, line.value.patterns.some((p) => p.direction === "G") ? "G" : null, service)
    );
    // Gün değişince kullanıcının baktığı güzergâhı değiştirme.
  }, [route, line.value]);

  const stopId = route.view === "stop" || route.view === "board" ? route.id : null;
  const scene = useMemo<Scene | null>(() => {
    if (route.view === "line") return line.value && pattern ? { kind: "line", line: line.value, pattern } : null;
    if (route.view === "stop" || route.view === "board") {
      const info = index?.stopById.get(route.id);
      if (!info) return null;
      const lines = stop.value ? [...new Set(stop.value.departures.map((d) => d[1]))] : [];
      return { kind: "stop", stop: info, lines };
    }
    if (route.view === "place") {
      if (!place) return null;
      const stops = (around.value?.stops ?? []).flatMap((s) => index!.stopById.get(s.id) ?? []);
      return { kind: "place", place, stops };
    }
    if (route.view === "reach") return route.at ? { kind: "reach", at: route.at, friends, field: field?.all ?? null, meet: friends.length ? meet : NOWHERE } : { kind: "city" };
    if (route.view === "plan")
      return { kind: "plan", from, to, options: plan.value?.options ?? [], selected };
    if (route.view === "explore") {
      const trail = route.trail ? trailOf(route.trail) : null;
      return { kind: "explore", trail: trail ? { id: trail.id, stops: trail.stops, color: trail.color[0] } : null };
    }
    if (route.view === "game") return quiz ? { kind: "line", ...quiz } : { kind: "city" };
    return { kind: "city" };
  }, [quiz, route.view, route.view === "explore" ? route.trail : null, pattern, line.value, stopId, stop.value, place, around.value, originKey, field, meet, index, from, to, plan.value, selected]);
  useEffect(() => {
    if (map && scene) map.setScene(scene);
  }, [map, scene]);

  // Araçtayken ve turda paneller çekilir, harita bütün ekranı alır.
  const intro = useOpening();
  /** Bütün hatlara tepeden bakılıyor mu. */
  const [aerial, setAerial] = useState(false);
  const survey = (on: boolean) => {
    setAerial(on);
    if (on) modes.all();
    map?.overview(on);
  };
  const cinema = (trip !== null && trip.stage !== "arrived") || touring !== null || going !== null;
  useEffect(() => {
    document.documentElement.dataset.cinema = String(cinema);
  }, [cinema]);
  const leave = () => {
    if (touring) map?.stopTour();
    else if (map?.journey) map.leave();
    else {
      // Kart daha okutulurken vazgeçildi.
      start.current = null;
      setTrip(null);
    }
  };
  useBack(cinema && !going, leave);
  useEffect(() => {
    if (!trip) map?.settle();
  }, [trip]);
  useBack(trip?.stage === "arrived", () => setTrip(null));
  useEffect(() => map?.setMe(here), [map, here]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(""), 4200);
    return () => clearTimeout(timer);
  }, [note]);
  const locate = async () => {
    const at = await me.ask();
    if (at) map?.setMe(at, true);
    else setNote(t(me.get().state === "outside" ? "Konumun İstanbul dışında görünüyor." : "Konum alınamadı. Tarayıcının konum iznini kontrol et."));
  };
  useEffect(() => {
    if (!found) return;
    const timer = setTimeout(() => setFound(null), 3800);
    return () => clearTimeout(timer);
  }, [found, cats]);
  const hint = () => {
    const left = STREET_CATS.filter((c) => !cats.includes(c.id));
    const cat = left[Math.floor(Math.random() * left.length)];
    if (cat) map?.peek(cat);
  };

  /** Kart okutma sahnesi sürerken kamera yola çıkar; sahne kalkınca kedi zaten yoldadır. */
  const start = useRef<(() => void) | null>(null);
  const setOff = (next: Trip, begin: (report: (s: VoyageStep) => void, done: (finished: boolean, seen: string[]) => void) => boolean) => {
    const again = () => setOff(next, begin);
    setStep(null);
    setTrip({ trip: next, stage: "boarding", seen: [], again });
    const run = async () => {
      if (start.current !== run) return;
      if (!(await map!.raise())) setNote(t("3D şehir açılamadı. Bağlantını kontrol edip yeniden dene."));
      // Beklerken vazgeçilmiş veya dokunup geçilmiş olabilir.
      if (start.current !== run) return;
      start.current = null;
      const ok = begin(setStep, (finished, seen) => {
        setStep(null);
        setTrip(finished ? { trip: next, stage: "arrived", seen, again } : null);
      });
      if (!ok) setTrip(null);
    };
    start.current = run;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(run, calm ? 0 : BOARDING_MS * 0.62);
    setTimeout(() => boarded(next), calm ? 0 : BOARDING_MS);
  };
  const boarded = (which: Trip) => setTrip((now) => (now?.trip === which && now.stage === "boarding" ? { ...now, stage: "going" } : now));

  const watch = (option: PlanOption, journey: Journey, fare: string) => {
    if (!map || !index || !from || !to || trip) return;
    const night = document.documentElement.dataset.light === "night";
    const target = describe(to, index);
    const legs = legsOf(from, to, option, journey, night, target);
    if (legs[0].kind === "walk") map.expect(legs[0].from);
    setOff(
      { kind: "plan", line: option.legs[0].line, from: describe(from, index), to: target, legs, lines: option.legs.map((l) => l.line), minutes: spanMinutes(legs), fare },
      (report, done) => map.play(legs, report, done),
    );
  };

  const setOut = (option: PlanOption, journey: Journey) => {
    if (!index || !from || !to || trip) return;
    startedTrip(journeyKey(option, journey));
    setGoing({ option, journey, from, to, target: describe(to, index) });
  };
  // Simgenin kısayolu: kayıtlı eve ya da işe, bulunulan yerden.
  useEffect(() => {
    const shortcut = () => {
      const which = location.hash.match(/^#\/git\/(ev|is)$/)?.[1];
      if (!which) return;
      const place = which === "ev" ? settings.get().home : settings.get().work;
      go({ view: "plan", from: null, to: null }, true);
      if (place) void headTo({ lat: place.lat, lon: place.lon });
      else setNote(t(which === "ev" ? "Önce evini kaydet: evinin yerini ara, sonra Ev olarak kaydet." : "Önce işini kaydet: iş yerini ara, sonra İş olarak kaydet."));
    };
    shortcut();
    addEventListener("hashchange", shortcut);
    return () => removeEventListener("hashchange", shortcut);
  }, []);
  // Telefon sekmeyi kapatıp yeniden açtıysa yolculuk kaldığı yerden sürer.
  useEffect(() => {
    if (!plan.value || going || trip || !index) return;
    const key = startedTrip();
    const journey = key && plan.value.journeys.find((j) => journeyKey(plan.value!.options[j.option], j) === key);
    if (journey) setOut(plan.value.options[journey.option], journey);
  }, [plan.value, index]);

  const board = (p: Pattern) => {
    if (!map || trip) return;
    const id = (route as { id: string }).id;
    const night = document.documentElement.dataset.light === "night";
    const now = clock.now();
    const left = 1800;
    const next: Trip = {
      kind: "ride",
      line: id,
      from: p.from,
      to: p.to,
      legs: [{ kind: "ride", pattern: p.id, line: id, group: groupOfLine(id), color: colorOf(id, night), f0: 0, f1: 1, t0: now, t1: now + left, stops: p.stops.map((s) => ({ name: s.name, frac: s.frac })), trip: -1 }],
      lines: [id],
      minutes: 0,
      fare: "",
    };
    setOff(next, (report, done) => {
      let [begun, now] = [-1, 0];
      const watch = (s: VoyageStep) => {
        if (begun < 0) begun = s.clock;
        now = s.clock;
        report(s);
      };
      return map.ride(p, watch, (finished, seen) => {
        next.minutes = Math.max(1, Math.round((((now - begun) % DAY_SECONDS) + DAY_SECONDS) % DAY_SECONDS / 60));
        done(finished, seen);
      });
    });
  };

  const driving = route.view === "drive";
  useEffect(() => {
    if (map) map.asleep = driving;
  }, [map, driving]);
  const inside = !(route.view === "home" || route.view === "plan" || (route.view === "explore" && !route.trail));
  const spot = route.view === "place" && place;
  // Sonuçlar ve ayrıntılar bütün ekranı kullanır; bölümler yalnız ana sayfalarda durur.
  const tabbed = phone && !driving && !inside && (route.view !== "plan" || sheetView === "idle");
  // Kedi, okunacak bir şey varken ortalıkta dolaşmaz.
  const roaming = lively && !driving && route.view !== "board" && layout !== "side" && (!phone || (!inside && sheetView !== "plan" && sheetView !== "ends"));
  const cat = roaming && (
    <Mascot
      onDrive={() => go({ view: "drive", at: map?.focus ?? null })}
      onTour={() => {
        go({ view: "home" });
        // Ana ekran açılıp sahne şehre dönsün, tur ondan sonra kalksın.
        setTimeout(() => map?.tour(setTouring), 60);
      }}
      onHint={hint}
    />
  );
  return (
    <>
      <div ref={host} className="map" />
      {intro === "duruldu" && (
        <Where
          onAll={() => {
            survey(true);
            opening.set("bitti");
            map?.endOpening();
          }}
          onOpen={() => {
            opening.set("bitti");
            map?.endOpening();
            if (route.view !== "plan") go({ view: "plan", from: null, to: null });
            // Panel yerine oturunca arama açılsın; hat dizini daha işleniyorsa bekler.
            let tries = 0;
            const knock = setInterval(() => {
              const field = document.querySelector<HTMLElement>(phone ? ".field-tap" : ".fields .field:nth-of-type(2) :is(input, .field-tap)");
              if (!field && ++tries < 60) return;
              clearInterval(knock);
              field?.focus();
              field?.click();
            }, 60);
          }}
        />
      )}
      <main ref={panel} className="panel" data-view={route.view} data-state={sheetView} data-snap={sheet.on ? sheet.snap : undefined}>
        <Grip sheet={sheet} />
        {(inside || layout === "wide") && <header className="panel-top">
          {inside ? (
            <button type="button" className="back" aria-label={t("Geri")} onClick={goBack}>
              <Icon name="back" /> <span>{t("Geri")}</span>
            </button>
          ) : (
            <Tabs view={route.view} />
          )}
        </header>}
        {failed ? (
          <Notice>{t("Ulaşım verisi yüklenemedi. Sunucunun çalıştığından emin olup sayfayı yenile.")}</Notice>
        ) : !index || !names ? (
          <p className="hint pad">{t("Hatlar yükleniyor…")}</p>
        ) : route.view === "home" ? (
          <HomePanel index={index} names={names} meta={meta} notices={notices} />
        ) : route.view === "line" ? (
          line.error ? (
            <Notice>{line.error === "missing"
                ? t("{line} diye bir hat yok.", { line: labelOf(lineOf(route.id)) })
                : t("Hat yüklenemedi, tekrar dene.")}</Notice>
          ) : line.value && pattern ? (
            <LinePanel
              line={line.value}
              pattern={pattern}
              notice={notices.find((n) => n.line === route.id)}
              onDrive={() => go({ view: "drive", at: null, duty: { line: route.id, pattern: pattern.id } })}
              onRide={
                lively && map?.canRide(pattern.id)
                  ? () => board(pattern)
                  : null
              }
            />
          ) : (
            <LineSkeleton id={route.id} />
          )
        ) : route.view === "stop" ? (
          stop.error ? (
            <Notice>{stop.error === "missing" ? t("Böyle bir durak yok.") : t("Durak yüklenemedi, tekrar dene.")}</Notice>
          ) : stop.value ? (
            <StopPanel stop={stop.value} info={index.stopById.get(route.id)} stops={index.stops} />
          ) : (
            <p className="hint pad">{t("{name} yükleniyor…", { name: index.stopById.get(route.id)?.name ?? "" })}</p>
          )
        ) : route.view === "place" ? (
          !place ? (
            venueId && !venue.error ? (
              <p className="hint pad">{t("Yükleniyor")}</p>
            ) : (
              <Notice>{venue.error === "failed" ? t("Yüklenemedi, tekrar dene.") : t("Böyle bir yer yok.")}</Notice>
            )
          ) : around.error ? (
            <Notice>{t("{name} yüklenemedi, tekrar dene.", { name: place.name })}</Notice>
          ) : around.value ? (
            <PlacePanel key={place.id} place={place} around={around.value} index={index} />
          ) : (
            <p className="hint pad">{t("{name} yükleniyor…", { name: place.name })}</p>
          )
        ) : route.view === "reach" ? (
          <ReachPanel
            index={index}
            names={names}
            at={route.at}
            friends={friends}
            meet={route.meet ?? false}
            fields={field?.fields ?? null}
            field={field?.all ?? null}
            failed={reach.error !== null}
            picking={friendPick === null && (picking !== null || (!phone && !route.at))}
            onPicking={() => setPicking("from")}
            friendPicking={friendPick}
            onFriendPicking={setFriendPick}
            onMeet={setMeet}
          />
        ) : route.view === "explore" ? (
          route.trail && trailOf(route.trail) ? (
            <TrailPanel
              key={route.trail}
              trail={trailOf(route.trail)!}
              onFly={() => map?.tour(setTouring, trailOf(route.trail!)!.stops)}
            />
          ) : (
            <ExplorePanel />
          )
        ) : route.view === "game" ? (
          <GamePanel index={index} onQuiz={setQuiz} onPerfect={() => map?.celebrate(12)} />
        ) : route.view === "board" || route.view === "drive" ? null : (
          <PlanPanel
            index={index}
            names={names}
            from={from}
            to={to}
            plan={plan.value}
            failed={plan.error !== null}
            picking={picking}
            onPicking={setPicking}
            onChange={(a, b) => {
              setPicking(null);
              // Varış yeni yazıldıysa yola konumdan çıkılır.
              if (phone && !a && b && b !== to) headTo(b);
              else go({ view: "plan", from: a, to: b }, true);
            }}
            onBack={() => (editing && from && to ? setEditing(false) : goBack())}
            editing={editing}
            onEditing={setEditing}
            steps={!phone || steps}
            onSteps={(on) => {
              setSteps(on);
              sheet.set(on ? "full" : "half");
            }}
            onSelect={setSelected}
            watching={watching}
            onWatch={watch}
            onGo={setOut}
            shared={route.view === "plan" ? route.shared : undefined}
            onErrand={(option, found) => setErrand(found && { option, found })}
            onShow={(at) => {
              sheet.collapse();
              map?.lookAt(at);
            }}
            mood={mood}
            onMood={setMood}
          />
        )}
      </main>
      {tabbed && <Tabs view={route.view} />}
      {spot && phone && (
        <footer className="cta">
          <button type="button" onClick={() => headTo({ lat: spot.lat, lon: spot.lon })}>
            <Icon name="journey" />
            {t("Buraya git")}
          </button>
        </footer>
      )}
      {phone ? (
        <>
          <ClockPill onOpen={() => setTiming(true)} />
          {!inside && !driving && (route.view === "home" || (route.view === "plan" && sheetView === "idle")) && <Overview on={aerial} onChange={survey} />}
        </>
      ) : (
        <TimeDock net={net} onVideo={() => setFilming(true)} />
      )}
      {timing && phone && (
        <Drawer title={t("Günün saati")} kind="time" onClose={() => setTiming(false)}>
          <TimeDock
            net={net}
            onVideo={() => {
              setTiming(false);
              setFilming(true);
            }}
          />
        </Drawer>
      )}
      {layering && <Layers meta={phone ? meta : null} tilted={() => map?.tilt ?? false} onTilt={() => map?.toggleTilt()} onClose={() => setLayering(false)} />}
      {route.view === "board" && <Board stop={stop.value} />}
      {driving && (
        <Suspense fallback={null}>
          <drive.Screen
            at={route.at ?? (route.to || route.duty ? (here ?? DRIVE_FROM) : DRIVE_FROM)}
            goal={route.to ? { name: index ? describe(route.to, index) : t("Varış"), lat: route.to.lat, lon: route.to.lon, r: 30 } : null}
            duty={route.duty ?? null}
            index={index}
            onClose={goBack}
          />
        </Suspense>
      )}
      {!phone && cat}
      {going && (
        <Suspense fallback={null}>
          <guide.Screen
            going={going}
            ask={{ service, groups, prefer, stepfree }}
            map={map}
            onClose={() => {
              stopTrip();
              setGoing(null);
            }}
          />
        </Suspense>
      )}
      {trip?.stage === "boarding" && (
        <Boarding
          trip={trip.trip}
          onSkip={() => {
            start.current?.();
            boarded(trip.trip);
          }}
        />
      )}
      {trip?.stage === "going" && !step && (
        <p className="voyage-note waiting-city" role="status">
          {t("Şehir kuruluyor…")}
        </p>
      )}
      {trip && trip.stage !== "arrived" && step && (
        <>
          <VoyageBar trip={trip.trip} step={step} run={map?.journey ?? null} onLeave={() => map?.leave()} />
          {step.passing && <Passing key={step.passing.id} {...step.passing} />}
        </>
      )}
      {trip?.stage === "arrived" && (
        <Arrived
          trip={trip.trip}
          seen={trip.seen}
          onAgain={trip.again}
          map={map}
          onClose={() => setTrip(null)}
          onSteps={() => {
            setTrip(null);
            setSteps(true);
            sheet.set("full");
          }}
        />
      )}
      {touring && <TourBar id={touring} onStop={() => map?.stopTour()} />}
      {found && (
        <p className="found" role="status" key={found}>
          <Icon name="paw" />
          <b>{STREET_CATS.find((c) => c.id === found)!.name}</b>
          {t("{n}/12 kedi bulundu", { n: cats.length })}
        </p>
      )}
      {note && !found && (
        <p className="found" role="status" key={note}>
          <Icon name="alert" />
          {note}
        </p>
      )}
      {filming && map && net && <VideoDialog map={map} net={net} onClose={() => setFilming(false)} />}
      {/* Telefonda düğmeler ve kedi panelin kenarına binip onunla birlikte iner çıkar. */}
      <div ref={sheet.riders} className="riders" data-snap={sheet.on ? sheet.snap : undefined}>
        {phone && cat}
        <div className="map-tools" role="group" aria-label={t("Harita")}>
          {!phone && (
            <>
              <button type="button" aria-label={t("Yakınlaştır")} onClick={() => map?.zoomIn()}>
                <Icon name="plus" />
              </button>
              <button type="button" aria-label={t("Uzaklaştır")} onClick={() => map?.zoomOut()}>
                <Icon name="minus" />
              </button>
              <button type="button" aria-label={t("Görünümü ortala")} title={t("Görünümü ortala")} onClick={() => map?.recenter()}>
                <Icon name="fit" />
              </button>
            </>
          )}
          <button type="button" aria-label={t("Haritada göster")} title={t("Haritada göster")} aria-expanded={layering} onClick={() => setLayering(!layering)}>
            <Icon name="layers" />
          </button>
          <button type="button" aria-label={t("Konumum")} title={t("Konumum")} data-busy={meState === "asking" || undefined} onClick={locate}>
            <Icon name="locate" />
          </button>
        </div>
      </div>
    </>
  );
}
