# infra

Docker Compose e scripts do servidor. O passo a passo está em `../docs/08-operacao.md`.

| Arquivo | O que é |
|---|---|
| `compose.yaml` | wireguard (wg-easy), traefik, api, postgres, ntfy e backup |
| `backup/` | Imagem do backup: dump, restic, cron e arquivo de situação |
| `traefik/dynamic.yml` | Rotas HTTPS para a API e o ntfy |
| `.env.example` | Variáveis, sem segredos |
| `scripts/criar-disco.sh` | Cria o disco cifrado, uma vez |
| `scripts/destravar.sh` | Abre o disco e sobe tudo depois de reiniciar |
| `scripts/testar-restauracao.sh` | Restaura a última cópia num Postgres descartável |
