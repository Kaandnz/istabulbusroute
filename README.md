# İstanbul Ulaşım

İstanbul'da otobüs, metrobüs, metro, tramvay, Marmaray, vapur, minibüs ve dolmuşun nereden, saat
kaçta geçtiğini haritada gösterir.

- **Hat seç:** rotası, durakları ve kalkış saatleri haritada açılır.
- **Nereden nereye:** iki nokta arasında en çok iki aktarmayla giden araçlar saatleri ve ücretiyle
  listelenir. Mahalle, ilçe, durak, istasyon veya iskele adı yazabilir, haritaya dokunabilir ya da
  konumunu kullanabilirsin. Varış saatine, az yürümeye, az aktarmaya veya asansöre göre aranabilir.
- **Nereye ulaşırım:** bir noktadan 15, 30, 45 ve 60 dakikada varılan yerler haritaya yayılır.
- **Yolculuğu izle:** kamera seçtiğin yolculuğu baştan sona takip eder.
- **Mahalleni yaz:** oradan geçen hatları ve yakın durakları gör.
- **Araçları süz:** yalnızca vapur, yalnızca raylı sistem... Harita ve arama aynı seçimi kullanır.
- **Saati sar:** o saatte tarifeye göre yolda olan bütün araçlar haritada akar; istersen 24 saati
  video olarak kaydet.
- **Durak ekranı:** bir durağı tam ekran LED tabelaya çevirir.
- Ev, iş ve favoriler yalnızca tarayıcında saklanır. Arayüz Türkçe ve İngilizce; telefona
  yüklenebilir ve son bakılan hatlar internetsiz de açılır.

## Kurulum

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
npm --prefix web install && npm --prefix web run build
.venv/bin/python pipeline/build.py
```

İlk kurulum yaklaşık 110 MB veri indirir. Metro İstanbul'un saatleri tek tek sorulduğu için birkaç
dakika sürebilir.

## Çalıştırma

```bash
.venv/bin/uvicorn server.app:app --port 8000
```

Sonra http://localhost:8000 adresini aç. Arayüzü geliştirirken ayrıca `npm --prefix web run dev`.

## Hangi tarife, ne kadar güncel?

| Araç | Kaynak | Güncellik |
|---|---|---|
| Otobüs, metrobüs | İETT GTFS | İBB dosyayı yenileyince (son: Mart 2026) |
| Metro, tramvay, füniküler, teleferik | Metro İstanbul servisi | Hatlar her gün, saatler iki haftada bir |
| Metro duyuruları | Metro İstanbul servisi | 10 dakikada bir |
| Vapur, Marmaray, minibüs, dolmuş, F2, F3 | İBB toplu ulaşım GTFS | **2024**; daha yenisi yayımlanmadı |
| M11 | `pipeline/manual_lines.json` | Elle girildi, sıklık Vikipedi'den |
| Ücretler | [TUHİM tarifesi](https://tuhim.ibb.gov.tr/media/27490/2027ucretler.pdf), `pipeline/fares.json` | 20 Temmuz 2026'dan geçerli; zam gelince dosya elle yenilenir |
| Saatlik trafik | İBB trafik yoğunluğu | Ocak 2025'ten birer gün |
| Doluluk | İBB saatlik biniş | Eylül 2024'ten birer gün |
| Trafik indeksi, asansör arızası | İBB ve Metro İstanbul servisleri | 5-10 dakikada bir |

2024'ten beri kalkmış hatları göstermemek için vapur, minibüs ve dolmuş hatları İBB'nin güncel hat
çizimleriyle karşılaştırılır; çizimi kalmamış olan alınmaz.

## Bilmen gerekenler

- **Saatler yaklaşık.** İETT dosyasında sadece ilk ve son durağın saati var ve günün her saatinde
  aynı ~22 km/s hıza denk gelir. Süreler, güzergâhın geçtiği yerlerin o saatteki olağan hızına göre
  uzatılır veya kısaltılır; sürenin %60'ının trafikten etkilendiği varsayılır. O günkü kaza ya da
  yağmuru bilmez. Metroda ara istasyonlar hattın ortalama hızından bulunur.
- **Ücretler** ilk binişten sonraki 120 dakikada aktarma indirimiyle hesaplanır. Bölgesel hatlarda
  "en çok" yazar; tarifede bulunamayan vapur varsa tutarın yanında `+` olur. Kişiye özel deniz
  aktarması indirimi hesaba katılmaz.
- **Doluluk** hattın kendi en yoğun saatine oranıdır, araç başına yolcu değildir.
- **Asansör:** kaynakta bilgisi girilmemiş istasyonlar "yok" sayılmaz, "doğrulanmadı" sayılır.
- **`~` işaretli saatler** kesin tarife değil, "10 dakikada bir" gibi sıklıktan türetilmiştir.
- **Dolmuş süreleri** kaynakta trafiksiz 40 km/s varsayılmış; burada 24 km/s kullanılır.
- **Haritadaki araçlar canlı konum değil,** tarifeye göre olmaları gereken yerdir.
- Her aktarma ancak en az 5 dakika erken vardırıyorsa gösterilir ve yürümeye ek 2 dakika pay
  bırakılır. En çok iki aktarma aranır; uzak yolculuklarda onda bir kadar en iyi seçenek
  kaçabilir.
- **Canlı otobüs konumu yok.** İETT servisi her istekte kullanıcı adı ve şifre istiyor
  (`AuthHeader`); erişim İBB'den alınmalı.
- Otobüs çizgileri, duraklar OpenStreetMap yollarına oturtularak çıkarılır. Yolu bulunamayan
  kısımlar (uzunluğun yaklaşık %1,5'i, çoğu kırsal) kesik çizgiyle gösterilir.

## Veri nasıl güncelleniyor?

Sunucu açıkken günde bir kez kaynaklara değişiklik olup olmadığını sorar. Değiştiyse indirir, yeni
sürümü `data/build/` altında kurar, denetler ve yayına alır. Hat, durak veya sefer sayısı bir anda
%25'ten fazla düşerse dosya bozuk sayılır ve eski sürüm yayında kalır. Eklenen, kalkan ve güzergâhı
değişen hatlar ana ekranın altında görünür.

- Elle güncelleme: `.venv/bin/python pipeline/build.py`
- Kapatma: `OTOBUS_AUTO_UPDATE=0`
- Günlük: `data/update.log`

**Yeni açılan bir hattı beklemeden eklemek için** `pipeline/manual_lines.json` dosyasına yaz (M11
örnek): kod, renk, sıklık ve duraklar. Durak konumu için `lat`/`lon` ver ya da `as` ile İBB'nin
istasyon listesindeki adını yaz. Sonra elle güncellemeyi çalıştır.

## Yapı

| Klasör | İçerik |
|---|---|
| `pipeline/` | İndirme, temizleme, çizgiye oturtma, sürüm karşılaştırma |
| `server/` | FastAPI: arama, hat, durak, yolculuk, duyurular |
| `web/` | React + MapLibre + deck.gl arayüzü |
| `tests/` | `.venv/bin/python -m unittest discover -s tests -t .` |

Veri: [İBB Açık Veri Portalı](https://data.ibb.gov.tr), Metro İstanbul ve
[OpenStreetMap](https://www.openstreetmap.org/copyright) katkıcıları. Altlık harita:
[OpenFreeMap](https://openfreemap.org) ve [OpenMapTiles](https://www.openmaptiles.org).
