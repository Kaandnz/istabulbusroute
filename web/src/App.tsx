import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Index,
  loadAround,
  loadIndex,
  loadLine,
  loadMeta,
  loadNotices,
  loadPlan,
  loadReach,
  loadStop,
  NotFound,
} from "./api";
import { clock } from "./clock";
import { HomePanel } from "./components/HomePanel";
import { LinePanel, LineSkeleton, mainPattern } from "./components/LinePanel";
import { PlacePanel } from "./components/PlacePanel";
import type { End } from "./components/PlaceField";
import { PlanPanel } from "./components/PlanPanel";
import { ReachPanel } from "./components/ReachPanel";
import { Board, VideoDialog } from "./components/extras";
import { StopPanel } from "./components/StopPanel";
import { TimeDock } from "./components/TimeDock";
import { Icon, Notice } from "./components/ui";
import { searchNames, useClock } from "./format";
import { t, useLang } from "./i18n";
import { MapController } from "./map/MapController";
import { loadNetwork, type Network } from "./map/network";
import { go, goBack, href, useRoute } from "./route";
import { labelOf, lineOf } from "./lines";
import { startLive } from "./live";
import { reachField } from "./map/reach";
import { useModes } from "./modes";
import { useSettings } from "./settings";
import { trackOf } from "./track";
import type { Around, LineDetail, LineNotice, Meta, Plan, Scene, StopDetail } from "./types";

type Loaded<T> = { key: string; value: T | null; error: "missing" | "failed" | null };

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

