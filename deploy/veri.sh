#!/usr/bin/env bash
# GitHub'daki yayın için: veriyi günceller. İBB'ye ulaşılamazsa eldeki son sürümle,
# o da yoksa repodaki hazır veriyle (yayin-verisi) sürer.
set -euo pipefail
cd "$(dirname "$0")/.."

once=$(cat data/build/current 2>/dev/null || true)
# Repodan gelen hazır veride ara tablolar yoktur; yeni kurulum ona bakarak karşılaştırma yapamaz.
[ -z "$once" ] || [ -f "data/build/$once/otobus.sqlite" ] || rm -f data/build/current
# Kaynaklar aynı kalsa da veriyi kuran kod değiştiyse yeniden kurulur.
kod=$(git ls-files -s pipeline requirements.txt | git hash-object --stdin)
zorla=()
[ "$(cat data/build/kod 2>/dev/null || true)" = "$kod" ] || zorla=(--force)

# Kapalı kapıda dakikalarca beklenmesin: önce iki servis de cevap veriyor mu?
acik() { curl -sf -m 20 -o /dev/null "$1"; }
if acik "https://data.ibb.gov.tr/api/3/action/resource_show?id=46dbe388-c8c2-45c4-ac72-c06953de56a2" \
  && acik "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetLines" \
  && python pipeline/build.py ${zorla[@]+"${zorla[@]}"}; then
  echo "$kod" > data/build/kod
elif [ -f data/build/current ]; then
  echo "::warning::Tarife güncellenemedi, eldeki sürüm kullanılıyor: $once"
else
  hazir=$(ls yayin-verisi | tail -1)
  mkdir -p data/build
  cp -R "yayin-verisi/$hazir" data/build/
  echo "$hazir" > data/build/current
  echo "::warning::İBB'ye ulaşılamadı, repodaki hazır veri kullanılıyor: $hazir"
fi

simdi=$(cat data/build/current)
yeni=hayir
[ "$once" = "$simdi" ] || yeni=evet
echo "Veri sürümü: $simdi (yeni: $yeni)"
echo "yeni=$yeni" >> "${GITHUB_OUTPUT:-/dev/null}"
