#!/usr/bin/env bash
# Depois de reiniciar: abre o disco cifrado, monta e sobe os serviços.
# Uso: sudo bash destravar.sh [dispositivo]
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Rode com sudo." >&2; exit 1; }

dispositivo=${1:-/dev/ubuntu-vg/lar-cifrado}
mapa=lar-dados
pasta=/srv/lar
infra=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

[[ -e /dev/mapper/$mapa ]] || cryptsetup open "$dispositivo" "$mapa"
mountpoint -q "$pasta" || mount "/dev/mapper/$mapa" "$pasta"

cd "$infra"
# A VPN não é recriada aqui: quem roda o script pode estar conectado por ela.
docker compose up -d --wait postgres api traefik ntfy
docker compose up -d --no-recreate wireguard
docker compose ps