export function App() {
  const route = useRoute();
  const { service, rate } = useClock();
  const { prefer, stepfree } = useSettings();
  useLang();
  const host = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [map, setMap] = useState<MapController | null>(null);
  const [index, setIndex] = useState<Index | null>(null);
  const [net, setNet] = useState<Network | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [notices, setNotices] = useState<LineNotice[]>([]);
  const groups = useModes();
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState(-1);
  const [picking, setPicking] = useState<End | null>(null);
  const [watching, setWatching] = useState(false);
  const [filming, setFilming] = useState(false);

  const names = useMemo(() => index && searchNames(index), [index]);

  const line = useLoaded<LineDetail>(route.view === "line" ? route.id : null, (s) =>
    loadLine((route as { id: string }).id, s),
  );
  const stop = useLoaded<StopDetail>(route.view === "stop" || route.view === "board" ? `${route.id}/${service}` : null, (s) =>
    loadStop((route as { id: number }).id, service, s),
  );
  const place = route.view === "place" ? (index?.placeById.get(route.id) ?? null) : null;
  const around = useLoaded<Around>(place ? `${place.id}/${service}` : null, (s) =>
    loadAround(place!, service, s),
  );
  const from = route.view === "plan" ? route.from : null;
  const to = route.view === "plan" ? route.to : null;
  const plan = useLoaded<Plan>(
    from && to ? `${href(route)}/${service}/${[...groups].sort().join()}/${prefer}/${stepfree}` : null,
    (s) => loadPlan(from!, to!, service, groups, prefer, stepfree, s),
  );

  // Erişim haritası çeyrek saatte bir tazelenir; zaman hızla akarken her adımda sorulmaz.
  const origin = route.view === "reach" ? route.at : null;
  const quarter = Math.floor(clock.now() / 900);
  const settled = useRef(quarter);
  if (rate <= 60) settled.current = quarter;
  const reach = useLoaded(
    origin && index
      ? `${origin.lat},${origin.lon}/${service}/${settled.current}/${[...groups].sort().join()}/${stepfree}`
      : null,
    async (s) => {
      const { stops } = await loadReach(origin!, settled.current * 900, service, groups, stepfree, s);
      return reachField(origin!, stops.flatMap(([id, t]) => {
        const stop = index!.stopById.get(id);
        return stop ? [[stop, t] as [typeof stop, number]] : [];
      }));
    },
  );
  // Yeni saat hesaplanırken eski alan ekranda kalsın, harita yanıp sönmesin.
  const lastField = useRef<{ key: string; value: typeof reach.value }>({ key: "", value: null });
  const originKey = origin ? `${origin.lat},${origin.lon}` : "";
  if (reach.value) lastField.current = { key: originKey, value: reach.value };
  const field = reach.value ?? (lastField.current.key === originKey ? lastField.current.value : null);

  // Haritadan gelen olaylar her zaman güncel ekrana göre yorumlanır.
  const onPoint = useRef<(at: { lat: number; lon: number }) => void>(() => {});
  onPoint.current = (at) => {
    if (route.view === "reach") {
      go({ view: "reach", at }, true);
      return;
    }
    if (route.view !== "plan") return;
    const end = picking ?? (!from ? "from" : !to ? "to" : null);
    if (!end) return;
    const next = { from, to, [end]: at };
    go({ view: "plan", ...next }, true);
    setPicking(end === "from" && !next.to ? "to" : null);
  };

  useEffect(() => {
    const controller = new MapController(host.current!, {
      onStop: (id) => go({ view: "stop", id }),
      onLine: (id, pattern) => go({ view: "line", id, pattern }),
      onPoint: (at) => onPoint.current(at),
    });
    controller.onDaylight((k) => {
      document.documentElement.dataset.light = k >= 0.5 ? "day" : "night";
    });
    setMap(controller);
    const fail = () => setFailed(true);
    const index = loadIndex().then((i) => {
      setIndex(i);
      controller.setStops(i.stops);
    });
    // Ağın renkleri hat dizininden gelir; ikisi birlikte inse de önce dizin işlenir.
    Promise.all([loadNetwork(), index]).then(([n]) => {
      setNet(n);
      controller.setNetwork(n);
      clock.sweepIn();
    }, fail);
    loadMeta().then(setMeta, () => {});
    loadNotices().then(setNotices, () => {});
    startLive();
    return () => controller.destroy();
  }, []);

  useEffect(() => {
    if (!map) return;
    const fit = () => {
      const box = panel.current!.getBoundingClientRect();
      const wide = innerWidth > 820;
      map.setPadding(
        wide
          ? { left: box.right + 24, right: 72, top: 32, bottom: 168 }
          : {
              left: 24,
              right: 24,
              // A ve B işaretleri noktanın üstünde durur; saat çubuğunun altında kalmasınlar.
              top: document.querySelector(".dock")!.getBoundingClientRect().bottom + 44,
              bottom: innerHeight - box.top + 16,
            },
      );
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, [map]);

  useEffect(() => {
    setPicking(null);
  }, [route.view]);
  const wantsPoint =
    (route.view === "plan" && (picking !== null || !from || !to)) ||
    (route.view === "reach" && (picking !== null || !route.at));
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
    if (route.view === "reach") return route.at ? { kind: "reach", at: route.at, field } : { kind: "city" };
    if (route.view === "plan")
      return { kind: "plan", from, to, options: plan.value?.options ?? [], selected };
    return { kind: "city" };
  }, [route.view, pattern, line.value, stopId, stop.value, place, around.value, originKey, field, index, from, to, plan.value, selected]);
  useEffect(() => {
    if (map && scene) map.setScene(scene);
  }, [map, scene]);

  const watch = (option: Parameters<typeof trackOf>[2], journey: Parameters<typeof trackOf>[3]) => {
    if (!map || !from || !to) return;
    if (watching) {
      map.unfollow();
      return;
    }
    const track = trackOf(from, to, option, journey);
    const long = track[track.length - 1].t - track[0].t;
    setWatching(true);
    // Kısa yolculuk çabuk bitmesin, uzunu sıkmasın.
    map.follow(track, Math.min(75, Math.max(25, long / 60)), () => setWatching(false));
  };

  const inside = route.view === "line" || route.view === "stop" || route.view === "place";
  return (
    <>
      <div ref={host} className="map" />
      <main ref={panel} className="panel" data-view={route.view}>
        <header className="panel-top">
          {inside ? (
            <button type="button" className="back" onClick={goBack}>
              <Icon name="back" /> {t("Geri")}
            </button>
          ) : (
            <nav className="tabs" aria-label={t("Arama türü")}>
              <a href={href({ view: "home" })} aria-current={route.view === "home" ? "page" : undefined}>
                {t("Hat ve durak")}
              </a>
              <a
                href={href({ view: "plan", from: null, to: null })}
                aria-current={route.view === "plan" ? "page" : undefined}
              >
                {t("Nereden nereye")}
              </a>
              <a
                href={href({ view: "reach", at: null })}
                aria-current={route.view === "reach" ? "page" : undefined}
              >
                {t("Nereye ulaşırım")}
              </a>
            </nav>
          )}
        </header>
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
            <Notice>{t("Böyle bir mahalle veya ilçe yok.")}</Notice>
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
            field={field}
            failed={reach.error !== null}
            onPicking={() => setPicking("from")}
          />
        ) : route.view === "board" ? null : (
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
              go({ view: "plan", from: a, to: b }, true);
            }}
            onSelect={setSelected}
            watching={watching}
            onWatch={watch}
          />
        )}
      </main>
      <TimeDock net={net} onVideo={() => setFilming(true)} />
      {route.view === "board" && <Board stop={stop.value} />}
      {filming && map && net && <VideoDialog map={map} net={net} onClose={() => setFilming(false)} />}
      <div className="map-tools" role="group" aria-label={t("Harita")}>
        <button type="button" aria-label={t("Yakınlaştır")} onClick={() => map?.zoomIn()}>
          <Icon name="plus" />
        </button>
        <button type="button" aria-label={t("Uzaklaştır")} onClick={() => map?.zoomOut()}>
          <Icon name="minus" />
        </button>
        <button type="button" aria-label={t("Haritayı eğ")} onClick={() => map?.toggleTilt()}>
          {t("3B")}
        </button>
        <button type="button" aria-label={t("Görünümü ortala")} onClick={() => map?.recenter()}>
          <Icon name="home" />
        </button>
      </div>
    </>
  );
}
