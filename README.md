<div align="center">

<img src="web/public/icon-192.png" width="88" alt="İstanbul Ulaşım simgesi">

# İstanbul Ulaşım

**Nereden, saat kaçta, ne geçiyor? İstanbul'un bütün toplu taşıması yaşayan bir 3D haritada.**

Otobüs, metrobüs, metro, tramvay, Marmaray, vapur, minibüs ve dolmuş; 74 bin mekân, 62 gezilecek yer ve bir kedi.

![Python](https://img.shields.io/badge/Python-3.14-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-0.188-000000?logo=threedotjs&logoColor=white)
![MapLibre](https://img.shields.io/badge/MapLibre-6-396CB2)
![PWA](https://img.shields.io/badge/PWA-telefona%20yüklenir-5A0FC8?logo=pwa&logoColor=white)

<img src="docs/media/yolculuk.webp" width="900" alt="Kart okutuluyor, kedi Kadıköy iskelesine yürüyor, vapura biniyor ve gün batımında Eminönü'ne geçiyor">

[**▶ 54 saniyelik tanıtım videosu**](docs/media/tanitim.mp4)

</div>

---

## İçindekiler

- [Rakamlarla](#rakamlarla)
- [Neler yapabiliyor?](#neler-yapabiliyor)
  - [Yol tarifi](#yol-tarifi) · [Yolculuğu izle](#yolculuğu-izle) · [Hatlar ve duraklar](#hatlar-ve-duraklar) · [Mekân arama](#mekân-arama)
  - [1 saatte nereye?](#1-saatte-nerelere-gidebilirim) · [Yaşayan şehir](#yaşayan-şehir) · [Gezi](#gezi) · [Durak ekranı](#durak-ekranı) · [Kedi](#kediyle-oyna)
- [Telefonda](#telefonda)
- [Kurulum](#kurulum)
- [Nasıl çalışıyor?](#nasıl-çalışıyor)
- [Hangi tarife, ne kadar güncel?](#hangi-tarife-ne-kadar-güncel)
- [Bilmen gerekenler](#bilmen-gerekenler)
- [Gizlilik](#gizlilik)
- [API](#api)
- [Klasör yapısı](#klasör-yapısı)
- [Sırada ne var?](#sırada-ne-var)
- [Kaynaklar ve lisanslar](#kaynaklar-ve-lisanslar)
- [In English](#in-english)

## Rakamlarla

| | | | |
|:---:|:---:|:---:|:---:|
| **1.204** hat | **20.633** durak, istasyon, iskele | **427.324** sefer (hafta içi, cumartesi, pazar) | **74.491** mekân |
| **1.185** ilçe, mahalle, semt | **62** gezilecek yer, **7** hazır rota | **71** elle modellenmiş 3D yapı | **0** ücretli servis |

<details>
<summary>Hatların dağılımı</summary>

| Tür | Hat |
|---|---:|
| Otobüs | 788 |
| Minibüs | 281 |
| Vapur | 60 |
| Dolmuş | 44 |
| Metro | 12 |
| Metrobüs | 8 |
| Tramvay | 4 |
| Füniküler | 4 |
| Teleferik | 2 |
| Marmaray | 1 |

23 Aralık 2026'da kurulan veri sürümünden.
</details>

## Neler yapabiliyor?

### Yol tarifi

<img src="docs/media/yol-tarifi.webp" width="900" alt="Kadıköy'den Taksim'e yolculuk: 39 dakika, M4, Marmaray ve M2, adımlarıyla">

Gideceğin yeri yaz: mahalle, durak, AVM, hastane, kafe. Yola konumundan çıkılır.

- **En iyi yolculuk büyük kartta:** kapıdan kapıya süre, kaçta çıkacağın, kaçta varacağın, ücret ve adımlar.
- **Yetişemeyeceğin sefer gösterilmez.** Durağa yürüme süresi hesaba katılır; az kaldıysa "1 dk içinde çık" yazar.
- **En çok iki aktarma.** Aktarmada nereye yürüyeceğin ve ne kadar bekleyeceğin yazar.
- **Ücret** aktarma indirimiyle hesaplanır; tam, öğrenci ve sosyal kart seçilebilir.
- **Tercihler:** en hızlı, az yürüme, az aktarma, aktarmasız, varış saati, yalnız belli bir hat, yalnız belli araçlar.
- **Merdivensiz git:** asansörü doğrulanmış istasyonları kullanır; arızalı asansörü adımda söyler.
- **Kalabalık saat** uyarısı, hattın geçmiş biniş verisinden gelir.

### Yolculuğu izle

<img src="docs/media/kopru.webp" width="760" alt="Gece metrobüs Boğaz köprüsünden geçiyor, tavanında kedi oturuyor">

"Haritada izle" ya da "Araca bin" deyince sahne başlar:

1. Kartını okutursun, ışık yeşile döner.
2. Kedi durağa yürür, yoldaki balıkları toplar, gelen aracın tavanına zıplar.
3. Kamera kendi açı değiştirir: arkadan, yandan, yukarıdan, köprüde geniş açı. Sürükleyince sen çevirirsin.
4. Varacağın durak, hattın renginde göğe uzanan bir ışıkla uzaktan görünür.
5. Yanından geçtiğin yerler adıyla çıkar: "Sağında Haydarpaşa Garı".
6. Varınca süre, ücret ve yolda gördüklerin özetlenir.

Alttaki çubuk gerçek otobüs tabelası gibidir; bir parçasına dokununca oraya atlanır. Serbest binişte hız ve durak anonsu da vardır.

### Hatlar ve duraklar

<img src="docs/media/hat.webp" width="900" alt="500T hattı: sıradaki araç 3 dakika sonra, duraklar ve haritadaki rota">

- Hat sayfası **"durağımdan sıradaki araç kaç dakika sonra?"** cevabıyla başlar. Konumunu paylaştıysan en yakın durakla açılır, seçtiğin durağı hatırlar.
- Bütün duraklar, her birine kaç dakika kaldığı ve yoldaki araçların listede ilerleyişi.
- Yön ve güzergâh seçimi, bütün günün kalkış saatleri, saat saat **kalabalık mı?** grafiği.
- Durak sayfasında o duraktan geçecek araçlar, aktarma istasyonları ve "buradan git / buraya git".
- Metro İstanbul'un duyuruları ilgili hattın üstünde çıkar.

### Mekân arama

74 bin mekân kendi sunucunda aranır; Google ya da başka bir ücretli servis kullanılmaz. Çoğu arama 1-5 milisaniye sürer.

| Yazdığın | Bulduğu |
|---|---|
| `cevahir` | Önce AVM, sonra aynı adlı dükkânlar |
| `migros` | Sana en yakın şubeler, uzaklığıyla |
| `eczane` | Çevrendeki eczaneler |
| `burger king taksim` | Taksim çevresindeki şubeler |
| `koç üni` | Koç Üniversitesi, sonra hastanesi |
| `mc donalds`, `istinye park`, `sisli etfal` | Yazım farkına takılmadan doğrusu |

Bir mekânı açınca yakınındaki duraklar ve oradan geçen hatlar da listelenir.

### 1 saatte nerelere gidebilirim?

<img src="docs/media/erisim.webp" width="900" alt="Taksim'den bir saat içinde varılan yerler mor tonlarla boyanmış">

Bir nokta seç; 15, 30, 45 ve 60 dakikada varabildiğin yerler renklensin. Saati değiştirip aynı yerden gece ile gündüzün farkını görebilirsin.

### Yaşayan şehir

<img src="docs/media/gun.webp" width="760" alt="Zaman hızlanıyor: gece haritası gün doğumuyla aydınlanıyor, araç sayısı artıyor">

Saati sar; o anda tarifeye göre yolda olan 6 binden fazla araç haritada aksın. İstersen 24 saati video olarak kaydet.

Yakınlaşınca harita 3D şehre dönüşür: çatılı, pencereli binalar, ağaçlar, dalgalı deniz, vapurlar, trenler, köprüler. Işık ve gölge **o saatin gerçek güneşinden** hesaplanır. Bugünün havası haritaya da yağar.

| Gün batımı | Gece |
|:---:|:---:|
| <img src="docs/media/hava-gunbatimi.webp" width="440" alt="Gün batımında Tarihî Yarımada"> | <img src="docs/media/hava-gece.webp" width="440" alt="Gece Galata Köprüsü ve Beyoğlu"> |
| **Kar** | **Yağmur** |
| <img src="docs/media/hava-kar.webp" width="440" alt="Karlı Sultanahmet"> | <img src="docs/media/hava-yagmur.webp" width="440" alt="Yağmurda Galata"> |

### Gezi

<img src="docs/media/gezi.webp" width="900" alt="Sultanahmet Camii sayfası: 3D maket, kısa anlatım ve haritadaki yeri">

- **62 yer:** her birinin parmakla çevrilen 3D maketi, kısa anlatımı, ne kadar süreceği ve nasıl gidileceği.
- **7 hazır rota:** "İstanbul'da ilk gün" gibi; yürüme süreleriyle, istersen havadan izlenir.
- **Gezi pasaportu:** gördüğün yerleri damgala.

### Durak ekranı

<img src="docs/media/tabela.webp" width="760" alt="Zincirlikuyu durağının LED tabelası">

Bir durağı tam ekran LED tabelaya çevirir. Bir ekranda ya da eski bir tablette açık bırakmak için.

### Kediyle oyna

Ekranın kenarında gezen kediye dokun:

- **Hangi hat bu?** Rotaya bak, hattı bil.
- **Şehir turu:** simge yapıların üstünden uç.
- **Kedi avı:** 12 sokak kedisi şehre saklandı.

## Telefonda

<table>
<tr>
<td width="360" align="center"><img src="docs/media/telefon.webp" width="320" alt="Telefonda arama, sonuç ve yolculuk"></td>
<td>

**Harita bütün ekranı kaplar.** Açılışta tek soru vardır: *Nereye gidiyorsun?*

- Panel parmakla üç kademede çekilir: kenarda, yarıda, tam açık.
- Haritayı kaydırınca panel kendiliğinden kenara iner.
- Arama tam ekran açılır, klavyeye kadar bütün yer sonuçlarındır.
- Geri tuşu önce açık pencereyi kapatır, sayfayı değil.
- Yatay tutunca panel sola geçer.

**Uygulama gibi yüklenir.** Tarayıcının menüsünden "Ana ekrana ekle" de; tarayıcı çubuğu olmadan açılır. Son bakılan hat, durak ve harita parçaları internetsiz de çalışır.

Bütün arayüz **Türkçe ve İngilizce**dir; ekran okuyucu etiketleri ve "az hareket" tercihi desteklenir.

</td>
</tr>
</table>

| Açılış | Mekân arama | Adımlar | Hat |
|:---:|:---:|:---:|:---:|
| <img src="docs/media/tel-acilis.webp" width="210" alt="Telefon açılış ekranı"> | <img src="docs/media/tel-arama.webp" width="210" alt="Telefonda hastane araması"> | <img src="docs/media/tel-adimlar.webp" width="210" alt="Telefonda yolculuk adımları"> | <img src="docs/media/tel-hat.webp" width="210" alt="Telefonda 500T hattı"> |
| **Gezilecek yer** | **Yolda** | **Varış** | |
| <img src="docs/media/tel-yer.webp" width="210" alt="Telefonda Galata Kulesi"> | <img src="docs/media/tel-yolda.webp" width="210" alt="Telefonda aktarma yürüyüşü"> | <img src="docs/media/tel-varis.webp" width="210" alt="Telefonda varış kartı"> | |

## Kurulum

**Gerekenler:** macOS veya Linux (Windows'ta WSL), Python 3.12 veya üstü, Node.js 22 veya üstü, yaklaşık 1 GB boş yer. Hesap ya da API anahtarı gerekmez.

```bash
git clone https://github.com/Kaandnz/istabulbusroute.git
cd istabulbusroute

# 1. Sunucu
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. Arayüz
npm --prefix web ci
npm --prefix web run build

# 3. Veri: indirir, temizler, kurar
.venv/bin/python pipeline/build.py

# 4. Çalıştır
.venv/bin/uvicorn server.app:app --port 8000
```

Sonra <http://localhost:8000> adresini aç.

> [!NOTE]
> İlk kurulum yaklaşık 130 MB veri indirir. Metro İstanbul'un saatleri tek tek sorulduğu için birkaç dakika sürer; sonraki kurulumlar bir dakikadan kısadır.

<details>
<summary><b>Geliştirirken</b></summary>

```bash
.venv/bin/uvicorn server.app:app --port 8000 --reload   # bir terminalde
npm --prefix web run dev                                 # ötekinde
.venv/bin/python -m unittest discover -s tests -t .      # testler
npm --prefix web run build                               # tip kontrolü ve derleme
```

</details>

<details>
<summary><b>Veriyi güncellemek</b></summary>

Sunucu açıkken günde bir kez kaynakların değişip değişmediğine bakar. Değiştiyse indirir, yeni sürümü `data/build/` altında kurar, denetler ve yayına alır; sunucuyu yeniden başlatmak gerekmez. Hat, durak veya sefer sayısı bir anda %25'ten fazla düşerse dosya bozuk sayılır ve eski sürüm yayında kalır. Eklenen, kalkan ve güzergâhı değişen hatlar uygulamada görünür.

- Elle: `.venv/bin/python pipeline/build.py` (kaynaklar aynıysa da kurmak için `--force`)
- Kapatmak için: `OTOBUS_AUTO_UPDATE=0`
- Günlük: `data/update.log`

**Yeni açılan bir hattı beklemeden eklemek için** `pipeline/manual_lines.json` dosyasına yaz (M11 örnek): kod, renk, sıklık ve duraklar. Durak konumu için `lat`/`lon` ver ya da `as` ile İBB'nin istasyon listesindeki adını yaz.

</details>

<details>
<summary><b>İnternette yayınlamak (Firebase)</b></summary>

Arayüz, hat dizini ve sefer dosyası Firebase Hosting'de; yol tarifi ve arama Cloud Functions'ta çalışır.

```bash
npm --prefix web run build
.venv/bin/python deploy/hazirla.py                                    # deploy/out/ klasörünü kurar
firebase emulators:start --only hosting,functions --project demo-ist  # önce burada dene: localhost:5055
firebase deploy
```

Kendi projen için `.firebaserc` içindeki adı değiştir. Cloud Functions, projenin Blaze planında olmasını ister; `deploy/main.py` en çok üç kopyayla sınırlıdır. Veri, yayını yenileyince güncellenir. Paketlemek için bilgisayarda Python 3.13 gerekir.

</details>

## Nasıl çalışıyor?

```mermaid
flowchart LR
  subgraph K[Açık veri]
    A[İETT tarifesi]
    B[Metro İstanbul]
    C[Vapur, Marmaray,<br>minibüs, dolmuş]
    D[OpenStreetMap<br>yollar, semtler, mekânlar]
    E[Trafik ve biniş<br>verisi]
  end
  K --> P[pipeline/<br>temizle, yola oturt,<br>trafikle düzelt]
  P --> S[(otobus.sqlite)]
  P --> N[(network.bin<br>bütün seferler)]
  S --> API[server/<br>FastAPI]
  L[Anlık: duyuru, asansör,<br>trafik, hava] --> API
  API --> W[web/<br>React arayüzü]
  N --> W
  T[OpenFreeMap<br>harita karoları] --> W
  W --> M[MapLibre: harita]
  W --> G[deck.gl: binlerce araç]
  W --> H[Three.js: 3D şehir]
```

**Otobüs nereden geçiyor?** İETT dosyasında yalnızca durak sırası var, çizgi yok. Duraklar OpenStreetMap yollarına oturtulur: ardışık iki durak arasında, o hattın bilinen yollarını tercih eden en kısa yol aranır. Toplam uzunluğun %1,5'i yola oturmaz; o kısımlar kesik çizgiyle gösterilir.

**Saatler neden gerçekçi?** Dosyadaki süreler günün her saatinde aynı hıza denk gelir. Güzergâhın geçtiği yerlerin o saatteki olağan trafik hızıyla süreler uzatılır ya da kısaltılır.

**Yolculuk nasıl bulunuyor?** Önce saatlere bakmadan A'dan binilip B'de inilebilen güzergâh zincirleri çıkarılır. Sonra günün bütün seferleri bu zincirlere yerleştirilir; başka bir yolculuğun hem daha geç çıkıp hem daha erken vardığı yolculuklar atılır.

**6 bin araç nasıl akıyor?** Bütün seferler 12 MB'lık tek bir ikili dosyada iner. Her karede hangi aracın nerede olduğu tarayıcıda hesaplanır; sunucuya soru sorulmaz.

**3D şehir nereden geliyor?** Bina izleri harita karolarından alınıp ayrı iş parçacıklarında çatılı, pencereli binaya çevrilir. Simge yapılar, araçlar ve kedi kodla modellenmiştir; projede hazır 3D dosya yoktur. Yolculukta birazdan varılacak yerin binaları önceden kurulur.

**Mekânlar nasıl sıralanıyor?** Ad ne kadar benziyor, yer ne kadar büyük, ne kadar yakın: üçü birlikte puanlanır. Üniversitede uzaklık az, markette çok sayılır.

## Hangi tarife, ne kadar güncel?

| Araç | Kaynak | Güncellik |
|---|---|---|
| Otobüs, metrobüs | İETT GTFS | İBB dosyayı yenileyince (son: Mart 2026) |
| Metro, tramvay, füniküler, teleferik | Metro İstanbul servisi | Hatlar her gün, saatler iki haftada bir |
| Metro duyuruları | Metro İstanbul servisi | 10 dakikada bir |
| Vapur, Marmaray, minibüs, dolmuş, F2, F3 | İBB toplu ulaşım GTFS | **2024**; daha yenisi yayımlanmadı |
| M11 | `pipeline/manual_lines.json` | Elle girildi, sıklık Vikipedi'den |
| Ücretler | [TUHİM tarifesi](https://tuhim.ibb.gov.tr/media/27490/2027ucretler.pdf), `pipeline/fares.json` | 20 Temmuz 2026'dan geçerli; zam gelince dosya elle yenilenir |
| Mahalle, semt ve mekânlar | OpenStreetMap | Haftada bir |
| Saatlik trafik | İBB trafik yoğunluğu | Ocak 2025'ten birer gün |
| Doluluk | İBB saatlik biniş | Eylül 2024'ten birer gün |
| Trafik indeksi, asansör arızası | İBB ve Metro İstanbul servisleri | 5-10 dakikada bir |
| Hava | [Open-Meteo](https://open-meteo.com) saatlik tahmini | Yarım saatte bir |

2024'ten beri kalkmış hatları göstermemek için vapur, minibüs ve dolmuş hatları İBB'nin güncel hat çizimleriyle karşılaştırılır; çizimi kalmamış olan alınmaz.

## Bilmen gerekenler

> [!IMPORTANT]
> **Haritadaki araçlar canlı konum değildir.** Tarifeye göre olmaları gereken yerdedir. İETT'nin canlı konum servisi kullanıcı adı ve şifre istiyor; erişim İBB'den alınmalı.

- **Saatler yaklaşık.** İETT dosyasında yalnızca ilk ve son durağın saati var. Sürenin %60'ının trafikten etkilendiği varsayılır; o günkü kaza ya da yağmur bilinmez. Metroda ara istasyonlar hattın ortalama hızından bulunur.
- **`~` işaretli saatler** kesin tarife değil, "10 dakikada bir" gibi sıklıktan türetilmiştir.
- **Yürüyüşler kuş uçuşu** gösterilir; süresi %25 pay eklenerek hesaplanır.
- **Ücretler** ilk binişten sonraki 120 dakikada aktarma indirimiyle hesaplanır. Bölgesel hatlarda "en çok" yazar; tarifede bulunamayan vapur varsa tutarın yanında `+` olur. Kişiye özel deniz aktarması indirimi hesaba katılmaz.
- **Kalabalık** hattın kendi en yoğun saatine oranıdır, araç başına yolcu değildir.
- **Asansör:** kaynakta bilgisi girilmemiş istasyonlar "yok" değil, "doğrulanmadı" sayılır.
- **Dolmuş süreleri** kaynakta trafiksiz 40 km/s varsayılmış; burada 24 km/s kullanılır.
- **Aktarma** ancak en az 5 dakika erken vardırıyorsa gösterilir ve yürümeye ek 2 dakika pay bırakılır. Uzak yolculuklarda onda bir kadar en iyi seçenek kaçabilir.
- **Mekânlar** haritaya gönüllülerin eklediği kadardır: yeni açılan yer eksik, kapanan yer hâlâ duruyor olabilir. Yorum, fotoğraf ve açılış saati yoktur. Semti kayıtta yazmayan mekânın ilçesi çevresindekilerden bulunur; denemede %98 doğru çıktı. 2,5 km içinde durağı olmayan yer listeye alınmaz.
- **3D binaların** yüksekliği haritaya girilmemişse tahminîdir; pencere ve çatı ayrıntıları temsilîdir.
- **Süs olanlar:** martılar, yunuslar, uçak, balıkçılar ve durakta bekleyenler veri değildir.
- **Telefonda konum** yalnızca HTTPS adresinde veya `localhost`ta çalışır; tarayıcı kuralıdır.

## Gizlilik

- Hesap, reklam, izleme ya da analiz kodu yoktur.
- Ev, iş, favoriler, son gidilen yerler ve pasaport yalnızca senin tarayıcında saklanır.
- Konum yalnızca sen isteyince sorulur. Yolculuk ararken seçtiğin noktalar ve arama metnin uygulamanın kendi sunucusuna gider, başka bir şirkete gitmez.
- Harita karoları OpenFreeMap'ten iner; o servis baktığın bölgenin karolarını istediğini görür.

## API

Sunucunun verdiği adresler. Etkileşimli belge: `http://localhost:8000/docs`

| Adres | Ne verir |
|---|---|
| `GET /api/index` | Hatların, durakların ve semtlerin dizini |
| `GET /api/network.bin` | Bütün güzergâhlar ve seferler, ikili |
| `GET /api/lines/{id}` | Hattın güzergâhları, durakları, saatleri |
| `GET /api/stops/{id}?day=0` | Duraktan geçen seferler (`0` hafta içi, `6` cumartesi, `7` pazar) |
| `GET /api/plan?from_lat=…&from_lon=…&to_lat=…&to_lon=…` | Yolculuklar; `prefer=fast\|walk\|few`, `modes`, `stepfree` |
| `GET /api/reach?lat=…&lon=…&at=50400` | Bir saat içinde varılan duraklar |
| `GET /api/around?lat=…&lon=…` | Yakındaki duraklar ve hatlar |
| `GET /api/search?q=…&lat=…&lon=…` | Mekân araması |
| `GET /api/pois/{id}` | Tek mekân |
| `GET /api/crowding` · `/api/fares` · `/api/notices` · `/api/now` | Doluluk, ücret, duyuru, anlık durum |
| `GET /api/meta` | Veri sürümü ve son değişiklikler |

## Klasör yapısı

```text
pipeline/          veriyi indirir ve kurar
  fetch.py         kaynaklar: İBB, Metro İstanbul, OpenStreetMap
  clean.py         İETT dosyasındaki bozuk ad, saat ve koordinatlar
  roads.py         durakları yollara oturtan en kısa yol
  rail.py          metro ve tramvay
  transit.py       vapur, Marmaray, minibüs, dolmuş
  traffic.py       saatlik trafik düzeltmesi
  places.py        ilçe, mahalle, semt
  pois.py          mekânlar
  build.py         hepsini birleştirir, denetler, yayına alır
server/            FastAPI
  journeys.py      yolculuk ve erişim araması
  search.py        mekân araması
  notices.py       duyuru, asansör, trafik, hava
web/src/
  components/      paneller, arama, telefon düzeni, yolculuk çubuğu
  map/             harita, araçlar, yolculuk yönetmeni, video
  alive/           3D şehir: binalar, yapılar, araçlar, kedi, hava, güneş
  alive/city/      harita karosundan bina üreten iş parçacıkları ve gölgelendiriciler
deploy/            Firebase paketi
tests/             57 test
docs/media/        bu sayfadaki görüntüler
```

## Sırada ne var?

- [ ] Gerçek sokaklardan yürüyüş tarifi
- [ ] Canlı otobüs konumu (İBB'den erişim bekliyor)
- [ ] İnternette herkese açık yayın

## Kaynaklar ve lisanslar

| Veri veya yazılım | Kaynak |
|---|---|
| Tarife, hat, durak, trafik, biniş | [İBB Açık Veri Portalı](https://data.ibb.gov.tr) |
| Metro saatleri, duyurular, asansörler | Metro İstanbul |
| Yollar, semtler, mekânlar, binalar | © [OpenStreetMap](https://www.openstreetmap.org/copyright) katkıcıları, ODbL |
| Altlık harita | [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://www.openmaptiles.org) |
| Hava | [Open-Meteo](https://open-meteo.com), CC BY 4.0 |
| Arayüz | [MapLibre](https://maplibre.org), [deck.gl](https://deck.gl), [Three.js](https://threejs.org), [React](https://react.dev) |
| Yazı tipleri | Barlow, Doto (SIL Open Font License) |

Veriler kendi lisanslarına bağlıdır. Projenin kodu için henüz bir lisans seçilmedi; kullanmak istersen önce sor.

Bu proje İBB, İETT veya Metro İstanbul'un resmî uygulaması değildir.

## In English

**İstanbul Ulaşım** puts all of Istanbul's public transport on a living 3D map: buses, metrobus, metro, trams, Marmaray, ferries, minibuses and shared taxis.

- Door-to-door directions with up to two changes, fares with transfer discounts, step-free routes and only the departures you can still catch.
- Watch the trip play out in 3D, with a cat riding on the roof.
- Search 74,000 places on your own server, with no paid API and no key.
- See how far you can get in an hour, explore 62 sights with 3D models, and install it on your phone.

Vehicles are shown where the timetable says they should be, not at their live position. The interface is available in English: open the layers menu and choose *English*. To run it, follow [Kurulum](#kurulum).
