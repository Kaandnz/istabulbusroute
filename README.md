# İstanbul Otobüs

İstanbul otobüslerinin nereden, saat kaçta geçtiğini haritada gösterir.

- **Hat seç:** rotası, durakları ve kalkış saatleri haritada açılır.
- **Nereden nereye:** iki nokta arasında aktarmasız veya tek aktarmayla giden otobüsler
  saatleriyle listelenir. Mahalle, ilçe veya durak adı yazabilir ya da haritaya dokunabilirsin.
- **Mahalleni yaz:** oradan geçen hatları ve yakın durakları gör.
- **Durağa dokun:** oradan geçecek otobüsleri gör.
- **Saati sar:** o saatte tarifeye göre yolda olan bütün otobüsler haritada akar.

## Kurulum

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
npm --prefix web install && npm --prefix web run build
.venv/bin/python pipeline/build.py
```

## Çalıştırma

```bash
.venv/bin/uvicorn server.app:app --port 8000
```

Sonra http://localhost:8000 adresini aç. Arayüzü geliştirirken ayrıca `npm --prefix web run dev`.

## Veri nasıl güncelleniyor?

Sunucu açıkken günde bir kez İBB portalına dosyaların değişip değişmediğini sorar. Değiştiyse
indirir, yeni sürümü `data/build/` altında kurar, denetler ve yayına alır. Hat, durak veya sefer
sayısı bir anda %25'ten fazla düşerse dosya bozuk sayılır ve eski sürüm yayında kalır. Eklenen,
kalkan ve güzergâhı değişen hatlar ana ekranın altında görünür.

- Elle güncelleme: `.venv/bin/python pipeline/build.py`
- Kapatma: `OTOBUS_AUTO_UPDATE=0`
- Günlük: `data/update.log`

## Bilmen gerekenler

- **Saatler yaklaşık.** İETT dosyasında sadece ilk ve son durağın saati var; aradakiler mesafeye
  göre hesaplanır. İETT'nin varış saatleri de sabit ~22 km/s hıza denk geliyor, yani trafik yok.
- **Haritadaki otobüsler canlı konum değil,** tarifeye göre olmaları gereken yerdir.
- Aktarmalı yolculuk ancak aktarmasızdan en az 5 dakika erken vardırıyorsa gösterilir. Aktarmada
  yürümeye ek 2 dakika pay bırakılır. Birden fazla aktarma aranmaz.
- Metro, vapur, Marmaray ve dolmuş henüz yok; metrobüs var.
- Çizgiler, duraklar OpenStreetMap yollarına oturtularak çıkarılır. Yolu bulunamayan kısımlar
  (toplam uzunluğun yaklaşık %1,5'i, çoğu kırsal) kesik çizgiyle gösterilir.

## Yapı

| Klasör | İçerik |
|---|---|
| `pipeline/` | İndirme, temizleme, yola oturtma, sürüm karşılaştırma |
| `server/` | FastAPI: arama, hat, durak, yolculuk |
| `web/` | React + MapLibre + deck.gl arayüzü |
| `tests/` | `.venv/bin/python -m unittest discover -s tests -t .` |

Veri: [İBB Açık Veri Portalı](https://data.ibb.gov.tr) ve
[OpenStreetMap](https://www.openstreetmap.org/copyright) katkıcıları. Altlık harita:
[OpenFreeMap](https://openfreemap.org) ve [OpenMapTiles](https://www.openmaptiles.org).
