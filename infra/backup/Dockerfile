# Contêiner de backup (ADR 0015). A base é a mesma versão maior do serviço postgres,
# para o pg_dump servir sempre para o banco da casa.
FROM restic/restic:0.20.0 AS restic

FROM postgres:17-alpine
RUN apk add --no-cache bash coreutils jq tzdata util-linux

COPY --from=restic /usr/bin/restic /usr/local/bin/restic

# supercronic: um cron que repassa as variáveis do contêiner aos comandos e escreve no log.
# Versão e soma conferidas em github.com/aptible/supercronic/releases. Só amd64.
RUN wget -q -O /usr/local/bin/supercronic \
      https://github.com/aptible/supercronic/releases/download/v0.2.52/supercronic-linux-amd64 \
 && echo "e618162b8c48b42027460defcfebf68349011c99c65e263a9965623a035be48f  /usr/local/bin/supercronic" | sha256sum -c - \
 && chmod +x /usr/local/bin/supercronic

COPY --chmod=755 backup.sh check.sh init.sh restic.sh /
COPY --chmod=644 lib.sh crontab /

# Não é um servidor de banco: o ponto de entrada da imagem do Postgres sai.
ENTRYPOINT []
CMD ["supercronic", "/crontab"]
