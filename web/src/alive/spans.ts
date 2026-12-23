/** Yapıların yönü ve köprülerin ölçüleri; Three.js gerektirmez, harita da kullanır. */

/** Yapının doğudan başlayan yönü, derece. */
export const TURN: Record<string, number> = {
  ayasofya: -33,
  "sultanahmet-camii": -44,
  suleymaniye: -48,
  "camlica-camii": -62,
  "ortakoy-camii": -16,
  "bozdogan-kemeri": 144.6,
  "galata-koprusu": 67,
  "halic-koprusu": 53.8,
  "bogazici-koprusu": -52,
  "fsm-koprusu": 3.5,
  "yss-koprusu": 149.4,
  dolmabahce: 32.6,
  haydarpasa: -42,
  "kiz-kulesi": -34,
  "tupras-stadyumu": -44,
  "rams-park": 0,
  saracoglu: -8,
  topkapi: 20,
  kapalicarsi: 8,
  arkeoloji: 118,
  kariye: -30,
  yedikule: 20,
  "yeni-cami": -42,
  "rustem-pasa": -48,
  "kucuk-ayasofya": -38,
  sirkeci: 12,
  "misir-carsisi": 62,
  eyupsultan: -45,
  "demir-kilise": -20,
  "st-antuan": 150,
  ciragan: 33,
  beylerbeyi: 215,
  kucuksu: 250,
  sureyya: -62,
  istiklal: 52,
  balat: -28,
  "fener-lisesi": 40,
  kuzguncuk: 62,
  hidiv: 30,
  sabanci: 78,
  "deniz-muzesi": 38,
  "istanbul-modern": 38,
  "koc-muzesi": 10,
  buyukada: 165,
  heybeliada: 20,
  akvaryum: 10,
  pera: 60,
};

/** Boğaz köprüleri: tabliye, kuleler ve ışıklanan halatlar ayrı çizilir. */
export interface Span {
  id: string;
  /** Orta açıklığın yarısı ve tabliyenin iki yana toplam yarı boyu, metre. */
  main: number;
  half: number;
  /** Tabliyenin denizden yüksekliği, kulelerin boyu, yarı genişlik. */
  deck: number;
  tower: number;
  width: number;
  /** Tabliyenin iki uçta yere indiği yol, metre. */
  ramp: number;
  /** Kule çiftleri A harfi biçiminde mi, halatlar eğik mi (YSS). */
  stayed: boolean;
}
export const SPANS: Span[] = [
  { id: "bogazici-koprusu", main: 537, half: 740, deck: 64, tower: 165, width: 17, ramp: 640, stayed: false },
  { id: "fsm-koprusu", main: 545, half: 640, deck: 64, tower: 165, width: 20, ramp: 560, stayed: false },
  { id: "yss-koprusu", main: 704, half: 1080, deck: 64, tower: 322, width: 29, ramp: 600, stayed: true },
];
