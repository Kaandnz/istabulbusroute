import { type CSSProperties, Suspense, useEffect, useRef, useState } from "react";
import { type Landmark, placeIdOf } from "../alive/places";
import { KIND_NAMES, metres, OWN, say, type Sight, type SightKind, SIGHTS, sightOf, spotOf, stroll, type Trail, TRAILS } from "../alive/sights";
import { alive, useAlive } from "../alive/state";
import { distance } from "../format";
import { t, useLang } from "../i18n";
import { later } from "../later";
import { headTo, me } from "../me";
import { go, href } from "../route";
import { inOrder } from "../engine/tour";
import { MOST, picks, usePicks } from "../tour/picks";
import { SkyHead } from "./SkyHead";
import { Icon } from "./ui";

const day = later(() => import("../tour/Day").then((m) => m.Day));

const useNight = () => {
  const [night, setNight] = useState(document.documentElement.dataset.light === "night");
  useEffect(() => {
    const watch = new MutationObserver(() => setNight(document.documentElement.dataset.light === "night"));
    watch.observe(document.documentElement, { attributeFilter: ["data-light"] });
    return () => watch.disconnect();
  }, []);
  return night;
};

/** Yerin 3D maketinin küçük resmi; ekrana girince çizilir. */
export function Miniature({ id, eager }: { id: string; eager?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const night = useNight();
  const [seen, setSeen] = useState(!!eager);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (seen) return;
    const watch = new IntersectionObserver((e) => e[0].isIntersecting && setSeen(true), { rootMargin: "240px" });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen) return;
    let gone = false;
    import("../alive/postcard").then((m) => m.thumbnail(id, night)).then((u) => !gone && setUrl(u), () => {});
    return () => void (gone = true);
  }, [seen, id, night]);
  return (
    <span ref={box} className="miniature" data-ready={!!url || undefined}>
      {url && <img src={url} alt="" draggable={false} />}
    </span>
  );
}

export const hours = (minutes: number) =>
  minutes < 60 ? t("{n} dk", { n: minutes }) : t("{n} saat", { n: String(Math.round(minutes / 30) / 2).replace(".", t(",")) });

const Stamp = () => (
  <span className="stamp" aria-label={t("Gördüm")}>
    {t("GÖRDÜM")}
  </span>
);

export function SightCard({ sight, note }: { sight: Sight; note?: string }) {
  const spot = spotOf(sight.id);
  const { visited } = useAlive();
  return (
    <a className="sight" data-kind={sight.kind} href={href({ view: "place", id: placeIdOf(spot) })}>
      <span className="sight-view">
        <Miniature id={sight.id} />
        {visited.includes(sight.id) && <Stamp />}
      </span>
      <b>{t(spot.name)}</b>
      <small>{note ?? `${t(spot.district)}, ${hours(sight.minutes)}`}</small>
    </a>
  );
}

const trailTime = (trail: Trail) => {
  let minutes = 0;
  trail.stops.forEach((id, i) => {
    minutes += sightOf(id)!.minutes;
    if (i) minutes += stroll(trail.stops[i - 1], id) ?? 30;
  });
  return hours(Math.round(minutes / 60) * 60);
};
const tint = (trail: Trail) => ({ "--a": trail.color[0], "--b": trail.color[1] }) as CSSProperties;

function TrailCard({ trail }: { trail: Trail }) {
  const show = [trail.stops[0], trail.stops[Math.floor(trail.stops.length / 2)], trail.stops[trail.stops.length - 1]];
  return (
    <a className="trail-card" style={tint(trail)} href={href({ view: "explore", trail: trail.id })}>
      <b>{say(trail)}</b>
      <small>
        {t("{n} yer", { n: trail.stops.length })}, {trailTime(trail)}
      </small>
      <span className="trail-minis">
        {show.map((id) => (
          <Miniature key={id} id={id} />
        ))}
      </span>
    </a>
  );
}

/** Kaç yer görüldü; her damga bir nokta. */
function Passport() {
  const { visited } = useAlive();
  const n = visited.filter((id) => sightOf(id)).length;
  return (
    <div className="passport" title={t("Gezi pasaportu")}>
      <Icon name="passport" />
      <span>
        <b>{n}</b>/{SIGHTS.length}
      </span>
      <i style={{ "--k": n / SIGHTS.length } as CSSProperties} />
    </div>
  );
}

