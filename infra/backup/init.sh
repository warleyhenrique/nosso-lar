#!/usr/bin/env bash
# Cria o repositório de um destino, uma vez só. Uso: /init.sh b2|hd
# Nunca é automático: sem o HD montado, criaria o repositório no disco do sistema.
set -euo pipefail
umask 077
# shellcheck source=lib.sh
source /lib.sh

name=${1:?Uso: /init.sh b2|hd}
export RESTIC_CACHE_DIR=/work/cache
repository=$(repo "$name")

reason=$(unavailable "$name")
if [[ $name == hd && $reason == not_configured && -n ${RESTIC_PASSWORD:-} ]]; then
  reason='' # é o que se espera antes de criar
fi
if [[ -n $reason ]]; then
  echo "Não dá para criar em $name: $reason. Confira o .env ou o HD." >&2
  exit 1
fi

code=0
restic -r "$repository" cat config >/dev/null || code=$?
# 10 é a resposta do restic para "o repositório não existe".
if [[ $code -eq 0 ]]; then
  echo "O repositório de $name já existe. Nada foi feito." >&2
  exit 1
elif [[ $code -ne 10 ]]; then
  echo "Não consegui conferir o repositório de $name. Nada foi feito." >&2
  exit 1
fi

restic -r "$repository" init
echo "Repositório de $name criado."
