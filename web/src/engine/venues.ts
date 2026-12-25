/** Mekân araması: yazılan her sözcük adın, türün veya semtin başıyla eşleşir. */
import type { LatLon, Place } from "../types.ts";
import { type RawIndex, readBinary } from "./city.ts";
import { plain } from "./text.ts";

const MIN_LENGTH = 3;
/** "Migors" ile "Migros": kısa sözcükte bir, uzunda iki harf yanlışı hoş görülür. */
const slips = (word: string, alone: boolean) => (word.length < (alone ? 4 : 3) ? 0 : word.length < 8 ? 1 : 2);
/** Yanlış yazılan sözcük için denenecek en yakın yazılışlar. */
const GUESSES = 3;
/** Zincir mağazanın bütün şubeleri listeyi doldurmasın; yakındakiler yeter. */
const SAME_NAME = 3;
/** "Burger King Taksim": semtin merkezinden bu kadar uzağa bakılır, km. */
const NEARBY_KM = 2.5;
/** Bağlantıdaki mekân, haritada biraz taşınmış olsa da bulunsun, km. */
const MOVED_KM = 0.4;

interface Header {
  count: number;
  kinds: string[];
  areas: string[];
  names: string;
  alts: Record<string, string>;
}

const away = (lat: number, lon: number, near: LatLon) => Math.hypot((lat - near.lat) * 111, (lon - near.lon) * 84);

/** Ad, yazılana ne kadar benziyor. "İstinyePark" ile "istinye park" aynıdır. */
function closeness(name: string, query: string): number {
  const [joined, tight] = [name.replaceAll(" ", ""), query.replaceAll(" ", "")];
  if (joined === tight) return 34;
  // "koç üni" önce "Koç Üniversitesi", sonra "Koç Üniversitesi Hastanesi"
  // "flo" yazan FLO'yu arıyordur, Florence Nightingale Hastanesi'ni değil: sözcüğü yarıda bırakan geriler.
  const half = name.startsWith(`${query} `) ? 0 : 8;
  if (name.startsWith(query) || joined.startsWith(tight)) return -half + (name.split(" ").length === query.split(" ").length ? 31 : 28);
  const padded = ` ${name} `;
  if (padded.includes(` ${query}`)) return padded.includes(` ${query} `) ? 25 : 17;
  return query.split(" ").every((w) => padded.includes(` ${stem(w)}`)) ? 20 : 8;
}

/**
 * `typed` ile `word` arasında kaç harf yanlışı var; yer değiştiren iki harf tek yanlıştır.
 * Sözcüğün yarısı yazılmışken tek yanlış aranır; iki yanlış ancak bütün sözcükte sayılır, yoksa
 * "unilever" yazana üniversite çıkar. `most`u aşınca `most + 1`.
 */
export function slipsTo(typed: string, word: string, most: number): number {
  const width = Math.min(word.length, typed.length + most);
  let [before, last]: number[][] = [[], Array.from({ length: width + 1 }, (_, j) => j)];
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= width; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (typed[i - 1] === word[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > most) return most + 1;
    [before, last] = [last, row];
  }
  const start = Math.min(...last);
  return start <= 1 && typed.length > 3 ? start : width === word.length ? last[width] : most + 1;
}

/** "Müdürlük" yazan "Müdürlüğü"nü de bulsun: -lık ekinin yumuşayan ünsüzü aranmaz. */
const stem = (word: string) => (word.length > 5 ? word.replace(/(l[iu])(k|g[iu])$/, "$1") : word);

/** Overture'dan gelen işletmeler OpenStreetMap'teki mekânları tamamlar; türü yazmadığı için onlardan sonra gelir. */
export function searchBoth(main: Venues, more: Venues | null, text: string, near: LatLon | null, limit: number): Place[] {
  if (!more) return main.search(text, near, limit);
  const query = plain(text).replaceAll(" ", "");
  const joined = (p: Place) => plain(p.name).replaceAll(" ", "");
  const a = main.search(text, near, limit, false);
  let b = more.search(text, near, limit, false);
  if (a.length) return [...new Set([...a.slice(0, 3), ...b.filter((p) => joined(p) === query), ...a, ...b])].slice(0, limit);
  // İşletme adlarında yazım yanlışı çok: "Altavia Dekatlon" var diye Decathlon'dan vazgeçilmez.
  const guess = b.length < 3 ? main.search(text, near, limit) : [];
  if (!b.length && !guess.length) b = more.search(text, near, limit);
  return [...new Set([...b.filter((p) => joined(p).startsWith(query)), ...guess, ...b])].slice(0, limit);
}

