/** Simge yapılar: aramada, haritada ve şehir turunda aynı liste kullanılır. Yerler OpenStreetMap'ten. */
import type { Place } from "../types";

export interface Landmark {
  id: string;
  name: string;
  district: string;
  /** Yapım yılı; kesin değilse 0. */
  year: number;
  lat: number;
  lon: number;
  /** Yükseklik, metre. Uzakta yapı büyütülerek bu boya göre ölçeklenir. */
  height: number;
  /** Bu zumdan sonra görünür: tarihi yarımadada hepsi birden üst üste binmesin. */
  from: number;
  /** Köprü gibi boyu haritaya oturması gereken yapılar büyütülmez. */
  fixed?: boolean;
  /** Bu yarıçaptaki kutu binalar çizilmez; yerine kendi modeli durur. */
  clear?: number;
}

export const LANDMARKS: Landmark[] = [
  { id: "galata-kulesi", name: "Galata Kulesi", district: "Beyoğlu", year: 1348, lat: 41.025634, lon: 28.974213, height: 63, from: 9.5, clear: 13 },
  { id: "kiz-kulesi", name: "Kız Kulesi", district: "Üsküdar", year: 0, lat: 41.021059, lon: 29.00409, height: 34, from: 9.5, clear: 40 },
  { id: "ayasofya", name: "Ayasofya", district: "Fatih", year: 537, lat: 41.008563, lon: 28.980043, height: 72, from: 12.4, clear: 78 },
  { id: "sultanahmet-camii", name: "Sultanahmet Camii", district: "Fatih", year: 1617, lat: 41.005255, lon: 28.976877, height: 64, from: 9.5, clear: 78 },
  { id: "suleymaniye", name: "Süleymaniye Camii", district: "Fatih", year: 1557, lat: 41.01606, lon: 28.96404, height: 76, from: 12.4, clear: 72 },
  { id: "topkapi", name: "Topkapı Sarayı", district: "Fatih", year: 1478, lat: 41.012458, lon: 28.983341, height: 42, from: 13.1, clear: 34 },
  { id: "beyazit-kulesi", name: "Beyazıt Kulesi", district: "Fatih", year: 1828, lat: 41.012787, lon: 28.964896, height: 85, from: 13.4, clear: 14 },
  { id: "bozdogan-kemeri", name: "Bozdoğan Kemeri", district: "Fatih", year: 368, lat: 41.016177, lon: 28.955191, height: 29, from: 12.6, fixed: true },
  { id: "galata-koprusu", name: "Galata Köprüsü", district: "Fatih", year: 1994, lat: 41.020052, lon: 28.973183, height: 14, from: 12.6, fixed: true },
  { id: "halic-koprusu", name: "Haliç Metro Köprüsü", district: "Beyoğlu", year: 2014, lat: 41.022779, lon: 28.966757, height: 65, from: 12.6, fixed: true },
  { id: "cumhuriyet-aniti", name: "Cumhuriyet Anıtı", district: "Beyoğlu", year: 1928, lat: 41.036999, lon: 28.985118, height: 11, from: 13.6, clear: 10 },
  { id: "dolmabahce", name: "Dolmabahçe Sarayı", district: "Beşiktaş", year: 1856, lat: 41.03913, lon: 29.000546, height: 36, from: 13, clear: 150 },
  { id: "tupras-stadyumu", name: "Tüpraş Stadyumu", district: "Beşiktaş", year: 2016, lat: 41.039458, lon: 28.994607, height: 34, from: 12.8, clear: 135 },
  { id: "ortakoy-camii", name: "Ortaköy Camii", district: "Beşiktaş", year: 1856, lat: 41.047311, lon: 29.026789, height: 42, from: 12.4, clear: 26 },
  { id: "bogazici-koprusu", name: "15 Temmuz Şehitler Köprüsü", district: "Beşiktaş", year: 1973, lat: 41.045487, lon: 29.034239, height: 165, from: 9, fixed: true },
  { id: "rumeli-hisari", name: "Rumeli Hisarı", district: "Sarıyer", year: 1452, lat: 41.084874, lon: 29.05607, height: 30, from: 12.2, clear: 110 },
  { id: "fsm-koprusu", name: "Fatih Sultan Mehmet Köprüsü", district: "Sarıyer", year: 1988, lat: 41.091297, lon: 29.0614, height: 165, from: 9, fixed: true },
  { id: "yss-koprusu", name: "Yavuz Sultan Selim Köprüsü", district: "Sarıyer", year: 2016, lat: 41.203095, lon: 29.11174, height: 322, from: 9, fixed: true },
  { id: "sapphire", name: "İstanbul Sapphire", district: "Kâğıthane", year: 2011, lat: 41.084953, lon: 29.005812, height: 261, from: 12.2, clear: 45 },
  { id: "rams-park", name: "RAMS Park", district: "Sarıyer", year: 2011, lat: 41.103378, lon: 28.990951, height: 51, from: 11.8, clear: 135 },
  { id: "camlica-kulesi", name: "Çamlıca Kulesi", district: "Üsküdar", year: 2021, lat: 41.016372, lon: 29.065541, height: 369, from: 9.5, clear: 44 },
  { id: "camlica-camii", name: "Büyük Çamlıca Camii", district: "Üsküdar", year: 2019, lat: 41.034147, lon: 29.070519, height: 107, from: 11.6, clear: 95 },
  { id: "haydarpasa", name: "Haydarpaşa Garı", district: "Kadıköy", year: 1909, lat: 40.996197, lon: 29.01884, height: 46, from: 12, clear: 62 },
  { id: "saracoglu", name: "Şükrü Saracoğlu Stadyumu", district: "Kadıköy", year: 1908, lat: 40.987632, lon: 29.036943, height: 40, from: 12, clear: 125 },
  { id: "yerebatan", name: "Yerebatan Sarnıcı", district: "Fatih", year: 532, lat: 41.008479, lon: 28.978383, height: 14, from: 14, clear: 16 },
  { id: "kapalicarsi", name: "Kapalıçarşı", district: "Fatih", year: 1461, lat: 41.010967, lon: 28.968253, height: 16, from: 13, clear: 118 },
  { id: "misir-carsisi", name: "Mısır Çarşısı", district: "Fatih", year: 1664, lat: 41.016463, lon: 28.971098, height: 18, from: 13.7, clear: 66 },
  { id: "gulhane", name: "Gülhane Parkı", district: "Fatih", year: 1912, lat: 41.0127, lon: 28.9801, height: 12, from: 14, clear: 12 },
  { id: "arkeoloji", name: "İstanbul Arkeoloji Müzeleri", district: "Fatih", year: 1891, lat: 41.011643, lon: 28.981372, height: 18, from: 14, clear: 42 },
  { id: "dikilitas", name: "Dikilitaş", district: "Fatih", year: 390, lat: 41.005928, lon: 28.9754, height: 26, from: 13.9, clear: 8 },
  { id: "kariye", name: "Kariye Camii", district: "Fatih", year: 0, lat: 41.031213, lon: 28.939039, height: 24, from: 13, clear: 24 },
  { id: "yedikule", name: "Yedikule Hisarı", district: "Fatih", year: 1458, lat: 40.99304, lon: 28.923209, height: 26, from: 12.4, clear: 90 },
  { id: "yeni-cami", name: "Yeni Cami", district: "Fatih", year: 1665, lat: 41.01695, lon: 28.97208, height: 52, from: 13.7, clear: 46 },
  { id: "rustem-pasa", name: "Rüstem Paşa Camii", district: "Fatih", year: 1563, lat: 41.01768, lon: 28.968718, height: 34, from: 14.3, clear: 20 },
  { id: "kucuk-ayasofya", name: "Küçük Ayasofya Camii", district: "Fatih", year: 536, lat: 41.002743, lon: 28.972201, height: 30, from: 14, clear: 22 },
  { id: "sirkeci", name: "Sirkeci Garı", district: "Fatih", year: 1890, lat: 41.01505, lon: 28.97705, height: 22, from: 14, clear: 44 },
  { id: "balat", name: "Balat", district: "Fatih", year: 0, lat: 41.0301, lon: 28.9487, height: 16, from: 13.5, clear: 26 },
  { id: "fener-lisesi", name: "Fener Rum Lisesi", district: "Fatih", year: 1881, lat: 41.029216, lon: 28.949329, height: 38, from: 13.5, clear: 36 },
  { id: "demir-kilise", name: "Demir Kilise", district: "Fatih", year: 1898, lat: 41.031778, lon: 28.949686, height: 40, from: 13.8, clear: 18 },
  { id: "pierre-loti", name: "Pierre Loti Tepesi", district: "Eyüpsultan", year: 0, lat: 41.053708, lon: 28.933537, height: 12, from: 13, clear: 14 },
  { id: "eyupsultan", name: "Eyüp Sultan Camii", district: "Eyüpsultan", year: 1800, lat: 41.048014, lon: 28.93374, height: 46, from: 12.6, clear: 44 },
  { id: "miniaturk", name: "Miniatürk", district: "Beyoğlu", year: 2003, lat: 41.059862, lon: 28.948761, height: 14, from: 13, clear: 66 },
  { id: "koc-muzesi", name: "Rahmi M. Koç Müzesi", district: "Beyoğlu", year: 1994, lat: 41.042076, lon: 28.948478, height: 30, from: 13, clear: 44 },
  { id: "istiklal", name: "İstiklal Caddesi", district: "Beyoğlu", year: 0, lat: 41.0341, lon: 28.9779, height: 10, from: 13.7 },
  { id: "pera", name: "Pera Müzesi", district: "Beyoğlu", year: 2005, lat: 41.031804, lon: 28.975204, height: 24, from: 14.3, clear: 17 },
  { id: "st-antuan", name: "Sent Antuan Kilisesi", district: "Beyoğlu", year: 1912, lat: 41.032272, lon: 28.977116, height: 42, from: 14, clear: 26 },
  { id: "istanbul-modern", name: "İstanbul Modern", district: "Beyoğlu", year: 2004, lat: 41.025911, lon: 28.982812, height: 20, from: 13.8, clear: 42 },
  { id: "ciragan", name: "Çırağan Sarayı", district: "Beşiktaş", year: 1867, lat: 41.043466, lon: 29.01531, height: 26, from: 13.4, clear: 66 },
  { id: "yildiz", name: "Yıldız Parkı", district: "Beşiktaş", year: 0, lat: 41.048307, lon: 29.016889, height: 18, from: 13.4, clear: 18 },
  { id: "deniz-muzesi", name: "İstanbul Deniz Müzesi", district: "Beşiktaş", year: 1897, lat: 41.041069, lon: 29.005676, height: 20, from: 14, clear: 48 },
  { id: "emirgan", name: "Emirgan Korusu", district: "Sarıyer", year: 0, lat: 41.108997, lon: 29.052819, height: 18, from: 12.4, clear: 14 },
  { id: "sabanci", name: "Sakıp Sabancı Müzesi", district: "Sarıyer", year: 2002, lat: 41.106019, lon: 29.055629, height: 18, from: 13.4, clear: 22 },
  { id: "rumeli-feneri", name: "Rumeli Feneri", district: "Sarıyer", year: 1856, lat: 41.234222, lon: 29.112145, height: 32, from: 10.8, clear: 14 },
  { id: "arboretum", name: "Atatürk Arboretumu", district: "Sarıyer", year: 1982, lat: 41.177013, lon: 28.982479, height: 16, from: 11.4 },
  { id: "yoros", name: "Yoros Kalesi", district: "Beykoz", year: 0, lat: 41.178587, lon: 29.09481, height: 28, from: 11.2, clear: 56 },
  { id: "beylerbeyi", name: "Beylerbeyi Sarayı", district: "Üsküdar", year: 1865, lat: 41.042718, lon: 29.040036, height: 24, from: 13, clear: 44 },
  { id: "kucuksu", name: "Küçüksu Kasrı", district: "Beykoz", year: 1857, lat: 41.078407, lon: 29.064853, height: 20, from: 13.4, clear: 22 },
  { id: "anadolu-hisari", name: "Anadolu Hisarı", district: "Beykoz", year: 1395, lat: 41.082092, lon: 29.067019, height: 24, from: 13, clear: 24 },
  { id: "kuzguncuk", name: "Kuzguncuk", district: "Üsküdar", year: 0, lat: 41.0361, lon: 29.0305, height: 14, from: 13.4, clear: 24 },
  { id: "camlica-tepesi", name: "Çamlıca Tepesi", district: "Üsküdar", year: 0, lat: 41.026756, lon: 29.067676, height: 14, from: 13.2 },
  { id: "moda-iskelesi", name: "Moda İskelesi", district: "Kadıköy", year: 1917, lat: 40.97899, lon: 29.025104, height: 14, from: 12.8, clear: 14 },
  { id: "sureyya", name: "Süreyya Operası", district: "Kadıköy", year: 1927, lat: 40.988022, lon: 29.029027, height: 22, from: 14, clear: 24 },
  { id: "boga", name: "Boğa Heykeli", district: "Kadıköy", year: 1864, lat: 40.990491, lon: 29.029207, height: 6, from: 13.7, clear: 6 },
  { id: "fenerbahce-feneri", name: "Fenerbahçe Parkı", district: "Kadıköy", year: 0, lat: 40.96814, lon: 29.032004, height: 28, from: 12.4, clear: 8 },
  { id: "hidiv", name: "Hıdiv Kasrı", district: "Beykoz", year: 1907, lat: 41.104346, lon: 29.073915, height: 34, from: 12.4, clear: 38 },
  { id: "buyukada", name: "Büyükada", district: "Adalar", year: 0, lat: 40.8744, lon: 29.1284, height: 20, from: 10.6, clear: 30 },
  { id: "aya-yorgi", name: "Aya Yorgi", district: "Adalar", year: 0, lat: 40.848845, lon: 29.118832, height: 20, from: 11.8, clear: 14 },
  { id: "heybeliada", name: "Heybeliada", district: "Adalar", year: 0, lat: 40.882102, lon: 29.094816, height: 26, from: 11.2, clear: 42 },
  { id: "panorama", name: "Panorama 1453", district: "Zeytinburnu", year: 2009, lat: 41.018155, lon: 28.92041, height: 24, from: 12.8, clear: 34 },
  { id: "akvaryum", name: "İstanbul Akvaryum", district: "Bakırköy", year: 2011, lat: 40.964217, lon: 28.800044, height: 24, from: 11.4, clear: 80 },
  { id: "sile-feneri", name: "Şile Feneri", district: "Şile", year: 1859, lat: 41.177876, lon: 29.61651, height: 24, from: 9.5, clear: 10 },
];

