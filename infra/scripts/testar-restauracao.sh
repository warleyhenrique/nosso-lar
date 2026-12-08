#!/usr/bin/env bash
# Teste de restauração: traz a última cópia, restaura o banco num Postgres descartável
# e confere os arquivos. Não mexe no banco da casa. Uso: sudo bash testar-restauracao.sh b2|hd
set -euo pipefail

destino=${1:?Uso: $0 b2|hd}
infra=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$infra"

banco=lar-restaura
# Dentro do contêiner de backup, em /work, que fica no disco cifrado.
pasta=/work/teste-restauracao
no_backup() { docker compose exec -T backup "$@"; }

limpar() {
  docker rm -f "$banco" >/dev/null 2>&1 || true
  no_backup rm -rf "$pasta" || echo "Apague à mão: $pasta no contêiner backup." >&2
}
trap limpar EXIT

SECONDS=0
no_backup rm -rf "$pasta"
echo "Baixando a última cópia de $destino..."
# Com a mesma trava do backup, para um não atrapalhar o outro.
no_backup flock -w 3600 /work/.lock /restic.sh "$destino" restore latest --host lar --target "$pasta"

echo "Subindo um Postgres descartável, em memória e sem rede..."
docker rm -f "$banco" >/dev/null 2>&1 || true
docker run -d --name "$banco" --network none --tmpfs /var/lib/postgresql/data:size=512m \
  -e POSTGRES_USER=lar -e POSTGRES_DB=lar -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 >/dev/null
# Por TCP: o servidor provisório da inicialização só atende pelo socket.
for tentativa in $(seq 60); do
  docker exec "$banco" pg_isready -q -h 127.0.0.1 -U lar -d lar && break
  [[ $tentativa -lt 60 ]] || { echo "O Postgres descartável não subiu." >&2; exit 1; }
  sleep 1
done

no_backup cat "$pasta/work/lar.dump" |
  docker exec -i "$banco" pg_restore -U lar -d lar --no-owner --exit-on-error

contar='select (select count(*) from person), (select count(*) from "user"), (select count(*) from device)'
restaurado=$(docker exec "$banco" psql -U lar -d lar -At -F ' ' -c "$contar")
agora=$(docker compose exec -T postgres psql -U lar -d lar -At -F ' ' -c "$contar")
echo "pessoas, usuários e celulares na cópia: $restaurado"
echo "pessoas, usuários e celulares agora:    $agora"
# Uma cópia sem ninguém não serve: o teste não conta.
read -r pessoas usuarios _ <<<"$restaurado"
if [[ $pessoas -eq 0 || $usuarios -eq 0 ]]; then
  echo "O banco restaurado está vazio. O teste NÃO foi registrado." >&2
  exit 1
fi
[[ $restaurado == "$agora" ]] || echo "ATENÇÃO: os números diferem. Confira se mudaram depois da cópia."

# Uma cópia de antes dos arquivos de documento não tem a tabela: não há o que conferir.
if [[ $(docker exec "$banco" psql -U lar -d lar -At -c "select to_regclass('attachment') is not null") == t ]]; then
  contar='select (select count(*) from document where deleted_at is null),
    (select count(*) from attachment where deleted_at is null)'
  echo "documentos e anexos na cópia: $(docker exec "$banco" psql -U lar -d lar -At -F ' ' -c "$contar")"
  echo "documentos e anexos agora:    $(docker compose exec -T postgres psql -U lar -d lar -At -F ' ' -c "$contar")"
  # O nome do arquivo é o hash dele: um ao acaso tem de conferir.
  hash=$(docker exec "$banco" psql -U lar -d lar -At     -c 'select blob_id from attachment where deleted_at is null order by random() limit 1')
  if [[ -n $hash ]]; then
    achado=$(no_backup sha256sum "$pasta/data/files/${hash:0:2}/$hash" | cut -d' ' -f1) || achado=
    if [[ $achado != "$hash" ]]; then
      echo "Um arquivo de documento não veio inteiro na cópia. O teste NÃO foi registrado." >&2
      exit 1
    fi
    echo "Um arquivo de documento ao acaso confere."
  fi
fi

# Os arquivos restaurados têm de ser iguais aos de agora, a não ser o que mudou depois da cópia.
diferencas=0
for par in files:data/files secrets:data/secrets; do
  no_backup diff -r "/data/${par%%:*}" "$pasta/${par#*:}" || diferencas=1
done
no_backup diff -r /vpn "$pasta/vpn" || diferencas=1
no_backup cmp /config/.env "$pasta/config/.env" || diferencas=1

tempo=$SECONDS
data=$(date +%F)
printf '{"date":"%s","destination":"%s","seconds":%d}\n' "$data" "$destino" "$tempo" |
  no_backup sh -c 'cat > /status/restore-test.json && chmod 644 /status/restore-test.json'

if [[ $diferencas -eq 0 ]]; then
  echo "Arquivos, VPN e .env iguais aos de agora."
else
  echo "ATENÇÃO: há diferenças acima. Confira se mudaram depois da cópia."
fi
echo "Restauração de $destino concluída em $tempo segundos ($data). Anote em docs/08-operacao.md."
