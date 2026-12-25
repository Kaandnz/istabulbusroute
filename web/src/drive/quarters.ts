/**
 * İstanbul'un semtleri ve mimarileri. Beş tür vardır:
 *  - tas: eski şehir; dar, bitişik, cumbalı ya da demir korkuluklu
 *  - ada: Adalar; bahçe içinde alçak ahşap evler
 *  - apartman: 1950'lerden 90'lara bitişik düzen, balkonlu
 *  - yeni: site blokları, villalar, bahçe içinde apartmanlar
 *  - is: cam kuleler ve aralarındaki apartmanlar
 * Sınırlar keskin değildir: semtin kenarında iki tür birbirine karışır.
 */
export type Style = "tas" | "ada" | "apartman" | "yeni" | "is";

/** enlem, boylam, yarıçap (m) */
const PLACES: [Style, [lat: number, lon: number, r: number][]][] = [
  ["tas", [
    [41.0255, 28.974, 560], [41.033, 28.98, 820], [41.0385, 28.977, 520], [41.0235, 28.977, 420], // Galata, Cihangir, Tarlabaşı, Karaköy
    [41.031, 28.949, 720], [41.0165, 28.961, 720], [41.0055, 28.978, 820], [41.016, 28.971, 620], [41.0065, 28.964, 620], [40.9995, 28.933, 460], // Balat, Süleymaniye, Sultanahmet, Eminönü, Kumkapı, Samatya
    [41.048, 28.934, 420], [41.0475, 29.027, 320], [41.068, 29.043, 520], [41.118, 29.068, 420], [41.167, 29.057, 420], // Eyüp, Ortaköy, Arnavutköy, Yeniköy, Sarıyer
    [41.0365, 29.031, 420], [41.025, 29.016, 360], [41.044, 29.046, 360], [41.05, 29.053, 420], [41.083, 29.067, 320], [41.0995, 29.066, 320], [40.9945, 29.029, 420], // Kuzguncuk, Üsküdar, Beylerbeyi, Çengelköy, Hisar, Kanlıca, Yeldeğirmeni
  ]],
  ["ada", [[40.862, 29.123, 3200], [40.877, 29.092, 1500], [40.8815, 29.065, 1100], [40.909, 29.049, 1100]]],
  ["is", [
    [41.08, 29.011, 750], [41.111, 29.02, 1050], [41.068, 28.996, 480], [40.996, 29.113, 950], [40.976, 29.099, 520], [41.03, 28.817, 850],
  ]],
  ["yeni", [
    [41.04, 29.2, 5200], [41.1, 28.8, 4600], [41.03, 28.67, 5200], [40.995, 28.64, 4600], [41.035, 28.78, 2600], [41.18, 28.885, 2600], [41.2, 29.03, 3200],
    [40.99, 29.125, 1900], [40.92, 29.31, 3400], [40.85, 29.33, 4200], [41, 29.23, 4200], [40.965, 29.265, 3000],
  ]],
  ["apartman", [
    [41.04, 28.91, 10500], [40.99, 29.07, 8500], [41.08, 29.03, 5200], [40.93, 29.14, 4600], [40.895, 29.19, 3600], [40.877, 29.24, 3000], [41.075, 28.245, 2500], [40.99, 28.72, 2600],
  ]],
]; // prettier-ignore

/** `space.ts`teki ile aynı metre; orası Three.js'e bağlı parçalar da taşır. */
const LAT = (41.04 * Math.PI) / 180;
const AROUND = 40075016.686 * Math.cos(LAT);
const north = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * AROUND) / (2 * Math.PI);
export const metres = (lat: number, lon: number): [x: number, y: number] => [((lon - 29) / 360) * AROUND, north(lat) - north(41.04)];
const CIRCLES = PLACES.map(([style, list]) => [style, list.map(([lat, lon, r]) => [...metres(lat, lon), r] as const)] as const);

/** Sahnenin metresiyle bir noktanın semti. `edge`: 0..1, aynı sokakta birlikte değişen rastlantı; kenarı yumuşatır. */
export function styleAt(x: number, y: number, edge = 0.5): Style {
  for (const [style, list] of CIRCLES) for (const [cx, cy, r] of list) if (Math.hypot(x - cx, y - cy) < r * (0.9 + 0.2 * edge)) return style;
  return "yeni";
}
/** Boş yerin hâli: bahçe payı ve taş döşeme payı. */
export const GROUND: Record<Style, [garden: number, town: number]> = { tas: [0, 1], ada: [0.9, 0.2], apartman: [0.12, 0.85], is: [0.35, 0.6], yeni: [1, 0] };
