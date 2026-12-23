# İstanbul Ulaşım

İstanbul'da otobüs, metrobüs, metro, tramvay, Marmaray, vapur, minibüs ve dolmuşun nereden, saat
kaçta geçtiğini haritada gösterir.

- **Hat seç:** rotası, durakları ve kalkış saatleri haritada açılır.
- **Nereden nereye:** iki nokta arasında aktarmasız veya tek aktarmayla giden araçlar saatleriyle
  listelenir. Mahalle, ilçe, durak, istasyon veya iskele adı yazabilir ya da haritaya dokunabilirsin.
- **Mahalleni yaz:** oradan geçen hatları ve yakın durakları gör.
- **Araçları süz:** yalnızca vapur, yalnızca raylı sistem... Harita ve arama aynı seçimi kullanır.
- **Saati sar:** o saatte tarifeye göre yolda olan bütün araçlar haritada akar.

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

2024'ten beri kalkmış hatları göstermemek için vapur, minibüs ve dolmuş hatları İBB'nin güncel hat
çizimleriyle karşılaştırılır; çizimi kalmamış olan alınmaz.

## Bilmen gerekenler

- **Saatler yaklaşık.** İETT dosyasında sadece ilk ve son durağın saati var; aradakiler mesafeye
  göre hesaplanır ve sabit ~22 km/s hıza denk gelir, yani trafik yok. Metroda da ara istasyonlar
  hattın ortalama hızından bulunur.
- **`~` işaretli saatler** kesin tarife değil, "10 dakikada bir" gibi sıklıktan türetilmiştir.
- **Dolmuş süreleri** kaynakta trafiksiz 40 km/s varsayılmış; burada 24 km/s kullanılır.
- **Haritadaki araçlar canlı konum değil,** tarifeye göre olmaları gereken yerdir.
- Aktarmalı yolculuk ancak aktarmasızdan en az 5 dakika erken vardırıyorsa gösterilir. Aktarmada
  yürümeye ek 2 dakika pay bırakılır. Birden fazla aktarma aranmaz.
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
