/** İstanbul'da güneşin yüksekliğinden gün ışığı oranı. */

const LAT = (41.01 * Math.PI) / 180;
const LON = 28.98;
const UTC_OFFSET = 3; // Türkiye yıl boyu UTC+3

const DARK = -7; // derece; güneş bunun altındayken tam gece
const BRIGHT = 4; // bunun üstünde tam gündüz

export interface Sun {
  /** Ufuktan yükseklik, derece. */
  altitude: number;
  /** Kuzeyden saat yönünde, derece. */
  azimuth: number;
}

/** @param t gün başından itibaren saniye (İstanbul saati) */
export function sunAt(t: number, date: Date = new Date()): Sun {
  const yearStart = Date.UTC(date.getFullYear(), 0, 0);
  const day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - yearStart) / 864e5);
  const g = (2 * Math.PI * (day - 81)) / 365;
  const equation = 9.87 * Math.sin(2 * g) - 7.53 * Math.cos(g) - 1.5 * Math.sin(g); // dakika
  const declination = (23.45 * Math.PI * Math.sin(g)) / 180;
  const solarHour = t / 3600 - UTC_OFFSET + LON / 15 + equation / 60;
  const angle = ((solarHour - 12) * 15 * Math.PI) / 180;
  const height = Math.asin(
    Math.sin(LAT) * Math.sin(declination) + Math.cos(LAT) * Math.cos(declination) * Math.cos(angle),
  );
  const azimuth = Math.atan2(
    -Math.cos(declination) * Math.sin(angle),
    Math.sin(declination) * Math.cos(LAT) - Math.cos(declination) * Math.cos(angle) * Math.sin(LAT),
  );
  return { altitude: (height * 180) / Math.PI, azimuth: ((azimuth * 180) / Math.PI + 360) % 360 };
}

/** Haritanın gece mi gündüz mü olduğu: 0 gece, 1 gündüz. */
export function daylight(t: number, date: Date = new Date()): number {
  const smooth = (x: number) => x * x * (3 - 2 * x);
  // İki kez yumuşatmak gri ara tonda geçen süreyi kısaltır.
  return smooth(smooth(Math.min(1, Math.max(0, (sunAt(t, date).altitude - DARK) / (BRIGHT - DARK)))));
}
