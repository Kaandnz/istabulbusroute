import { useEffect, useMemo, useState } from "react";
import { type Index, searchVenues } from "../api";
import { clock } from "../clock";
import { type Meeting, meetings } from "../engine/meet";
import { hhmm, minutes, placeTitle, type SearchNames, serviceName, useClock } from "../format";
import { lower, t, useLang } from "../i18n";
import { BAND_COLORS, BANDS, type ReachField, secondsAt } from "../map/reach";
import { go, href } from "../route";
import { share } from "../share";
import type { LatLon, Place } from "../types";
import { describe, PlaceField } from "./PlaceField";
import { Icon, ModeToggles, Notice } from "./ui";

const LETTERS = "ABCD";
const MOST = 3;

/** Bir noktadan 15, 30, 45 ve 60 dakikada varılan yerler; arkadaş eklenince herkesin ortası. */
export function ReachPanel(props: {
  index: Index;
  names: SearchNames;
  at: LatLon | null;
  friends: LatLon[];
  /** Arkadaş satırı baştan açık gelir. */
  meet: boolean;
  /** Kişi sırasıyla alanlar ve hepsinin kesişimi. */
  fields: ReachField[] | null;
  field: ReachField | null;
  failed: boolean;
  picking: boolean;
  onPicking: () => void;
  friendPicking: number | null;
  onFriendPicking: (i: number | null) => void;
  /** Bulunan ortak yerler haritada da numaralanır. */
  onMeet: (spots: { name: string; lat: number; lon: number }[]) => void;
}) {
  useLang();
  const { index, at, field, fields, friends } = props;
  const { service } = useClock();
  const now = clock.now();
  /** Yeri daha seçilmemiş yeni arkadaş satırı. */
  const [adding, setAdding] = useState(props.meet);
  const together = friends.length > 0;

  const found = useMemo(() => {
    if (!field || together) return null;
    const places = index.places.map((p) => ({ p, s: secondsAt(field, p) })).filter((x) => x.s <= 3600);
    return {
      // İçinde durulan ilçe "varılan yer" değildir.
      districts: places.filter((x) => x.p.kind === "ilçe" && x.s > 5 * 60).sort((a, b) => a.s - b.s),
    };
  }, [field, index, together]);
  const middle = useMemo(() => (together && fields && fields.length === friends.length + 1 ? meetings(between(index.places, [at!, ...friends]), (p) => fields.map((f) => secondsAt(f, p)), 5, 3600, spread([at!, ...friends])) : null), [fields, index, together, friends.length]);

  useEffect(() => props.onMeet((middle ?? []).map((m) => ({ name: m.place.name, lat: m.place.lat, lon: m.place.lon }))), [middle]);

  const setFriend = (i: number, p: LatLon | null) => {
    const next = [...friends];
    if (p) next[i] = p;
    else next.splice(i, 1);
    setAdding(false);
    props.onFriendPicking(null);
    go({ view: "reach", at, friends: next }, true);
  };
  const rows = friends.length + (adding && friends.length < MOST ? 1 : 0);

  return (
    <>
      <div className="plan-head reach-head">
        <h1>{together || adding ? t("Ortada buluşalım") : t("1 saatte nerelere gidebilirim?")}</h1>
        <PlaceField
          index={index}
          names={props.names}
          letter="A"
          label={together || adding ? t("Sen") : t("Nereden")}
          placeholder={t("Nereden çıkıyorsun?")}
          at={at}
          picking={props.picking}
          onPicking={props.onPicking}
          onPick={(p) => go({ view: "reach", at: p, friends }, true)}
        />
        {Array.from({ length: rows }, (_, i) => (
          <PlaceField
            key={i}
            index={index}
            names={props.names}
            letter={LETTERS[i + 1] as "B"}
            label={t("Arkadaşın")}
            placeholder={t("Arkadaşın nerede?")}
            at={friends[i] ?? null}
            picking={props.friendPicking === i}
            onPicking={() => props.onFriendPicking(i)}
            onPick={(p) => setFriend(i, p)}
          />
        ))}
        {at && rows < MOST && !(adding && rows > friends.length) && (
          <button type="button" className="add-friend" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {together ? t("Bir kişi daha ekle") : t("Arkadaş ekle, ortada buluşun")}
          </button>
        )}
        {!together && <ModeToggles compact />}
      </div>
      {!at ? (
        <p className="hint pad">
          {t("Bir yer yaz veya haritaya dokun. Oradan bir saat içinde nerelere varabileceğin renk renk yayılır.")}
        </p>
      ) : props.failed ? (
        <Notice>{t("Hesaplanamadı. Bağlantını kontrol edip tekrar dene.")}</Notice>
      ) : together ? (
        <Middle found={middle} people={[at, ...friends]} index={index} now={now} />
      ) : !found ? (
        <p className="hint pad">{t("Hesaplanıyor…")}</p>
      ) : (
        <div className="scroll">
          <h2>
            {t("{time} çıkışla, {day}", { time: hhmm(now), day: lower(serviceName(service)) })}
          </h2>
          <ul className="bands-key">
            {BANDS.map((b, i) => (
              <li key={b}>
                <i style={{ "--day": BAND_COLORS.day[i], "--night": BAND_COLORS.night[i] } as React.CSSProperties} className="themed" />
                <span>{t("{n} dakika içinde", { n: b })}</span>
              </li>
            ))}
          </ul>
          <p className="hint">{t("Saati değiştir: aynı yerden gece ve gündüz ne kadar farklı, gör.")}</p>
          <h2>{t("Varılan ilçe merkezleri")}</h2>
          <ul className="rows">
            {found.districts.map(({ p, s }) => (
              <li key={p.id}>
                <a className="row" href={href({ view: "plan", from: at, to: p })}>
                  <span className="area-mark">
                    <Icon name="pin" />
                  </span>
                  <span className="row-main">{p.name}</span>
                  <span className="row-side">{t("{n} dk", { n: minutes(s) })}</span>
                </a>
              </li>
            ))}
          </ul>
          {!found.districts.length && <Notice>{t("Bu saatte bir saat içinde hiçbir ilçe merkezine varılamıyor.")}</Notice>}
        </div>
      )}
    </>
  );
}

