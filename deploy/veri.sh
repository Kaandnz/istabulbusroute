#!/usr/bin/env bash
# GitHub'daki yayın için: veriyi günceller. Güncellenemezse ve eldeki sürüm varsa onunla sürer.
set -euo pipefail
cd "$(dirname "$0")/.."

once=$(cat data/build/current 2>/dev/null || true)
# Kaynaklar aynı kalsa da veriyi kuran kod değiştiyse yeniden kurulur.
kod=$(git ls-files -s pipeline requirements.txt | git hash-object --stdin)
zorla=()
[ "$(cat data/build/kod 2>/dev/null || true)" = "$kod" ] || zorla=(--force)

if python pipeline/build.py ${zorla[@]+"${zorla[@]}"}; then
  echo "$kod" > data/build/kod
elif [ -n "$once" ]; then
  echo "::warning::Tarife güncellenemedi, eldeki sürüm kullanılıyor: $once"
else
  echo "::error::Tarife indirilemedi ve elde eski sürüm yok."
  exit 1
fi

simdi=$(cat data/build/current)
yeni=hayir
[ "$once" = "$simdi" ] || yeni=evet
echo "Veri sürümü: $simdi (yeni: $yeni)"
echo "yeni=$yeni" >> "${GITHUB_OUTPUT:-/dev/null}"
