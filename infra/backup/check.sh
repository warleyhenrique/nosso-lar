#!/usr/bin/env bash
# Conferência semanal: o restic confere se os repositórios estão íntegros.
set -euo pipefail
umask 077
# shellcheck source=lib.sh
source /lib.sh

lock
export RESTIC_CACHE_DIR=/work/cache
failed=0

for name in b2 hd; do
  reason=$(unavailable "$name")
  if [[ -n $reason ]]; then
    echo "$name: não conferido ($reason)."
    [[ $reason == failed ]] && failed=1
    continue
  fi
  ok=true
  if ! { restic -r "$(repo "$name")" unlock && restic -r "$(repo "$name")" check; }; then
    ok=false
    failed=1
    echo "$name: a conferência falhou." >&2
  fi
  write_status "$(previous_status | jq -c --arg d "$name" --argjson ok "$ok" --arg at "$(now)" \
    '.[$d] += {check_ok: $ok, checked_at: $at}')"
done

exit "$failed"
