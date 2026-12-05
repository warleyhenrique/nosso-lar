# shellcheck shell=bash
# Funções comuns dos scripts de backup. Nunca use `set -x` aqui: há senhas nas variáveis.

status_file=/status/status.json
hd_mount=/hd/backup-casa

now() { date +%Y-%m-%dT%H:%M:%S%:z; }

# Endereço do repositório restic de um destino. Vazio quando não foi configurado.
repo() {
  case $1 in
    b2)
      if [[ -n ${RESTIC_REPOSITORY_B2:-} ]]; then
        echo "$RESTIC_REPOSITORY_B2"
      elif [[ -n ${B2_S3_ENDPOINT:-} && -n ${B2_BUCKET:-} ]]; then
        echo "s3:https://$B2_S3_ENDPOINT/$B2_BUCKET/nosso-lar"
      fi
      ;;
    hd) echo "$hd_mount/nosso-lar" ;;
    *)
      echo "Destino desconhecido: $1 (use b2 ou hd)." >&2
      return 1
      ;;
  esac
}

# Por que um destino não pode receber a cópia agora. Vazio quando pode.
unavailable() {
  if [[ -z ${RESTIC_PASSWORD:-} ]]; then
    echo not_configured
  elif [[ $1 == b2 ]]; then
    [[ -n $(repo b2) ]] || echo not_configured
  elif ! mountpoint -q "$hd_mount"; then
    # Sem o HD montado, gravar aqui encheria o disco do sistema.
    echo hd_absent
  elif ! ls "$hd_mount" >/dev/null 2>&1; then
    echo failed
  elif [[ ! -f $(repo hd)/config ]]; then
    echo not_configured
  fi
}

# Um só backup ou conferência de cada vez (o cron e o comando à mão).
lock() {
  exec 9>/work/.lock
  flock -w 3600 9 || {
    echo "Outro backup está rodando há mais de 1 hora." >&2
    exit 1
  }
}

previous_status() {
  jq -c . "$status_file" 2>/dev/null || echo '{}'
}

# Grava de uma vez, para quem lê nunca ver o arquivo pela metade.
write_status() {
  # `ok` é o dump e o B2. O HD tem a situação própria dele.
  jq '.ok = (.dump.ok == true and .b2.ok == true and .b2.check_ok != false)' <<<"$1" >"$status_file.tmp"
  chmod 644 "$status_file.tmp"
  mv "$status_file.tmp" "$status_file"
}