/** Seçilenleri yol üstünde sıralayıp günü açar. */
const build = (ids: string[]) => {
  const ordered = inOrder(ids.map((id) => ({ ...at(spotOf(id)), id })), me.get().at);
  go({ view: "explore", trail: OWN + ordered.map((p) => p.id).join("+") });
};

/** "Gezi" sekmesi: rotalar ve bütün yerler. */
export function ExplorePanel() {
  useLang();
  const chosen = usePicks();
  useEffect(day.warm, []);
  const [picking, setPicking] = useState(false);
  const [kind, setKind] = useState<SightKind | null>(null);
  const shown = kind ? SIGHTS.filter((s) => s.kind === kind) : SIGHTS;
  return (
    <div className="scroll explore">
      <SkyHead title={t("Gezilecek yerler")} sub={t("{n} yer, {r} hazır rota", { n: SIGHTS.length, r: TRAILS.length })}>
        <Passport />
      </SkyHead>
      <section>
        <button
          type="button"
          className="own-tour"
          aria-pressed={picking}
          onClick={(e) => {
            setPicking(!picking);
            if (!picking) e.currentTarget.closest(".scroll")?.querySelector(".sights")?.scrollIntoView({ block: "start", behavior: "smooth" });
          }}
        >
          <Icon name="plus" />
          <span>
            {t("Kendi gezini kur")}
            <small>{t("Yerleri seç; sıraya dizelim, yolunu bağlayalım, güne sığıyor mu söyleyelim")}</small>
          </span>
        </button>
        <h2>{t("Hazır rotalar")}</h2>
        <div className="shelf">
          {TRAILS.map((trail) => (
            <TrailCard key={trail.id} trail={trail} />
          ))}
        </div>
      </section>
      <section>
        <div className="kinds" role="group" aria-label={t("Tür")}>
          <button type="button" aria-pressed={!kind} onClick={() => setKind(null)}>
            {t("Hepsi")}
          </button>
          {(Object.keys(KIND_NAMES) as SightKind[]).map((k) => (
            <button key={k} type="button" data-kind={k} aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>
              {t(KIND_NAMES[k])}
            </button>
          ))}
        </div>
        <div className="sights">
          {shown.map((s) =>
            picking ? (
              <button key={s.id} type="button" className="sight" data-kind={s.kind} data-pick aria-pressed={chosen.includes(s.id)} disabled={!chosen.includes(s.id) && chosen.length >= MOST} onClick={() => picks.toggle(s.id)}>
                <span className="sight-view">
                  <Miniature id={s.id} />
                  <i className="pick">{chosen.includes(s.id) ? "✓" : "+"}</i>
                </span>
                <b>{t(spotOf(s.id).name)}</b>
                <small>{`${t(spotOf(s.id).district)}, ${hours(s.minutes)}`}</small>
              </button>
            ) : (
              <SightCard key={s.id} sight={s} />
            ),
          )}
        </div>
        {picking && (
          <div className="pick-bar">
            <button type="button" className="primary" disabled={chosen.length < 2} onClick={() => build(chosen)}>
              {chosen.length < 2 ? t("En az iki yer seç") : t("{n} yeri sıraya diz", { n: chosen.length })}
            </button>
            {chosen.length > 0 && (
              <button type="button" onClick={() => picks.set([])}>
                {t("Temizle")}
              </button>
            )}
          </div>
        )}
      </section>
      <p className="hint">{t("Süreler yaklaşıktır. Bilet ve açılış saati için yerin kendi sayfasına bak; camiler namaz vaktinde ziyarete kapanır.")}</p>
    </div>
  );
}

/** Ana ekrandaki küçük vitrin. */
export function SightShelf() {
  useLang();
  return (
    <section className="shelf-section">
      <h2>
        {t("Gezilecek yerler")}
        <a href={href({ view: "explore", trail: null })}>{t("Hepsi")}</a>
      </h2>
      <div className="shelf">
        {SIGHTS.slice(0, 8).map((s) => (
          <SightCard key={s.id} sight={s} />
        ))}
      </div>
    </section>
  );
}

