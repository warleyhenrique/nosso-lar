#!/usr/bin/env bash
# restic já apontado para um destino. Uso: /restic.sh b2|hd <comando do restic>
set -euo pipefail
# shellcheck source=lib.sh
source /lib.sh

name=${1:?Uso: /restic.sh b2|hd <comando>}
shift
repository=$(repo "$name")
[[ -n $repository ]] || { echo "O destino $name não está configurado no .env." >&2; exit 1; }
export RESTIC_CACHE_DIR=/work/cache
exec restic -r "$repository" "$@"
