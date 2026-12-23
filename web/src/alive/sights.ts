/** Gezilecek yerler: anlatım, süre ve hazır rotalar. Yerin adı ve konumu `places.ts`'te. */
import { getLang } from "../i18n";
import { type Landmark, LANDMARKS } from "./places";

export type SightKind = "tarih" | "muze" | "manzara" | "semt" | "doga" | "carsi";

export interface Sight {
  id: string;
  kind: SightKind;
  /** Yaklaşık gezme süresi, dakika. */
  minutes: number;
  /** Girişi ücretsiz olduğu kesin yerler: camiler, parklar, sokaklar. */
  free?: boolean;
  site?: string;
  tr: string;
  en: string;
}

export const KIND_NAMES: Record<SightKind, string> = {
  tarih: "Tarih",
  muze: "Müze",
  manzara: "Manzara",
  semt: "Semt",
  doga: "Doğa",
  carsi: "Çarşı",
};

const SARAY = "https://www.millisaraylar.gov.tr";
const MUZE = "https://muze.gov.tr";

/** Sıra editör sırasıdır: ilk gelen birinin önce görmesi gerekenler başta. */
export const SIGHTS: Sight[] = [
  { id: "ayasofya", kind: "tarih", minutes: 60, tr: "537'de açıldı, yüzyıllarca dünyanın en büyük kubbelerinden birini taşıdı. Mozaikler ve hat levhaları aynı duvarda yan yana durur.", en: "Opened in 537 and for centuries carried one of the largest domes on earth. Mosaics and calligraphy share the same walls." },
  { id: "topkapi", kind: "tarih", minutes: 180, site: SARAY, tr: "Padişahların yaklaşık dört yüzyıl yaşadığı saray. Harem, hazine ve Boğaz'a bakan teraslar için bol zaman ayır.", en: "Home of the sultans for nearly four centuries. Leave time for the Harem, the treasury and the terraces over the Bosphorus." },
  { id: "galata-kulesi", kind: "manzara", minutes: 45, tr: "1348'den kalma Ceneviz kulesi. Balkonundan şehir çepeçevre görünür; gün batımında sıra uzar.", en: "A Genoese tower from 1348 with a balcony all the way round. The queue grows at sunset." },
  { id: "sultanahmet-camii", kind: "tarih", minutes: 40, free: true, tr: "Altı minaresi ve içini kaplayan binlerce mavi İznik çinisiyle tanınır. Namaz vakitlerinde ziyarete kapanır.", en: "Known for its six minarets and thousands of blue İznik tiles. Closed to visitors at prayer times." },
  { id: "kiz-kulesi", kind: "manzara", minutes: 60, tr: "Boğaz'ın ortasındaki küçük adada, efsaneleriyle ünlü kule. En güzel hâli Salacak kıyısından, güneş batarken.", en: "A legend-wrapped tower on its own islet. Best seen from the Salacak shore as the sun goes down." },
  { id: "yerebatan", kind: "tarih", minutes: 40, tr: "Yerin altında 336 sütunlu, 6. yüzyıldan kalma sarnıç. Dipte iki Medusa başı, loş ışıkta suyun içinde durur.", en: "A 6th-century cistern with 336 columns under the street. Two Medusa heads wait in the water at the far end." },
  { id: "kapalicarsi", kind: "carsi", minutes: 90, free: true, tr: "15. yüzyıldan beri açık, altmış kadar sokağı olan kapalı bir mahalle. Pazarlık âdettendir; pazar günleri kapalıdır.", en: "A covered neighbourhood of some sixty streets, trading since the 15th century. Haggle politely; closed on Sundays." },
  { id: "dolmabahce", kind: "tarih", minutes: 150, site: SARAY, tr: "Boğaz kıyısında 285 odalı saray: kristal merdiven, dev avizeler ve Atatürk'ün son günlerini geçirdiği oda.", en: "A 285-room palace on the water: crystal staircase, giant chandeliers and the room where Atatürk spent his last days." },
  { id: "suleymaniye", kind: "tarih", minutes: 50, free: true, tr: "Mimar Sinan'ın 'kalfalık eserim' dediği cami. Arka avlusundan Haliç ve Galata ayaklarının altında.", en: "Sinan called it the work of his journeyman years. The rear terrace has the Golden Horn at its feet." },
  { id: "istiklal", kind: "semt", minutes: 90, free: true, tr: "Taksim'den Tünel'e uzanan yaya caddesi: kırmızı nostaljik tramvay, pasajlar, sinemalar, ara sokaklarda meyhaneler.", en: "The pedestrian spine from Taksim to Tünel: a red heritage tram, arcades, cinemas and taverns down the side streets." },
  { id: "ortakoy-camii", kind: "manzara", minutes: 45, free: true, tr: "Köprünün hemen altında, suyun kıyısında küçük barok cami. Meydanda kumpir ve el işi tezgâhları.", en: "A small baroque mosque right on the water beneath the bridge. Stuffed potatoes and craft stalls fill the square." },
  { id: "buyukada", kind: "semt", minutes: 240, free: true, tr: "Arabasız sokaklar, ahşap köşkler, bisiklet ve çam kokusu. Vapur yolculuğu gezinin yarısı.", en: "Car-free lanes, wooden mansions, bicycles and pine. The ferry ride is half the trip." },
  { id: "balat", kind: "semt", minutes: 90, free: true, tr: "Renkli cumbalı evler, merdivenli sokaklar, eskiciler ve kahveciler. En iyisi haritayı kapatıp kaybolmak.", en: "Colourful bay-windowed houses, stepped lanes, antique shops and coffee. Best explored by getting lost." },
  { id: "misir-carsisi", kind: "carsi", minutes: 40, free: true, tr: "Baharat, lokum ve kuruyemiş kokan L biçimli çarşı. Çevresindeki sokaklar da en az içi kadar renkli.", en: "An L-shaped bazaar that smells of spice and Turkish delight. The streets around it are just as lively." },
  { id: "galata-koprusu", kind: "manzara", minutes: 25, free: true, tr: "Üstünde oltalar, altında lokantalar. İki yakayı yürüyerek geçmek on dakika sürer, manzarası bir ömür.", en: "Fishing rods above, restaurants below. Ten minutes on foot between two shores, and a view you will remember." },
  { id: "rumeli-hisari", kind: "tarih", minutes: 75, tr: "Fatih'in 1452'de birkaç ayda yaptırdığı hisar. Burçlarından Boğaz'ın en dar yeri görünür.", en: "Built in a few months in 1452 at the narrowest point of the Bosphorus. Climb the walls for the view." },
  { id: "pierre-loti", kind: "manzara", minutes: 60, free: true, tr: "Haliç'e bakan en ünlü çay bahçesi. Teleferikle çık, servilerin arasından yürüyerek in.", en: "The best-known tea garden above the Golden Horn. Ride the cable car up and walk down through the cypresses." },
  { id: "camlica-tepesi", kind: "manzara", minutes: 60, free: true, tr: "Çay bahçesi, çamlar ve iki kıtayı birden gören bir teras. Hava açıkken Adalar da görünür.", en: "Tea, pines and a terrace that takes in two continents. On clear days you can see the islands." },
  { id: "kariye", kind: "tarih", minutes: 45, site: MUZE, tr: "Bizans mozaik ve fresklerinin en iyi korunduğu yapılardan. Küçük ama bakacak çok şey var.", en: "Some of the best-preserved Byzantine mosaics and frescoes anywhere. Small, but there is a lot to look at." },
  { id: "arkeoloji", kind: "muze", minutes: 120, site: MUZE, tr: "İskender Lahdi burada. Üç bina, heykel dolu bir avlu ve 15. yüzyıldan Çinili Köşk.", en: "Home of the Alexander Sarcophagus: three buildings, a garden of statues and the 15th-century Tiled Pavilion." },
  { id: "kuzguncuk", kind: "semt", minutes: 75, free: true, tr: "Ahşap evler, küçük dükkânlar ve bir mahalle bostanı. Cami, kilise ve sinagog birkaç adım arayla.", en: "Timber houses, small shops and a community garden. Mosque, church and synagogue stand steps apart." },
  { id: "moda-iskelesi", kind: "manzara", minutes: 60, free: true, tr: "Moda sahilinin ucunda 1917'den kalma iskele; bugün kütüphane ve kafe. Çimlere uzanıp gün batımını bekle.", en: "A 1917 ferry pier turned library and café at the tip of the Moda shore. Find a spot on the grass for sunset." },
  { id: "boga", kind: "semt", minutes: 90, free: true, tr: "Kadıköy'ün buluşma noktası. Balık pazarı, plakçılar, kahveciler ve Moda tramvayı buradan başlar.", en: "Where everyone in Kadıköy meets. The fish market, record shops, cafés and the Moda tram all start here." },
  { id: "emirgan", kind: "doga", minutes: 90, free: true, tr: "Nisanda lalelerin şehri. Sarı, Pembe ve Beyaz Köşk, gölet ve Boğaz'a bakan geniş çimenler.", en: "The city of tulips in April. Yellow, Pink and White pavilions, a pond and wide lawns above the Bosphorus." },
  { id: "istanbul-modern", kind: "muze", minutes: 100, site: "https://www.istanbulmodern.org", tr: "Türkiye'nin ilk modern sanat müzesi, Karaköy kıyısındaki yeni binasında. Terasından Boğaz görünür.", en: "Turkey's first museum of modern art, in its new building on the Karaköy waterfront. The roof looks over the Bosphorus." },
  { id: "eyupsultan", kind: "tarih", minutes: 45, free: true, tr: "Şehrin en çok ziyaret edilen türbesi ve camisi. Avlusundaki çınar ve çiniler için yavaş gez; cumaları kalabalıktır.", en: "The most visited shrine and mosque in the city. Take the courtyard slowly; Fridays are busy." },
  { id: "camlica-camii", kind: "tarih", minutes: 60, free: true, tr: "Altı minaresiyle şehrin her yerinden görünen yeni cami. Avlusu geniş bir manzara terası gibi.", en: "The new six-minaret mosque visible from everywhere. Its courtyard works as a wide viewing terrace." },
  { id: "camlica-kulesi", kind: "manzara", minutes: 75, tr: "369 metrelik yayın kulesi. Seyir katlarından Boğaz, Adalar ve Karadeniz yönü tek bakışta.", en: "A 369-metre broadcast tower. The decks take in the Bosphorus, the islands and the way to the Black Sea." },
  { id: "beylerbeyi", kind: "tarih", minutes: 75, site: SARAY, tr: "Köprünün dibinde, padişahların yazlık sarayı. Denizin üstündeki iki küçük köşke dikkat et.", en: "The sultans' summer palace at the foot of the bridge. Look for the two little pavilions over the water." },
  { id: "yildiz", kind: "doga", minutes: 90, free: true, tr: "Boğaz'a inen yamaçta koru, göletler ve köşkler. Şehrin ortasında ama şehri duymazsın.", en: "Woods, ponds and pavilions on a slope down to the Bosphorus. In the middle of the city, yet you cannot hear it." },
  { id: "dikilitas", kind: "tarih", minutes: 25, free: true, tr: "Eski hipodromun ortasında, Mısır'dan getirilen yaklaşık 3.500 yıllık taş. Yılanlı Sütun ve Alman Çeşmesi yanı başında.", en: "An Egyptian obelisk about 3,500 years old in the middle of the old hippodrome, beside the Serpent Column." },
  { id: "gulhane", kind: "doga", minutes: 45, free: true, tr: "Sarayın eski dış bahçesi. Baharda lale, yazın çınar gölgesi; ucunda Boğaz manzaralı çay bahçesi.", en: "Once the palace's outer garden. Tulips in spring, plane-tree shade in summer and tea with a view at the far end." },
  { id: "koc-muzesi", kind: "muze", minutes: 120, site: "https://www.rmk-museum.org.tr", tr: "Haliç kıyısında trenler, klasik otomobiller, uçaklar ve içine girilen bir denizaltı. Çocuklar çıkmak istemez.", en: "Trains, classic cars, planes and a submarine you can enter, on the Golden Horn. Children refuse to leave." },
  { id: "demir-kilise", kind: "tarih", minutes: 25, tr: "Demir parçaları Viyana'da dökülüp gemiyle getirilen Bulgar kilisesi. Dıştan taş sanırsın, tıklat: metal.", en: "A Bulgarian church cast in iron in Vienna and shipped here in pieces. It looks like stone until you knock." },
  { id: "fener-lisesi", kind: "tarih", minutes: 20, tr: "Haliç'e tepeden bakan kırmızı tuğlalı okul; masal şatosu gibi. İçi gezilmez, yokuşu çıkmaya değer.", en: "A red-brick school above the Golden Horn that looks like a fairy-tale castle. Not open inside, worth the climb." },
  { id: "st-antuan", kind: "tarih", minutes: 20, free: true, tr: "Şehrin en büyük Katolik kilisesi. İstiklal'in kalabalığından bir adımda sessiz bir avluya girersin.", en: "The largest Catholic church in the city. One step takes you from the crowds of İstiklal into a quiet courtyard." },
  { id: "pera", kind: "muze", minutes: 80, site: "https://www.peramuzesi.org.tr", tr: "Kaplumbağa Terbiyecisi'nin evi. Oryantalist resim koleksiyonu ve güçlü süreli sergiler.", en: "Home of The Tortoise Trainer, with an Orientalist collection and strong temporary shows." },
  { id: "anadolu-hisari", kind: "tarih", minutes: 40, free: true, tr: "Boğaz'ın en eski Türk kalesi. Göksu Deresi'ndeki sandallara bakan bir çay molası şart.", en: "The oldest Turkish fortress on the Bosphorus. Have tea by the rowing boats on Göksu creek." },
  { id: "kucuksu", kind: "tarih", minutes: 45, site: SARAY, tr: "Padişahların dinlenmeye geldiği, oymalı bir biblo gibi duran küçük kasır.", en: "A carved little jewel box where the sultans came to rest." },
  { id: "hidiv", kind: "doga", minutes: 75, free: true, tr: "Koru içinde 1907'den art nouveau köşk; kulesi, gül bahçesi ve uzun yürüyüş yolu.", en: "A 1907 art nouveau mansion in the woods, with a tower, a rose garden and a long walking loop." },
  { id: "rustem-pasa", kind: "tarih", minutes: 25, free: true, tr: "Dükkânların üstüne kurulu küçük bir Sinan camisi. Çinileri şehrin en güzelleri arasında sayılır.", en: "A small Sinan mosque built above shops. Its tiles are among the finest in the city." },
  { id: "yeni-cami", kind: "tarih", minutes: 25, free: true, tr: "Eminönü'nün basamaklı büyük camisi; yapımı 1597'de başladı, 1665'te bitti. Güvercinler dâhil.", en: "The great stepped mosque of Eminönü, begun in 1597 and finished in 1665. Pigeons included." },
  { id: "kucuk-ayasofya", kind: "tarih", minutes: 25, free: true, tr: "Ayasofya'dan birkaç yıl önce yapıldı. Kalabalıktan uzak avlusunda çay içilir.", en: "Built a few years before Hagia Sophia. Have tea in the courtyard, away from the crowds." },
  { id: "sirkeci", kind: "tarih", minutes: 25, free: true, tr: "Orient Express'in son durağı. Vitrayları yerinde; içinde küçük bir demiryolu müzesi var.", en: "The last stop of the Orient Express. The stained glass is still there, and so is a tiny railway museum." },
  { id: "deniz-muzesi", kind: "muze", minutes: 75, site: "https://denizmuzesi.dzkk.tsk.tr", tr: "Altın yaldızlı saltanat kayıkları tek salonda. Beşiktaş iskelesine birkaç adım.", en: "Gilded imperial barges in one great hall, a few steps from Beşiktaş pier." },
  { id: "sabanci", kind: "muze", minutes: 90, site: "https://www.sakipsabancimuzesi.org", tr: "Boğaz'a bakan Atlı Köşk'te hat koleksiyonu ve büyük sergiler. Bahçesi başlı başına neden.", en: "Calligraphy and major exhibitions in the Horse Mansion above the Bosphorus. The garden alone is worth it." },
  { id: "heybeliada", kind: "doga", minutes: 210, free: true, tr: "Adaların en yeşili. Çam ormanı içinden yürüyüş yolu, tepede eski Ruhban Okulu.", en: "The greenest of the islands: a path through pine forest and the old seminary on the hill." },
  { id: "aya-yorgi", kind: "manzara", minutes: 90, free: true, tr: "Büyükada'nın tepesindeki manastır. Yokuşu dik; Marmara'nın bütünü ödülün.", en: "The monastery at the top of Büyükada. The climb is steep and all of the Marmara is your reward." },
  { id: "fenerbahce-feneri", kind: "doga", minutes: 60, free: true, tr: "Yarımadanın ucunda dev çamlar, küçük koylar ve eski fener. Piknik örtünü al.", en: "Giant pines, small coves and an old lighthouse at the end of the headland. Bring a picnic blanket." },
  { id: "sureyya", kind: "tarih", minutes: 30, site: "https://www.sureyyaoperasi.kadikoy.bel.tr", tr: "1927'den zarif bir salon; opera ve bale oynar. Bilet bulursan içini mutlaka gör.", en: "An elegant 1927 hall for opera and ballet. If you find a ticket, see the inside." },
  { id: "haydarpasa", kind: "tarih", minutes: 20, tr: "Denizin üstünde bir şato gibi duran 1909 garı. En iyi Kadıköy vapurundan görünür.", en: "A 1909 terminus standing on the sea like a château. Best seen from the Kadıköy ferry." },
  { id: "ciragan", kind: "tarih", minutes: 20, tr: "Mermer saray 1910'da yandı, bugün otel. Cephesini en iyi vapur güvertesinden görürsün.", en: "The marble palace burned in 1910 and is a hotel today. The façade is best from a ferry deck." },
  { id: "yedikule", kind: "tarih", minutes: 60, tr: "Bizans'ın Altın Kapı'sını içine alan yedi kuleli hisar. Surların üstünden Marmara görünür.", en: "Seven towers wrapped around the Byzantine Golden Gate. The Marmara spreads out beyond the walls." },
  { id: "bozdogan-kemeri", kind: "tarih", minutes: 15, free: true, tr: "4. yüzyıldan kalma su kemeri. Altından hâlâ ana cadde geçiyor.", en: "A 4th-century aqueduct with a main road still running underneath." },
  { id: "miniaturk", kind: "muze", minutes: 90, site: "https://miniaturk.com.tr", tr: "Türkiye'nin ünlü yapıları 1/25 ölçekte, açık havada. Bir saatte bütün ülke.", en: "Turkey's famous buildings at 1:25 scale in the open air. The whole country in an hour." },
  { id: "panorama", kind: "muze", minutes: 45, site: "https://www.panoramikmuze.com", tr: "1453 kuşatmasının tam ortasında durursun: çepeçevre tek bir dev resim.", en: "Stand in the middle of the siege of 1453, inside one giant 360-degree painting." },
  { id: "akvaryum", kind: "muze", minutes: 120, site: "https://www.istanbulakvaryum.com", tr: "Temalı bölümler, yağmur ormanı ve içinden yürünen cam tünel. Yağmurlu günün planı.", en: "Themed halls, a rainforest and a walk-through glass tunnel. Your rainy-day plan." },
  { id: "arboretum", kind: "doga", minutes: 120, site: "https://ataturkarboretumu.ogm.gov.tr", tr: "Göletleri ve yüzlerce ağaç türüyle canlı bir ağaç müzesi. Kasımda renkten renge girer.", en: "A living museum of trees with quiet ponds. In November it turns every colour." },
  { id: "yoros", kind: "manzara", minutes: 75, tr: "Boğaz'ın Karadeniz'e kavuştuğu yeri tepeden gören kale. Anadolu Kavağı'ndan yokuş yukarı yürünür.", en: "A castle over the place where the Bosphorus meets the Black Sea. Walk up from Anadolu Kavağı." },
  { id: "rumeli-feneri", kind: "manzara", minutes: 75, free: true, tr: "Şehrin en kuzey ucu: fener, kale kalıntısı, balıkçı tekneleri ve Karadeniz rüzgârı.", en: "The city's northern tip: a lighthouse, a ruined fort, fishing boats and the wind off the Black Sea." },
  { id: "sile-feneri", kind: "manzara", minutes: 60, tr: "Karadeniz kıyısında siyah beyaz çizgili fener. Altında kumsal, karşısında kaleli adacık.", en: "A black-and-white striped lighthouse on the Black Sea, with a beach below and a castle islet offshore." },
  { id: "cumhuriyet-aniti", kind: "tarih", minutes: 15, free: true, tr: "Taksim Meydanı'nın 1928'den beri kalbi. İstiklal gezisi buradan başlar.", en: "The heart of Taksim Square since 1928. Your walk down İstiklal starts here." },
];