/** Kişiler uzaksa harita da uzaktan bakar; numaralar üst üste binmesin diye yerler de seyrekleşir. */
const spread = (people: LatLon[]) => Math.max(1500, 0.16 * Math.max(...people.flatMap((a) => people.map((b) => Math.hypot((a.lat - b.lat) * 110_996, (a.lon - b.lon) * 83_950)))));

/** Birinin oturduğu yer "orta" sayılmaz; herkes birbirine yakınsa sayılır. */
const between = (places: Place[], people: LatLon[]) => {
  const near = spread(people) * 0.7;
  return near < 1200 ? places : places.filter((p) => people.every((a) => Math.hypot((a.lat - p.lat) * 110_996, (a.lon - p.lon) * 83_950) > near));
};

/** Herkese en adil beş yer; altlarında yakındaki kafeler. */
function Middle({ found, people, index, now }: { found: Meeting[] | null; people: LatLon[]; index: Index; now: number }) {
  const [sent, setSent] = useState(false);
  if (!found) return <p className="hint pad">{t("Hesaplanıyor…")}</p>;
  if (!found.length) return <Notice>{t("Bu saatte bir saat içinde herkesin varabildiği bir yer yok.")}</Notice>;
  const best = found[0];
  return (
    <div className="scroll">
      <h2>
        {t("{time} çıkışla herkese en adil yerler", { time: hhmm(now) })}
        <small>{t("tarifeye göre")}</small>
      </h2>
      <ol className="meet">
        {found.map((m, i) => (
          <MeetRow key={m.place.id} meeting={m} rank={i + 1} from={people[0]} />
        ))}
      </ol>
      <button
        type="button"
        className="primary wide stuck"
        onClick={async () => {
          const text = t("{place} ortamız: {times}", { place: placeTitle(best.place), times: best.times.map((s, i) => `${describe(people[i], index)} ${minutes(s)} ${t("dk")}`).join(", ") });
          setSent((await share(text, location.href)) === "copied");
        }}
      >
        <Icon name="share" />
        {sent ? t("Bağlantı kopyalandı") : t("Arkadaşına gönder")}
      </button>
    </div>
  );
}

function MeetRow({ meeting: { place, times }, rank, from }: { meeting: Meeting; rank: number; from: LatLon }) {
  const [cafes, setCafes] = useState<Place[]>([]);
  useEffect(() => {
    const abort = new AbortController();
    searchVenues("kafe", { lat: place.lat, lon: place.lon }, false, abort.signal).then(({ list }) => setCafes(list.slice(0, 3)), () => {});
    return () => abort.abort();
  }, [place.id]);
  return (
    <li data-first={rank === 1 || undefined}>
      <a href={href({ view: "plan", from, to: { lat: place.lat, lon: place.lon } })}>
        <b>
          <i>{rank}</i>
          {placeTitle(place)}
        </b>
        <span className="meet-times">
          {times.map((s, i) => (
            <span key={i}>
              {i === 0 ? t("Sen") : times.length === 2 ? t("Arkadaşın") : LETTERS[i]} <b>{t("{n} dk", { n: minutes(s) })}</b>
            </span>
          ))}
        </span>
      </a>
      {cafes.length > 0 && (
        <p>
          {cafes.map((c) => (
            <a key={c.id} href={href({ view: "place", id: c.id })}>
              {c.name}
            </a>
          ))}
        </p>
      )}
    </li>
  );
}
