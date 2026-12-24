import { type ReactNode, useEffect, useRef, useState } from "react";
import { clock } from "../clock";
import { hhmm, serviceName, upper, useClock, wait } from "../format";
import { lower, t, useLang } from "../i18n";
import { labelOf, lineOf } from "../lines";
import { useLive } from "../live";
import type { MapController } from "../map/MapController";
import { activeCounts, type Network } from "../map/network";
import { canRecord, recordDay, type Recording } from "../map/video";
import { modes } from "../modes";
import { goBack } from "../route";
import { type FavoriteKey, settings, useSettings } from "../settings";
import type { LatLon, StopDetail } from "../types";
import { Icon } from "./ui";

/** Favori yıldızı; verilirse "Ev" ve "İş" olarak kaydetme. */
export function SaveBar({ id, place, children }: { id: FavoriteKey; place?: LatLon & { name: string }; children?: ReactNode }) {
  useLang();
  const { favorites, home, work } = useSettings();
  const on = favorites.includes(id);
  const same = (p: LatLon | null) => !!p && !!place && p.lat === place.lat && p.lon === place.lon;
  const spot = place && { lat: place.lat, lon: place.lon, name: place.name };
  return (
    <div className="save-bar">
      {children}
      <button type="button" className="keep" aria-pressed={on} aria-label={t(on ? "Favorilerde" : "Favorilere ekle")} onClick={() => settings.toggleFavorite(id)}>
        <Icon name="star" />
        <span>{on ? t("Favorilerde") : t("Favorilere ekle")}</span>
      </button>
      {spot && (
        <>
          <button type="button" aria-pressed={same(home)} onClick={() => settings.set({ home: same(home) ? null : spot })}>
            <Icon name="house" />
            {t("Ev")}
          </button>
          <button type="button" aria-pressed={same(work)} onClick={() => settings.set({ work: same(work) ? null : spot })}>
            <Icon name="work" />
            {t("İş")}
          </button>
        </>
      )}
    </div>
  );
}

/** Hattın saatlik doluluğu, kendi en yoğun saatine göre. */
export function CrowdChart({ line }: { line: string }) {
  useLang();
  const { service } = useClock();
  const hours = useLive().crowding[line]?.[service];
  const [hover, setHover] = useState<number | null>(null);
  if (!hours) return <p className="hint">{t("Bu hattın {day} biniş verisi yok.", { day: lower(serviceName(service)) })}</p>;
  const current = Math.floor(clock.now() / 3600);
  const shown = hover ?? current;
  const word = (n: number) =>
    n >= 75 ? t("çok kalabalık") : n >= 45 ? t("kalabalık") : n >= 20 ? t("normal") : t("sakin");
  return (
    <div className="crowd">
      <p>
        <b>{`${String(shown).padStart(2, "0")}:00`}</b> {word(hours[shown])}
        <small>{t("en yoğun saatinin %{n}'i", { n: hours[shown] })}</small>
      </p>
      <div className="crowd-bars" onPointerLeave={() => setHover(null)}>
        {hours.map((n, h) => (
          <button
            key={h}
            type="button"
            data-now={h === current || undefined}
            aria-label={`${String(h).padStart(2, "0")}:00, ${word(n)}, %${n}`}
            onPointerEnter={() => setHover(h)}
            onFocus={() => setHover(h)}
            onClick={() => clock.seek(h * 3600)}
          >
            <i style={{ height: `${Math.max(2, n)}%` }} />
          </button>
        ))}
      </div>
      <div className="crowd-hours" aria-hidden="true">
        {[0, 6, 12, 18, 23].map((h) => (
          <span key={h} style={{ left: `${((h + 0.5) / 24) * 100}%` }}>
            {String(h).padStart(2, "0")}
          </span>
        ))}
      </div>
      <p className="hint flat">
        {t("İBB'nin Eylül 2024 biniş sayılarından; o gün hatta toplam kaç kişi bindiğini gösterir, araç başına değil.")}
      </p>
    </div>
  );
}

const ROWS = 8;