export interface Trail {
  id: string;
  tr: string;
  en: string;
  about: { tr: string; en: string };
  stops: string[];
  color: [string, string];
}

export const TRAILS: Trail[] = [
  { id: "ilk-gun", tr: "İstanbul'da ilk gün", en: "First day in Istanbul", about: { tr: "Hiç görmediysen buradan başla", en: "Never been? Start here" }, stops: ["ayasofya", "yerebatan", "sultanahmet-camii", "dikilitas", "kapalicarsi", "suleymaniye", "misir-carsisi", "galata-koprusu", "galata-kulesi"], color: ["#e8825f", "#7a2f52"] },
  { id: "halic", tr: "Haliç'in renkleri", en: "Colours of the Golden Horn", about: { tr: "Cumbalar, tuğla ve teleferik", en: "Bay windows, brick and a cable car" }, stops: ["demir-kilise", "balat", "fener-lisesi", "kariye", "eyupsultan", "pierre-loti"], color: ["#f0c25a", "#b8533a"] },
  { id: "bogaz", tr: "Boğaz boyunca", en: "Along the Bosphorus", about: { tr: "Saraydan hisara kıyı boyu", en: "From palace to fortress by the water" }, stops: ["dolmabahce", "deniz-muzesi", "ciragan", "yildiz", "ortakoy-camii", "rumeli-hisari", "sabanci", "emirgan"], color: ["#6fb0c4", "#2b4a86"] },
  { id: "beyoglu", tr: "Beyoğlu yürüyüşü", en: "Beyoğlu on foot", about: { tr: "Taksim'den denize kadar", en: "From Taksim down to the sea" }, stops: ["cumhuriyet-aniti", "istiklal", "st-antuan", "pera", "galata-kulesi", "istanbul-modern"], color: ["#d3202e", "#4b1f45"] },
  { id: "anadolu", tr: "Karşı kıyı", en: "The other shore", about: { tr: "Kuleden kasra, sakin yaka", en: "From tower to pavilion, the calm side" }, stops: ["kiz-kulesi", "kuzguncuk", "beylerbeyi", "kucuksu", "anadolu-hisari", "hidiv"], color: ["#8fc58a", "#1f5f5b"] },
  { id: "kadikoy", tr: "Kadıköy'de bir akşamüstü", en: "An afternoon in Kadıköy", about: { tr: "Gün batımı Moda'da biter", en: "Ends with sunset in Moda" }, stops: ["haydarpasa", "boga", "sureyya", "moda-iskelesi", "fenerbahce-feneri"], color: ["#f3a25a", "#7a4a9e"] },
  { id: "adalar", tr: "Adalar kaçamağı", en: "Island escape", about: { tr: "Arabasız bir gün", en: "A day without cars" }, stops: ["heybeliada", "buyukada", "aya-yorgi"], color: ["#7dc0ae", "#2f6f9e"] },
];

