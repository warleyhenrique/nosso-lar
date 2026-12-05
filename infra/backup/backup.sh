#!/usr/bin/env bash
# Backup do dia: dump do banco e arquivos, para o B2 e para o HD (docs/08-operacao.md).
set -euo pipefail
umask 077
# shellcheck source=lib.sh
source /lib.sh

lock
export RESTIC_CACHE_DIR=/work/cache
dump=/work/lar.dump
trap 'rm -f "$dump" "$dump.tmp" /work/backup.json' EXIT
previous=$(previous_status)

# Sem um dump novo, nada é enviado: um dump velho não pode passar por backup de hoje.
dump_ok=false
rm -f "$dump"
# Sem compressão do pg_dump: o restic comprime e só guarda o que mudou.
if pg_dump -Fc -Z0 -f "$dump.tmp"; then
  mv "$dump.tmp" "$dump"
  dump_ok=true
else
  echo "O dump do banco falhou." >&2
fi

# Copia para um destino e aplica a retenção. Em sucesso, define $snapshot e $size.
copy_to() {
  local repository
  repository=$(repo "$1") || return 1
  restic -r "$repository" unlock || return 1
  # O nome fixo da máquina mantém todas as cópias num grupo só para a retenção.
  restic -r "$repository" backup --host lar --json \
    "$dump" /data/files /data/secrets /vpn /config/.env >/work/backup.json || return 1
  snapshot=$(jq -r 'select(.message_type == "summary") | .snapshot_id[0:8]' /work/backup.json) || return 1
  echo "$1: cópia $snapshot enviada; aplicando a retenção."
  restic -r "$repository" forget --host lar --group-by host \
    --keep-daily 30 --keep-monthly 12 --prune || return 1
  size=$(restic -r "$repository" stats --mode raw-data --json | jq .total_size) || return 1
}

# Situação de um destino: o que veio antes, com o resultado de agora.
destination() {
  local name=$1 reason snapshot='' size=0 old
  old=$(jq -c --arg d "$name" '.[$d] // {} | {size_bytes, snapshot, last_ok_at, check_ok, checked_at} | with_entries(select(.value != null))' <<<"$previous")
  reason=$(unavailable "$name")
  if [[ -z $reason ]]; then
    if [[ $dump_ok != true ]] || ! copy_to "$name" >&2; then
      reason=failed
    fi
  fi
  if [[ -z $reason ]]; then
    echo "$name: cópia $snapshot guardada." >&2
    jq -c --arg s "$snapshot" --argjson b "$size" --arg at "$(now)" \
      '. + {ok: true, size_bytes: $b, snapshot: $s, last_ok_at: $at}' <<<"$old"
  else
    echo "$name: sem cópia ($reason)." >&2
    jq -c --arg r "$reason" '. + {ok: false, reason: $r}' <<<"$old"
  fi
}

b2=$(destination b2)
hd=$(destination hd)
restore_test=$(jq -c .date /status/restore-test.json 2>/dev/null || echo null)
used=$(df -P /status | awk 'NR == 2 { sub("%", "", $5); print $5 }')

write_status "$(jq -n --arg at "$(now)" --argjson dump "$dump_ok" --argjson b2 "$b2" --argjson hd "$hd" \
  --argjson restore "${restore_test:-null}" --argjson used "$used" \
  '{finished_at: $at, dump: {ok: $dump}, b2: $b2, hd: $hd, last_restore_test: $restore, disk: {data_used_pct: $used}}')"

jq -e .ok "$status_file" >/dev/null
