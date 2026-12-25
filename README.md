<div align="center">

<img src="web/public/icon-192.png" width="88" alt="İstanbul Ulaşım simgesi">

# İstanbul Ulaşım

**Nereden, saat kaçta, ne geçiyor? İstanbul'un bütün toplu taşıması yaşayan bir 3D haritada.**

Otobüs, metrobüs, metro, tramvay, Marmaray, vapur, minibüs ve dolmuş; 270 bin mekân, 62 gezilecek yer ve bir kedi.

### [▶ Hemen aç: istanbul3dmap.web.app](https://istanbul3dmap.web.app)

![Python](https://img.shields.io/badge/Python-3.14-3776AB?logo=python&logoColor=white)
![Sunucusuz](https://img.shields.io/badge/sunucu-yok-2E7D4F)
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
  - [Yol tarifi](#yol-tarifi) · [Yoldayım](#yoldayım) · [Yolculuğu izle](#yolculuğu-izle) · [Hatlar ve duraklar](#hatlar-ve-duraklar) · [Mekân arama](#mekân-arama)
  - [1 saatte nereye?](#1-saatte-nerelere-gidebilirim) · [Yaşayan şehir](#yaşayan-şehir) · [Gezi](#gezi) · [Araba sür](#araba-sür) · [Şoför ol](#şoför-ol) · [Durak ekranı](#durak-ekranı) · [Kedi](#kediyle-oyna)
- [Telefonda](#telefonda)
- [Kurulum](#kurulum)
- [Nasıl çalışıyor?](#nasıl-çalışıyor)
- [Hangi tarife, ne kadar güncel?](#hangi-tarife-ne-kadar-güncel)
- [Bilmen gerekenler](#bilmen-gerekenler)
- [Gizlilik](#gizlilik)
- [Klasör yapısı](#klasör-yapısı)
- [Sırada ne var?](#sırada-ne-var)
- [Kaynaklar ve lisanslar](#kaynaklar-ve-lisanslar)
- [In English](#in-english)

## Rakamlarla

| | | | |
|:---:|:---:|:---:|:---:|
| **1.204** hat | **20.633** durak, istasyon, iskele | **427.324** sefer (hafta içi, cumartesi, pazar) | **74.491** mekân |
| **1.185** ilçe, mahalle, semt | **62** gezilecek yer, **7** hazır rota | **71** elle modellenmiş 3D yapı | **0** sunucu, **0** ücretli servis |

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

Gideceğin yeri yaz: mahalle, durak, AVM, hastane, kafe. Yola konumundan çıkılır. Yürüyüşler gerçek sokaklardan çizilir.

- **En iyi yolculuk büyük kartta:** kapıdan kapıya süre, kaçta çıkacağın, kaçta varacağın, ücret ve adımlar.
- **Yetişemeyeceğin sefer gösterilmez.** Durağa yürüme süresi hesaba katılır; az kaldıysa "1 dk içinde çık" yazar.
- **En çok iki aktarma.** Aktarmada nereye yürüyeceğin ve ne kadar bekleyeceğin yazar.
- **Ücret** aktarma indirimiyle hesaplanır; tam, öğrenci ve sosyal kart seçilebilir.
- **Tercihler:** en hızlı, az yürüme, az aktarma, aktarmasız, varış saati, yalnız belli bir hat, yalnız belli araçlar.
- **Merdivensiz git:** asansörü doğrulanmış istasyonları kullanır; arızalı asansörü adımda söyler.
- **Kalabalık saat** uyarısı, hattın geçmiş biniş verisinden gelir.
- **Kaçta çıksam?** Önümüzdeki üç saatte hangi çıkış daha kısa sürer, dönüşte en geç kaçta çıkmalı.
- **Manzaralı yol:** vapur ya da sahil tramvayı çok uzatmıyorsa kendini önerir, ne kadar geç varacağını söyler.
- **Yolda uğra:** eczane, market, fırın ya da postane; yolu kaç dakika uzattığıyla.
- **Paylaş:** varış saatini gönder ya da takvime ekle. Bağlantıda ev adresin değil, bindiğin durak yazar.

### Yoldayım

"Yola çıktım" deyince ekranda yalnız sıradaki iş yazar: *270 m yürü*, *Burada bekle*, *2 istasyon sonra in*.

- İnmeden bir durak önce ses, titreşim ve sesli uyarı gelir.
- Araç kaçarsa bulunduğun yerden yeni yol çıkar.
- Metroda ve Marmaray'da konum kesilince tarifeye göre ilerler ve bunu söyler.
- Konumun telefondan çıkmaz. Ekran açık kaldıkça çalışır; telefonu kilitlersen durur, tarayıcı buna izin vermiyor.

### Yolculuğu izle

<img src="docs/media/kopru.webp" width="760" alt="Gece metrobüs Boğaz köprüsünden geçiyor, tavanında kedi oturuyor">

"Haritada izle" ya da "Araca bin" deyince sahne başlar:

1. Kartını okutursun, ışık yeşile döner.
2. Kedi durağa yürür, yoldaki balıkları toplar, gelen aracın tavanına zıplar.
3. Kamera kendi açı değiştirir: arkadan, yandan, yukarıdan, köprüde geniş açı. Sürükleyince sen çevirirsin.
4. Varacağın durak, hattın renginde göğe uzanan bir ışıkla uzaktan görünür.
5. Yanından geçtiğin yerler adıyla çıkar: "Sağında Haydarpaşa Garı".
6. Varınca süre, ücret ve yolda gördüklerin özetlenir.

Varınca yolculuğun 10 saniyelik dikey videosunu paylaşabilirsin.

Alttaki çubuk gerçek otobüs tabelası gibidir; bir parçasına dokununca oraya atlanır. Serbest binişte hız ve durak anonsu da vardır.

### Hatlar ve duraklar

<img src="docs/media/hat.webp" width="900" alt="500T hattı: sıradaki araç 3 dakika sonra, duraklar ve haritadaki rota">

- Hat sayfası **"durağımdan sıradaki araç kaç dakika sonra?"** cevabıyla başlar. Konumunu paylaştıysan en yakın durakla açılır, seçtiğin durağı hatırlar.
- Bütün duraklar, her birine kaç dakika kaldığı ve yoldaki araçların listede ilerleyişi.
- Yön ve güzergâh seçimi, bütün günün kalkış saatleri, saat saat **kalabalık mı?** grafiği.
- Durak sayfasında o duraktan geçecek araçlar, aktarma istasyonları ve "buradan git / buraya git".
- Metro İstanbul'un duyuruları ilgili hattın üstünde çıkar.

### Mekân arama

270 bin mekân kendi telefonunda aranır; Google ya da başka bir servis kullanılmaz. Liste ilk aramada bir kez iner (4 MB), sonrası internetsiz de çalışır.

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

**Ortada buluşalım:** arkadaşının nerede olduğunu da yaz; herkese en adil yerler, kişi kişi süreleri ve yakındaki kafelerle sıralansın.

### Yaşayan şehir

Açılışta kamera vapurun arkasından Kız Kulesi'nin üstüne yükselir; gökyüzü, ışık ve ay o anın gerçeğidir. İlk giriş sekiz saniye, sonrakiler iki; dokunan beklemez.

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
- **Kendi gezini kur:** yerleri seç; sıraya dizer, aralarını toplu taşımayla bağlar, yemek molası verir, güne sığmıyorsa ya da o gün kapalı yer varsa söyler. Kapalı günler yerlerin resmî sayfalarından, kaynağı ve bakıldığı tarihle.
- **7 hazır rota:** "İstanbul'da ilk gün" gibi; yürüme süreleriyle, istersen havadan izlenir.
- **Gezi pasaportu:** gördüğün yerleri damgala.

### Araba sür

<img src="docs/media/araba.webp" width="900" alt="Kırmızı klasik araba rota şeridini izliyor, tavanında kedi oturuyor">

Kediye dokun, *Direksiyona geç* de, arabanı seçip bin. Uygulama sorar: **Nereye gidiyorsun?** Yeri söyle; yol çizilir, varacağın yere işaret iner, sen sürersin.

- **Dokuz araç:** eski Amerikan, klasik spor, eski sedan, seksenler, aile arabası, elektrikli, taksi, minibüs, otobüs. Her birinin vitesi, torku ve yol tutuşu ayrı: arkadan itişliler gazla kayar, elektrikli anında fırlar.
- **Gerçek motor sesleri:** Wikimedia Commons'taki açık lisanslı kayıtlardan kesildi (yalnız klasik sporun motoru ElevenLabs ile üretildi); marş, korna, otobüs kapısı ve vapur düdüğü de gerçektir. Sahipleri araba seçme ekranında ve [`records.ts`](web/src/drive/records.ts) içinde yazar.
- **Yaşayan yollar:** trafik ışıkları (trafik de uyar), levhalar, yaya geçitleri, rögarlar, yamalar, dubalar, banklar. Çarpılan levha devrilir, kaldırımdaki kedi kaçar.
- **Yoldan rota:** tek yönleri bilir, dönüşü tabelada gösterir, saparsan yenisini bulur.
- **Semtin kendi mimarisi:** Galata'da cumbalı taş evler, Kadıköy'de balkonlu bitişik düzen, Çekmeköy'de siteler ve villalar, Levent'te cam kuleler, Adalar'da ahşap evler. Mahalle camileri kubbesiyle, dükkânlar türüne göre kurulur (eczane, fırın, market...). Binanın yeri, türü ve dükkânın adı OpenStreetMap'ten gelir; kat sayısı ve renk çoğu yerde tahmindir. Hazırlayan: [`buildings.py`](pipeline/buildings.py).
- **Gerçek sokaklar:** yollar, binalar, adlar ve dükkân tabelaları OpenStreetMap'ten gelir. Köprüler, alt geçitler ve yokuşlar da vardır. Trafikteki arabalar şerit değiştirir, yol verir, sinyal yakar.
- **Klavye, oyun kolu ya da telefonda direksiyon ve pedallar.** Kaydırınca etrafa, düğmeyle arkana bakarsın.

Şehir düzdür: tepeler yok, şehir içi üst geçitler yerden gider, uzun tüneller çizilmez.

### Şoför ol

<img src="docs/media/gorev.webp" width="900" alt="T1 tramvayı Karaköy'den Galata Köprüsü'ne çıkıyor">

Hat sayfasında **Şoför ol**, **Makinist ol** ya da **Kaptan ol** de; gerçek hattı durak durak sen sür.

- **On araç türü:** otobüs, körüklü metrobüs, minibüs, dolmuş, tramvay, metro, Marmaray, füniküler, teleferik ve vapur.
- **Gerçek güzergâh:** duraklar ve süre tarifeden gelir. Metro tünelden gider, Marmaray Boğaz'ın altından geçer, vapur iskeleye yanaşır.
- **Karne:** taşıdığın yolcu, rahatlıkları, tarifeye göre farkın ve kaçan duraklar. Yıldız topladıkça çıraklıktan ustalığa geçersin.

### Durak ekranı

<img src="docs/media/tabela.webp" width="760" alt="Zincirlikuyu durağının LED tabelası">

Bir durağı tam ekran LED tabelaya çevirir. Bir ekranda ya da eski bir tablette açık bırakmak için.

### Kediyle oyna

Ekranın kenarında gezen kediye dokun:

- **Direksiyona geç:** araba sür ya da bir hatta görev al.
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

**Uygulama gibi yüklenir.** Tarayıcının menüsünden "Ana ekrana ekle" de; tarayıcı çubuğu olmadan açılır. **Yol tarifi, hatlar, duraklar ve arama internetsiz de çalışır**; haritada daha önce baktığın yerler görünür.

Bütün arayüz **Türkçe ve İngilizce**dir; ekran okuyucu etiketleri ve "az hareket" tercihi desteklenir.

</td>
</tr>
</table>

| Açılış | Mekân arama | Adımlar | Hat |
|:---:|:---:|:---:|:---:|
| <img src="docs/media/tel-acilis.webp" width="210" alt="Telefon açılış ekranı"> | <img src="docs/media/tel-arama.webp" width="210" alt="Telefonda hastane araması"> | <img src="docs/media/tel-adimlar.webp" width="210" alt="Telefonda yolculuk adımları"> | <img src="docs/media/tel-hat.webp" width="210" alt="Telefonda 500T hattı"> |
| **Kaçta çıksam?** | **Yoldayım** | **Ortada buluşalım** | **Kendi gezini kur** |
| <img src="docs/media/tel-kacta.webp" width="210" alt="Telefonda çıkış saatine göre süre grafiği"> | <img src="docs/media/tel-yoldayim.webp" width="210" alt="Telefonda takip ekranı: Burada bekle"> | <img src="docs/media/tel-bulus.webp" width="210" alt="Telefonda iki kişiye en adil buluşma yerleri"> | <img src="docs/media/tel-gezi-kur.webp" width="210" alt="Telefonda saat saat gezi planı"> |
| **Gezilecek yer** | **Yolculuk** | **Varış** | |
| <img src="docs/media/tel-yer.webp" width="210" alt="Telefonda Galata Kulesi"> | <img src="docs/media/tel-yolda.webp" width="210" alt="Telefonda aktarma yürüyüşü"> | <img src="docs/media/tel-varis.webp" width="210" alt="Telefonda varış kartı"> | |

## Kurulum

**Gerekenler:** macOS veya Linux (Windows'ta WSL), Python 3.12 veya üstü, Node.js 22.18 veya üstü, yaklaşık 1 GB boş yer. Hesap ya da API anahtarı gerekmez.

```bash
git clone https://github.com/Kaandnz/istabulbusroute.git
cd istabulbusroute

# 1. Python (veriyi hazırlamak için)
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
npm --prefix web run dev                                 # arayüz, veriyi data/build'den okur
npm --prefix web test                                    # yol tarifi, arama, anlık servisler
.venv/bin/python -m unittest discover -s tests -t .      # veri hattı
npm --prefix web run build                               # tip kontrolü ve derleme
```

</details>

<details>
<summary><b>Veriyi güncellemek</b></summary>

Uygulama bu bilgisayarda açıkken günde bir kez kaynakların değişip değişmediğine bakar. Değiştiyse indirir, yeni sürümü `data/build/` altında kurar, denetler ve kullanmaya başlar. Hat, durak veya sefer sayısı bir anda %25'ten fazla düşerse dosya bozuk sayılır ve eski sürüm yayında kalır. Eklenen, kalkan ve güzergâhı değişen hatlar uygulamada görünür.

- Elle: `.venv/bin/python pipeline/build.py` (kaynaklar aynıysa da kurmak için `--force`)
- Kapatmak için: `OTOBUS_AUTO_UPDATE=0`
- Günlük: `data/update.log`

**Yeni açılan bir hattı beklemeden eklemek için** `pipeline/manual_lines.json` dosyasına yaz (M11 örnek): kod, renk, sıklık ve duraklar. Durak konumu için `lat`/`lon` ver ya da `as` ile İBB'nin istasyon listesindeki adını yaz.

</details>

<details>
<summary><b>İnternette yayınlamak</b></summary>

Uygulama yalnızca dosyalardan oluşur; sunucu, veritabanı ya da ücretli plan gerekmez.

```bash
npm --prefix web run build
.venv/bin/python deploy/hazirla.py   # deploy/out/site klasörünü kurar (yaklaşık 29 MB)
```

Bu klasörü dosya barındıran herhangi bir yere koy: GitHub Pages, Cloudflare Pages, Firebase Hosting... Alt klasörde de çalışır. Firebase için ayarlar hazırdır: `firebase deploy --only hosting`. Tarife değişince veriyi kurup klasörü yeniden yükle.

**Kendiliğinden yayın:** `main` dalına her push'ta GitHub tarifeyi günceller, testleri çalıştırır ve siteyi Firebase'e yükler ([firebase-hosting-merge.yml](.github/workflows/firebase-hosting-merge.yml)). Her gece de yeni tarifeye bakar, değiştiyse yayınlar. Test geçmezse site eski haliyle kalır. GitHub İBB'ye ulaşamazsa repodaki hazır veri (`yayin-verisi/`) kullanılır; yeni tarifeyi oraya koymak için: `.venv/bin/python deploy/hazirla.py --sakla`.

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
  P --> F[(veri dosyaları<br>7 MB)]
  F --> M[Harita<br>MapLibre, deck.gl,<br>Three.js]
  F --> I[Arka plan işçisi<br>yol tarifi, arama,<br>erişim, durak]
  subgraph T[Ziyaretçinin tarayıcısı]
    M
    I
    I <--> M
  end
  L[Metro İstanbul: duyuru, asansör<br>Open-Meteo: hava] --> T
  O[OpenFreeMap<br>harita karoları] --> T
```

**Sunucu olmadan nasıl oluyor?** Bütün seferler tarayıcıya bir kez iner; yol tarifi, arama ve durak saatleri orada, haritayı bekletmeyen ayrı bir iş parçacığında hesaplanır. Yol tarifi bilgisayarda genelde 15 milisaniye, düşük güçlü işlemcide 55 milisaniye sürer. Eski sunuculu sürümle 600 rastgele yolculukta karşılaştırıldı, 600'ü birebir aynı çıktı.

**Otobüs nereden geçiyor?** İETT dosyasında yalnızca durak sırası var, çizgi yok. Duraklar OpenStreetMap yollarına oturtulur: ardışık iki durak arasında, o hattın bilinen yollarını tercih eden en kısa yol aranır. Toplam uzunluğun %1,5'i yola oturmaz; o kısımlar kesik çizgiyle gösterilir.

**Saatler neden gerçekçi?** Dosyadaki süreler günün her saatinde aynı hıza denk gelir. Güzergâhın geçtiği yerlerin o saatteki olağan trafik hızıyla süreler uzatılır ya da kısaltılır.

**Yolculuk nasıl bulunuyor?** Önce saatlere bakmadan A'dan binilip B'de inilebilen güzergâh zincirleri çıkarılır. Sonra günün bütün seferleri bu zincirlere yerleştirilir; başka bir yolculuğun hem daha geç çıkıp hem daha erken vardığı yolculuklar atılır.

**6 bin araç nasıl akıyor?** 427 bin sefer 4,7 MB'lık tek bir dosyada iner. Her karede hangi aracın nerede olduğu tarayıcıda hesaplanır.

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
| Öteki mağaza ve şirketler | Overture Maps, `pipeline/businesses.py` | 16 Aralık 2026 sürümü; elle yenilenir |
| Saatlik trafik | İBB trafik yoğunluğu | Ocak 2025'ten birer gün |
| Doluluk | İBB saatlik biniş | Eylül 2024'ten birer gün |
| Asansör arızası | Metro İstanbul servisi | 10 dakikada bir |
| Hava | [Open-Meteo](https://open-meteo.com) saatlik tahmini | Yarım saatte bir |

2024'ten beri kalkmış hatları göstermemek için vapur, minibüs ve dolmuş hatları İBB'nin güncel hat çizimleriyle karşılaştırılır; çizimi kalmamış olan alınmaz.

## Bilmen gerekenler

> [!IMPORTANT]
> **Haritadaki araçlar canlı konum değildir.** Tarifeye göre olmaları gereken yerdedir. İETT'nin canlı konum servisi kullanıcı adı ve şifre istiyor; erişim İBB'den alınmalı.

- **Saatler yaklaşık.** İETT dosyasında yalnızca ilk ve son durağın saati var. Sürenin %60'ının trafikten etkilendiği varsayılır; o günkü kaza ya da yağmur bilinmez. Metroda ara istasyonlar hattın ortalama hızından bulunur.
- **`~` işaretli saatler** kesin tarife değil, "10 dakikada bir" gibi sıklıktan türetilmiştir.
- **Yürüyüşler** haritadaki sokaklardan çizilir. Sokağı haritada olmayan ya da karosu inmeyen yerde kuş uçuşuna %25 pay eklenir. Yokuş hesaba katılmaz.
- **Kapalı günler** yalnız haftalıktır; bayram ve özel günler yazmaz. Resmî sayfasında bulunamayan yer boş bırakıldı.
- **Yolda uğranan yerin** o saatte açık olup olmadığı bilinmez.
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
- **Yol tarifi ve arama telefonundan çıkmaz:** nereden nereye gittiğin ve ne aradığın hiçbir sunucuya gönderilmez, çünkü sunucu yoktur.
- Ev, iş, favoriler, son gidilen yerler ve pasaport yalnızca senin tarayıcında saklanır. Konum yalnızca sen isteyince sorulur; "Yoldayım" açıkken izlenir, hesap telefonda yapılır.
- Harita karoları OpenFreeMap'ten iner; o servis baktığın bölgenin karolarını istediğini görür. Duyurular Metro İstanbul'dan, hava Open-Meteo'dan alınır; onlara konumun gönderilmez.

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
  businesses.py    OpenStreetMap'te olmayan mağaza ve şirketler (Overture)
  streets.py       sürüşte gerçek yollar: şerit, geçit, ışık; levels.py köprü ve tüneller
  buildings.py     sürüşte binaların türü ve katı; hills.py yokuşlar
  build.py         hepsini birleştirir, denetler, yayına alır
  export.py        tarayıcının okuyacağı dosyalar
server/app.py      uygulamayı bu bilgisayarda açar, veriyi günceller
web/src/
  engine/          yol tarifi, erişim, hat, durak, mekân araması; arka plan işçisi
  guide/           "Yoldayım" ekranı
  tour/            kendi gezini kur
  opening/         açılış sahnesi
  components/      paneller, arama, telefon düzeni, yolculuk çubuğu
  map/             harita, araçlar, yolculuk yönetmeni, video
  alive/           3D şehir: binalar, yapılar, araçlar, kedi, hava, güneş
  alive/city/      harita karosundan bina üreten iş parçacıkları ve gölgelendiriciler
  drive/           sürüş: zemin, fizik, motor sesi, trafik, rota, görevler
web/tests/         144 test: motor, arama, yürüyüş, takip, buluşma, gezi, sürüş, trafik
tests/             25 test: veri hattı
deploy/            yayın klasörünü kurar
yayin-verisi/      tarayıcının okuduğu son veri; GitHub İBB'ye ulaşamayınca
.github/           push'ta ve her gece kendiliğinden yayın
docs/media/        bu sayfadaki görüntüler
```

## Sırada ne var?

- [x] Gerçek sokaklardan yürüyüş tarifi
- [ ] Tepeler: Galata, Süleymaniye ve Çamlıca'da denendi, hatlar yere tam oturmadığı için bırakıldı (`deneme/tepeler` dalı)
- [ ] Canlı otobüs konumu (İBB'den erişim bekliyor)
- [x] İnternette herkese açık yayın: [istanbul3dmap.web.app](https://istanbul3dmap.web.app)

## Kaynaklar ve lisanslar

| Veri veya yazılım | Kaynak |
|---|---|
| Tarife, hat, durak, trafik, biniş | [İBB Açık Veri Portalı](https://data.ibb.gov.tr) |
| Metro saatleri, duyurular, asansörler | Metro İstanbul |
| Yollar, semtler, mekânlar, binalar | © [OpenStreetMap](https://www.openstreetmap.org/copyright) katkıcıları, ODbL |
| Öteki mağaza ve şirketler | [Overture Maps Foundation](https://overturemaps.org) (Meta, Foursquare, Microsoft, AllThePlaces), CDLA Permissive 2.0 ve Apache 2.0 |
| Yokuşlar | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles) (Mapzen, AWS): SRTM ve GMTED2010 (USGS), ETOPO1 (NOAA), EU-DEM (Copernicus) |
| Altlık harita | [OpenFreeMap](https://openfreemap.org), © [OpenMapTiles](https://www.openmaptiles.org) |
| Hava | [Open-Meteo](https://open-meteo.com), CC BY 4.0 |
| Arayüz | [MapLibre](https://maplibre.org), [deck.gl](https://deck.gl), [Three.js](https://threejs.org), [React](https://react.dev) |
| Yazı tipleri | Barlow, Doto (SIL Open Font License) |

Veriler kendi lisanslarına bağlıdır. Projenin kodu için henüz bir lisans seçilmedi; kullanmak istersen önce sor.

Bu proje İBB, İETT veya Metro İstanbul'un resmî uygulaması değildir.

## In English

**İstanbul Ulaşım** puts all of Istanbul's public transport on a living 3D map ([open it](https://istanbul3dmap.web.app)): buses, metrobus, metro, trams, Marmaray, ferries, minibuses and shared taxis.

- Door-to-door directions with up to two changes, fares with transfer discounts, step-free routes and only the departures you can still catch.
- Watch the trip play out in 3D, with a cat riding on the roof, and share it as a 10-second video.
- On the way: big next-step instructions, an alert one stop before yours, a new route if you miss the bus.
- Meet friends in the middle, take the scenic route, stop at a pharmacy on the way, or build your own day tour.
- Search 270,000 places with no paid API and no key.
- No server at all: routing and search run in your browser, and keep working offline.
- Drive a muscle car, an old sedan or an electric one through the real streets, or take a shift as a bus, metro, tram or ferry driver.
- See how far you can get in an hour, explore 62 sights with 3D models, and install it on your phone.

Vehicles are shown where the timetable says they should be, not at their live position. The interface is available in English: open the layers menu and choose *English*. To run it, follow [Kurulum](#kurulum).
