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
docker compose up -d --wait postgres api traefik
# O push não segura a recuperação: nada depende dele (ADR 0026).
docker compose up -d ntfy || echo "ntfy não subiu; o resto está no ar."
docker compose up -d backup || echo "backup não subiu; o resto está no ar."
docker compose up -d --no-recreate wireguard
docker compose ps
