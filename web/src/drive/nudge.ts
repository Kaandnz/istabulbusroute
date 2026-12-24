/**
 * Sürerken yola binen simge yapılar: maketler gerçeğinden biraz iri olduğu için kaldırımın dışına alınır.
 * [doğuya, kuzeye] metre; yolları ve modelleri üst üste koyup ölçerek bulundu. Haritadaki yerleri değişmez.
 */
export const NUDGE: Record<string, [number, number]> = {
  "bozdogan-kemeri": [0, -17],
  buyukada: [-23, -13],
  saracoglu: [13, 23],
  yerebatan: [-12, 7],
  "rumeli-hisari": [-17, 10],
  "rams-park": [5, 0],
  kuzguncuk: [13, -23],
  "tupras-stadyumu": [17, 10],
  "anadolu-hisari": [-5, 10],
  "rumeli-feneri": [0, 5],
  kariye: [2, -4],
  balat: [7, 4],
  "rustem-pasa": [0, -5],
  sureyya: [-6, -10],
  "fener-lisesi": [5, 0],
};