export function TrailPanel({ trail, onFly }: { trail: Trail; onFly: () => void }) {
  useLang();
  const { visited } = useAlive();
  return (
    <div className="scroll">
      <header className="trail-head" style={tint(trail)}>
        <h1>{say(trail)}</h1>
        <p>{say(trail.about)}</p>
        <p className="trail-facts">
          <span>{t("{n} yer", { n: trail.stops.length })}</span>
          <span>{t("yaklaşık {x}", { x: trailTime(trail) })}</span>
        </p>
        <button type="button" onClick={onFly}>
          <Icon name="tour" />
          {t("Rotayı havadan izle")}
        </button>
      </header>
      {trail.id.startsWith(OWN) ? (
        <Suspense fallback={<p className="hint pad">{t("Gün hesaplanıyor…")}</p>}>
          <day.Screen ids={trail.stops} />
        </Suspense>
      ) : (
      <ol className="trail" style={tint(trail)}>
        {trail.stops.map((id, i) => {
          const spot = spotOf(id);
          const sight = sightOf(id)!;
          const next = trail.stops[i + 1];
          const walk = next ? stroll(id, next) : null;
          return (
            <li key={id}>
              <a className="trail-stop" href={href({ view: "place", id: placeIdOf(spot) })}>
                <i>{i + 1}</i>
                <Miniature id={id} />
                <span>
                  <b>{t(spot.name)}</b>
                  <small>{hours(sight.minutes)}</small>
                </span>
                {visited.includes(id) && <Stamp />}
              </a>
              {next &&
                (walk != null ? (
                  <p className="trail-leg">{t("{n} dk yürü", { n: walk })}</p>
                ) : (
                  <a className="trail-leg" data-ride href={href({ view: "plan", from: at(spot), to: at(spotOf(next)) })}>
                    {t("{d}, toplu taşımayla git", { d: distance(metres(spot, spotOf(next))) })}
                    <Icon name="next" />
                  </a>
                ))}
            </li>
          );
        })}
      </ol>
      )}
    </div>
  );
}
const at = (l: Landmark) => ({ lat: l.lat, lon: l.lon });

/** Yer sayfasının başı: elle çevrilen maket, anlatım ve pasaport damgası. */
export function SightHead({ spot }: { spot: Landmark }) {
  useLang();
  const { visited } = useAlive();
  const canvas = useRef<HTMLCanvasElement>(null);
  const sight = sightOf(spot.id);
  const seen = visited.includes(spot.id);
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    import("../alive/postcard").then((m) => {
      if (!gone && canvas.current) stop = m.showcase(canvas.current, spot.id, () => document.documentElement.dataset.light === "night");
    }, () => {});
    return () => {
      gone = true;
      stop();
    };
  }, [spot.id]);
  return (
    <>
      <div className="sight-head">
        <h1>{t(spot.name)}</h1>
        <p className="facts">
          <span>{t(spot.district)}</span>
          {spot.year > 0 && <span>{spot.year}</span>}
          {sight && <span>{t("yaklaşık {x}", { x: hours(sight.minutes) })}</span>}
          {sight?.free && <span>{t("Giriş ücretsiz")}</span>}
        </p>
      </div>
      <div className="showcase" data-kind={sight?.kind}>
        <canvas ref={canvas} role="img" aria-label={t("{name} maketi, sürükleyerek çevir", { name: t(spot.name) })} />
        {seen && <Stamp />}
        <small>{t("Sürükle, çevir")}</small>
      </div>
      <div className="sight-head">
        {sight && <p className="sight-story">{say(sight)}</p>}
        <div className="actions">
          <button type="button" className="go" onClick={() => headTo(at(spot))}>
            {t("Buraya git")}
          </button>
          {sight && (
            <button
              type="button"
              aria-pressed={seen}
              onClick={() => alive.set({ visited: seen ? visited.filter((id) => id !== spot.id) : [...visited, spot.id] })}
            >
              <Icon name="passport" />
              {seen ? t("Gördüm") : t("Gördüm, damgala")}
            </button>
          )}
          {sight?.site && (
            <a className="site" href={sight.site} target="_blank" rel="noreferrer">
              {t("Resmî site")}
            </a>
          )}
        </div>
      </div>
    </>
  );
}

/** Aynı gezide uğranabilecek yakın yerler. */
export function SightsNear({ spot }: { spot: Landmark }) {
  const near = SIGHTS.filter((s) => s.id !== spot.id)
    .map((s) => ({ s, d: metres(spot, spotOf(s.id)) }))
    .filter((x) => x.d < 2500)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6);
  if (!near.length) return null;
  return (
    <section>
      <h2>{t("Yakınında görülecekler")}</h2>
      <div className="shelf">
        {near.map(({ s }) => {
          const walk = stroll(spot.id, s.id);
          return <SightCard key={s.id} sight={s} note={walk != null ? t("{n} dk yürü", { n: walk }) : distance(metres(spot, spotOf(s.id)))} />;
        })}
      </div>
    </section>
  );
}