const PREFIX = "simge-";
export const LANDMARK_KIND = "simge yapı";
export const landmarkOf = (placeId: string) => LANDMARKS.find((l) => PREFIX + l.id === placeId);
export const placeIdOf = (l: Landmark) => PREFIX + l.id;

/** Arama ve "nereden nereye" simge yapıları da mahalleler gibi tanır. */
export const landmarkPlaces = (): Place[] =>
  LANDMARKS.map((l) => ({ id: placeIdOf(l), name: l.name, kind: LANDMARK_KIND, district: l.district, lat: l.lat, lon: l.lon }));

/** Haritaya saklanan sokak kedileri. */
export interface StreetCat {
  id: string;
  name: string;
  lat: number;
  lon: number;
  coat: "sarman" | "tekir" | "siyah" | "beyaz" | "smokin" | "alaca";
}
export const STREET_CATS: StreetCat[] = [
  { id: "galata", name: "Ceneviz", lat: 41.02535, lon: 28.97385, coat: "tekir" },
  { id: "moda", name: "Moda", lat: 40.9797, lon: 29.0247, coat: "sarman" },
  { id: "ayasofya", name: "Gli", lat: 41.0079, lon: 28.98035, coat: "tekir" },
  { id: "ortakoy", name: "Kumpir", lat: 41.04765, lon: 29.0263, coat: "alaca" },
  { id: "kizkulesi", name: "Kaptan", lat: 41.0217, lon: 29.0092, coat: "smokin" },
  { id: "taksim", name: "Tramvay", lat: 41.03655, lon: 28.98455, coat: "siyah" },
  { id: "haydarpasa", name: "Makas", lat: 40.99665, lon: 29.0202, coat: "sarman" },
  { id: "balat", name: "Cumba", lat: 41.0297, lon: 28.9484, coat: "alaca" },
  { id: "kuzguncuk", name: "Ekmek", lat: 41.0361, lon: 29.0302, coat: "beyaz" },
  { id: "hisar", name: "Surlu", lat: 41.0842, lon: 29.0552, coat: "tekir" },
  { id: "buyukada", name: "Bisiklet", lat: 40.8742, lon: 29.1286, coat: "beyaz" },
  { id: "camlica", name: "Bulut", lat: 41.0276, lon: 29.0687, coat: "smokin" },
];