/** Durağı tam ekran LED tabelaya çevirir: bir ekrana veya telefona açık bırakmak için. */
export function Board({ stop }: { stop: StopDetail | null }) {
  useLang();
  useClock();
  const box = useRef<HTMLDivElement>(null);
  const now = clock.now();
  useEffect(() => {
    clock.goLive();
    const close = (e: KeyboardEvent) => e.key === "Escape" && !document.fullscreenElement && goBack();
    addEventListener("keydown", close);
    // Tabela açıkken ekran kararmasın; desteklemeyen tarayıcıda sorun değil.
    const lock = navigator.wakeLock?.request("screen").catch(() => null);
    return () => {
      removeEventListener("keydown", close);
      lock?.then((l) => l?.release());
    };
  }, []);
  const next = (stop?.departures ?? [])
    .map((d) => ({ d, w: wait(d[0], now) }))
    .filter((x) => x.w < 3 * 3600)
    .sort((a, b) => a.w - b.w)
    .slice(0, ROWS);
  return (
    <div className="board" ref={box}>
      <header>
        <h1>{stop ? upper(stop.name) : "…"}</h1>
        <time>{hhmm(now)}</time>
      </header>
      <ol>
        {next.map(({ d, w }) => (
          <li key={`${d[1]}${d[0]}${d[3]}`}>
            <b>{upper(labelOf(lineOf(d[1])))}</b>
            <span>{upper(d[3])}</span>
            <time>{w < 60 ? t("ŞİMDİ") : `${Math.round(w / 60)} ${t("DK")}`}</time>
          </li>
        ))}
        {stop && !next.length && <li className="empty">{upper(t("Üç saat içinde sefer yok"))}</li>}
      </ol>
      <footer>
        <span>{t("Tarifeye göre, canlı değil")}</span>
        <button type="button" onClick={() => box.current?.requestFullscreen?.()}>
          {t("Tam ekran")}
        </button>
        <button type="button" onClick={goBack}>
          {t("Kapat")}
        </button>
      </footer>
    </div>
  );
}

const LENGTHS = [20, 40, 60];

/** Şehrin bir gününü video olarak kaydeder. */
export function VideoDialog(props: { map: MapController; net: Network; onClose: () => void }) {
  useLang();
  const { service } = useClock();
  const dialog = useRef<HTMLDialogElement>(null);
  const [seconds, setSeconds] = useState(LENGTHS[1]);
  const [progress, setProgress] = useState<number | null>(null);
  const [video, setVideo] = useState<{ url: string; name: string; size: number } | null>(null);
  const recording = useRef<Recording | null>(null);

  useEffect(() => {
    dialog.current?.show();
    return () => recording.current?.cancel();
  }, []);
  useEffect(() => () => void (video && URL.revokeObjectURL(video.url)), [video]);

  const start = () => {
    props.map.recenter();
    setProgress(0);
    // Kamera yerine otursun, sonra kayıt başlasın.
    setTimeout(async () => {
      const r = recordDay(props.map, {
        seconds,
        title: t("İstanbul'da bir gün"),
        subtitle: t("{day} tarifesi", { day: lower(serviceName(service)) }),
        vehicles: t("araç yolda"),
        counts: activeCounts(props.net, service, 600, modes.get()),
        onProgress: setProgress,
      });
      recording.current = r;
      const result = await r.done;
      recording.current = null;
      setProgress(null);
      if (result)
        setVideo({
          url: URL.createObjectURL(result.blob),
          name: `istanbul-bir-gun.${result.extension}`,
          size: result.blob.size,
        });
    }, 1100);
  };

  return (
    <dialog ref={dialog} className="video" data-recording={progress != null || undefined} onClose={props.onClose}>
      <h2>{t("Şehrin bir günü")}</h2>
      {!canRecord() ? (
        <p>{t("Bu tarayıcı video kaydedemiyor. Chrome veya Edge ile dene.")}</p>
      ) : progress != null ? (
        <>
          <p>{t("Kaydediliyor. Bu sekmeyi açık tut; başka sekmeye geçersen video donar.")}</p>
          <progress value={progress} aria-label={t("Kayıt ilerlemesi")} />
          <button type="button" className="more" onClick={() => recording.current?.cancel()}>
            {t("Vazgeç")}
          </button>
        </>
      ) : video ? (
        <>
          <video src={video.url} controls autoPlay loop muted />
          <a className="more primary" href={video.url} download={video.name}>
            {t("Videoyu indir")} ({(video.size / 1e6).toFixed(0)} MB)
          </a>
          <button type="button" className="more" onClick={() => setVideo(null)}>
            {t("Yeniden kaydet")}
          </button>
        </>
      ) : (
        <>
          <p>
            {t(
              "Haritanın 24 saati hızlandırılmış video olur. Hangi araçların görüneceğini ve günü alttan seçebilirsin.",
            )}
          </p>
          <div className="segmented" role="group" aria-label={t("Süre")}>
            {LENGTHS.map((s) => (
              <button key={s} type="button" aria-pressed={s === seconds} onClick={() => setSeconds(s)}>
                {t("{n} saniye", { n: s })}
              </button>
            ))}
          </div>
          <button type="button" className="more primary" onClick={start}>
            {t("Kaydı başlat")}
          </button>
        </>
      )}
      <button type="button" className="dialog-close" aria-label={t("Kapat")} onClick={() => dialog.current?.close()}>
        <Icon name="close" />
      </button>
    </dialog>
  );
}