export class Venues {
  private names: string[];
  private folded: string[];
  /** Her mekân için aranan metin; sözcükler boşlukla başlar. */
  private text: string[];
  private kinds: string[];
  private foldedKinds: string[];
  private areas: string[];
  private lat: Float32Array;
  private lon: Float32Array;
  private area: Uint16Array;
  private kind: Uint8Array;
  private weight: Uint8Array;
  /** Semt adı -> merkezi. Aynı ad birkaç yerdeyse büyük olan: ilçe, semt, mahalle. */
  private quarters = new Map<string, LatLon>();
  /** Adlarda geçen sözcükler ve kaç kez geçtikleri; ilk yanlış yazımda kurulur. */
  private words: Map<string, number> | null = null;

  constructor(file: ArrayBuffer, places: RawIndex["places"]) {
    const { header, take } = readBinary<Header>(file);
    const n = header.count;
    this.lat = take(Float32Array, n, 4);
    this.lon = take(Float32Array, n, 4);
    this.area = take(Uint16Array, n, 2);
    this.kind = take(Uint8Array, n, 1);
    this.weight = take(Uint8Array, n, 1);
    this.names = header.names.split("\n");
    this.kinds = header.kinds;
    this.areas = header.areas;
    this.foldedKinds = this.kinds.map(plain);
    const areas = this.areas.map(plain);
    this.folded = this.names.map(plain);
    this.text = this.folded.map((name, i) => {
      // "mcdonalds" yazan "Mc Donald's"ı, "lcwaikiki" yazan "LC Waikiki"yi de bulsun.
      const words = name.split(" ");
      const joined = words.length > 1 && words.length < 4 ? ` ${words.join("")}` : "";
      return ` ${name}${joined} ${this.foldedKinds[this.kind[i]]} ${areas[this.area[i]]}${header.alts[i] ? ` ${header.alts[i]}` : ""}`;
    });
    const size = (kind: string) => (kind === "ilçe" ? 2 : kind === "semt" ? 1 : 0);
    for (const [, name, , , lat, lon] of [...places].sort((a, b) => size(a[2]) - size(b[2]))) this.quarters.set(plain(name), { lat, lon });
  }

  private row(i: number): Place {
    const [lat, lon] = [Math.round(this.lat[i] * 1e6) / 1e6, Math.round(this.lon[i] * 1e6) / 1e6];
    // Kimlik adı ve yeridir: bağlantı haftalık güncellemeden sonra da aynı mekânı açar.
    return { id: `mekan:${this.folded[i].replaceAll(" ", "-")}@${lat.toFixed(4)},${lon.toFixed(4)}`, name: this.names[i], kind: this.kinds[this.kind[i]], district: this.areas[this.area[i]], lat, lon };
  }

  /** Eşleşenlerin sırası, iyiden kötüye. */
  private find(query: string, near: LatLon | null): number[] {
    const words = query.split(" ");
    const starts = words.map((w) => ` ${stem(w)}`);
    const whole = words.length > 1 ? ` ${words.join("")}` : null;
    // "cevahir avm" → AVM türündeki kayıt için "cevahir"; yalnız "eczane" → boş
    const rests = this.foldedKinds.map((kind) => {
      const own = kind.split(" ").filter(Boolean);
      return words.filter((w) => !own.some((k) => k.startsWith(w) || w.startsWith(k))).join(" ");
    });
    const found: { i: number; rank: number }[] = [];
    for (let i = 0; i < this.text.length; i++) {
      const text = this.text[i];
      if (!starts.every((w) => text.includes(w)) && !(whole && text.includes(whole))) continue;
      const far = near ? away(this.lat[i], this.lon[i], near) : 0;
      const rest = rests[this.kind[i]];
      let rank: number;
      if (near && !rest) {
        // Yalnızca tür yazılmış ("eczane"): adı değil yakınlığı önemli.
        rank = 38 + this.weight[i] * 0.2 - Math.min(30, 9 * Math.log2(1 + far));
      } else {
        rank = closeness(this.folded[i], query);
        if (rest && rest !== query) rank = Math.max(rank, closeness(this.folded[i], rest) - 1);
        // Marketin yakını, üniversitenin kendisi aranır: yer büyüdükçe uzaklık önemsizleşir.
        rank += this.weight[i] - Math.min(14, 2.2 * Math.log2(1 + far)) * Math.max(0.4, 1 - this.weight[i] / 20);
      }
      found.push({ i, rank });
    }
    found.sort((a, b) => b.rank - a.rank || (this.folded[a.i] < this.folded[b.i] ? -1 : this.folded[a.i] > this.folded[b.i] ? 1 : 0));
    return found.map((f) => f.i);
  }