const byId = new Map(LANDMARKS.map((l) => [l.id, l]));
export const spotOf = (id: string): Landmark => byId.get(id)!;
export const sightOf = (id: string) => SIGHTS.find((s) => s.id === id);
/** `kendi:ayasofya+topkapi`: kullanıcının kurduğu gezi; hazır rota gibi haritada görünür ve bağlantıyla paylaşılır. */
export const OWN = "kendi:";
const own = new Map<string, Trail>();
export function trailOf(id: string): Trail | undefined {
  if (!id.startsWith(OWN)) return TRAILS.find((t) => t.id === id);
  let made = own.get(id);
  if (!made) {
    const stops = id.slice(OWN.length).split(/[+ ]/).filter((x) => sightOf(x));
    if (!stops.length) return undefined;
    made = { id, tr: "Kendi gezin", en: "Your own tour", about: { tr: "Sıraya dizildi, aralar toplu taşımayla bağlandı", en: "Put in order and linked by public transport" }, stops, color: ["#7c5fd0", "#c4557a"] };
    own.set(id, made);
  }
  return made;
}
export const say = (x: { tr: string; en: string }) => (getLang() === "en" ? x.en : x.tr);

/** Kuş uçuşu metre; yürüyüş için yol payı eklenir. */
export function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  return Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 84000);
}
/** İki durak arası: yakınsa yürüme dakikası, uzaksa null (toplu taşıma). */
export function stroll(a: string, b: string): number | null {
  const m = metres(spotOf(a), spotOf(b)) * 1.3;
  return m > 1700 ? null : Math.max(1, Math.round(m / 75));
}
