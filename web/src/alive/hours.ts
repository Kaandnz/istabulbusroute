/**
 * Yerlerin haftalık kapalı günleri. Yalnızca yerin kendi resmî sayfasında yazanlar var; orada bulunamayan
 * yer listede yoktur ve uygulama onun için bir şey söylemez. Bayram ve özel gün kapanışları burada tutulmaz.
 */
export interface Hours {
  /** Kapalı günler; 0 pazar, 1 pazartesi... Boşsa her gün açık. */
  closed: number[];
  from: string;
}
/** Sayfalara bakılan gün. */
export const CHECKED = "2026-12-23";

const SARAY = "https://www.millisaraylar.gov.tr/Lokasyon";
const MUZE = "https://muze.gov.tr/muze-detay?DistId=MRK&SectionId=";
export const HOURS: Record<string, Hours> = {
  topkapi: { closed: [2], from: `${SARAY}/2/Topkapi-Sarayi` },
  dolmabahce: { closed: [1], from: `${SARAY}/3/Dolmabahce-Sarayi` },
  beylerbeyi: { closed: [1], from: `${SARAY}/4/Beylerbeyi-Sarayi` },
  kucuksu: { closed: [1], from: `${SARAY}/8/Kucuksu-Kasri` },
  arkeoloji: { closed: [], from: "https://muze.gov.tr/muze-detay?SectionId=IAR01&DistId=IAR" },
  "galata-kulesi": { closed: [], from: `${MUZE}GLT04` },
  "kiz-kulesi": { closed: [], from: `${MUZE}KZK02` },
  "rumeli-hisari": { closed: [1], from: `${MUZE}HIS01` },
  yerebatan: { closed: [], from: "https://yerebatan.com/yerebatan/ziyaret-bilgileri/" },
  "istanbul-modern": { closed: [1], from: "https://www.istanbulmodern.org/en/visit/museum" },
  pera: { closed: [1], from: "https://www.peramuzesi.org.tr/ziyaret" },
  sabanci: { closed: [1], from: "https://sakipsabancimuzesi.org/ziyaret" },
  "koc-muzesi": { closed: [1], from: "https://rmk-museum.org.tr/istanbul/en/visit-us/hours-and-prices" },
  "deniz-muzesi": { closed: [1], from: "https://denizmuzesi.dzkk.tsk.tr/tr/saatler-ve-uecretler" },
  panorama: { closed: [1], from: "https://kultur.istanbul/panorama-1453-muzesi/" },
  akvaryum: { closed: [], from: "https://www.istanbulakvaryum.com/ziyaretinizi-planlayin/ziyaret-saatleri" },
  arboretum: { closed: [1], from: "https://ataturkarboretumu.ogm.gov.tr/" },
  "misir-carsisi": { closed: [], from: "https://www.misircarsisi.org.tr/en/contact/" },
};