  /** Hiçbir adda geçmeyen sözcüklerin yerine en yakın yazılışları koyar: "starbaks" → "starbucks". */
  private guesses(query: string): string[] {
    if (!this.words) {
      this.words = new Map();
      // Bitişik yazılmış adlar ("startaksi") sözcük değildir, tahmini yanıltır.
      const glued = (i: number, w: string) => w === this.folded[i].replaceAll(" ", "") && w !== this.folded[i];
      for (const [i, text] of this.text.entries()) for (const w of text.split(" ")) if (w && !glued(i, w)) this.words.set(w, (this.words.get(w) ?? 0) + 1);
    }
    const known = [...this.words];
    let out = [""];
    let changed = false;
    const all = query.split(" ");
    for (const typed of all) {
      let options = [typed];
      const most = slips(typed, all.length === 1);
      if (most && !known.some(([w]) => w.startsWith(typed))) {
        options = known
          // İlk harf çoğu zaman doğrudur; bakılacak sözcüğü de yirmide bire indirir.
          .filter(([w]) => w[0] === typed[0] && w.length >= typed.length - most)
          .map(([w, count]) => ({ w, count, off: slipsTo(typed, w, most) }))
          .filter((x) => x.off <= most)
          .sort((a, b) => a.off - b.off || b.count - a.count)
          .slice(0, GUESSES)
          .map((x) => x.w);
        changed = true;
      }
      out = out.flatMap((head) => options.map((w) => `${head} ${w}`.trim())).slice(0, GUESSES);
    }
    return changed ? out : [];
  }

  /** `loose`: bulunamazsa harf yanlışına ve baştaki sözcüklere de bakılır. */
  search(text: string, near: LatLon | null, limit: number, loose = true): Place[] {
    const query = plain(text);
    const tight = query.replaceAll(" ", "");
    if (tight.length < 2) return [];
    // "hm", "h&m", "p&g": bu kadar kısa yazı ancak adın tamamıysa bir şey söyler.
    const short = tight.length < MIN_LENGTH;
    const out: number[] = [];
    const seen = new Map<string, number>();
    const add = (found: number[]) => {
      for (const i of found) {
        if (out.length === limit) return;
        const name = this.folded[i];
        if (out.includes(i) || (seen.get(name) ?? 0) >= SAME_NAME) continue;
        seen.set(name, (seen.get(name) ?? 0) + 1);
        out.push(i);
      }
    };
    const whole = (what: string) => this.find(what, near).filter((i) => this.folded[i].replaceAll(" ", "") === what.replaceAll(" ", ""));
    if (short) {
      add(whole(tight));
      return out.map((i) => this.row(i));
    }
    add(this.find(query, near));
    // "burger king taksim": semt adı kaydın kendi semtinde geçmese de o çevreye bakılır.
    const words = query.split(" ");
    for (let cut = 1; cut < words.length && out.length < limit; cut++) {
      for (const [what, where] of [
        [words.slice(0, -cut), words.slice(-cut)],
        [words.slice(cut), words.slice(0, cut)],
      ]) {
        const at = this.quarters.get(where.join(" "));
        if (at && what.join("").length >= MIN_LENGTH) add(this.find(what.join(" "), at).filter((i) => away(this.lat[i], this.lon[i], at) < NEARBY_KM));
      }
    }
    if (!loose) return out.map((i) => this.row(i));
    if (!out.length) for (const guess of this.guesses(query)) add(this.find(guess, near));
    // "mavi jeans": haritada yalnız "Mavi" yazıyor. Baştaki sözcükler bir adın tamamıysa odur.
    for (let cut = 1; cut < words.length && !out.length; cut++) {
      const head = words.slice(0, -cut).join(" ");
      if (head.length >= MIN_LENGTH) add(whole(head));
    }
    return out.map((i) => this.row(i));
  }

  /** `mekan:<ad>@<enlem>,<boylam>` → mekân. */
  get(id: string): Place | null {
    const [slug, where] = id.replace(/^mekan:/, "").split("@");
    const [lat, lon] = (where ?? "").split(",").map(Number);
    if (!lat || !lon) return null;
    const name = slug.replaceAll("-", " ");
    let [best, found] = [MOVED_KM, -1];
    this.folded.forEach((f, i) => {
      if (f !== name) return;
      const d = away(this.lat[i], this.lon[i], { lat, lon });
      if (d < best) [best, found] = [d, i];
    });
    return found < 0 ? null : this.row(found);
  }
}
