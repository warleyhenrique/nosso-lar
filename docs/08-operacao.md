# Operação

Como instalar, atualizar, fazer backup, restaurar e acompanhar o servidor no segundo Beelink T4 Pro. Escrito para o Warley seguir no terminal e para o Claude Code gerar os scripts de `infra/`.

Decisões por trás: ADR 0015, 0022, 0023, 0028, 0029. Arquitetura em `04-arquitetura.md`.

## Antes de instalar (F0)

Conferir e anotar aqui o resultado de cada item.

| Item | Como conferir | Resultado |
|---|---|---|
| Memória e disco do Beelink | `free -h`, `lsblk` | a preencher |
| IP público ou CGNAT | Comparar o IP WAN do roteador com o de um site "qual é meu IP" | a preencher |
| Roteador abre porta UDP | Painel do roteador | a preencher |
| NAT loopback | Ver `04-arquitetura.md`, teste 3 | a preencher |
| Proteção contra DNS rebinding | Ver `04-arquitetura.md`, teste 2 | a preencher |
| Domínio e provedor de DNS com API | Provedor compatível com o Traefik (Cloudflare, por exemplo) | a preencher |
| Conta no Backblaze B2 | Criar bucket privado e chave só para ele | a preencher |
| HD externo para o segundo backup | Formatado em ext4, com rótulo `backup-casa` | a preencher |
| Nobreak | Recomendado (`06-seguranca.md`) | a preencher |

Criar conta, comprar domínio ou nobreak é decisão do Warley. O Claude Code não faz nenhum desses passos.

## Instalação

### 1. Sistema

- Debian 13 (ou Ubuntu Server LTS) sem interface gráfica.
- Usuário `lar` com sudo, login por chave SSH só na rede de casa. Senha de SSH desligada.
- Reserva de IP no DHCP do roteador para o Beelink.
- Atualizações de segurança automáticas (`unattended-upgrades`), sem reinício automático.
- Fuso `America/Sao_Paulo`, NTP ligado.

### 2. Disco de dados cifrado

- Partição (ou disco) de dados com LUKS2, montada em `/srv/lar`. Ali ficam os volumes do Docker: `pgdata`, `files`, `ntfy-cache`, `wg-config`, `traefik-certs`, `backup-status`.
- Não entra no `/etc/crypttab` com abertura automática. Abre à mão (ver "Depois de uma queda de luz").
- Guardar a frase do LUKS em papel, junto da senha do restic.

### 3. Docker e o repositório

```
sudo apt install docker.io docker-compose-plugin git
git clone <repositório> /opt/lar
cd /opt/lar/infra
cp .env.example .env   # preencher à mão
```

Variáveis do `.env` (nomes; valores nunca no repositório):

| Variável | Para quê |
|---|---|
| `LAR_DOMAIN` | Nome do servidor, ex. `casa.<dominio>` |
| `LAR_HOME_NAME` | Nome da casa mostrado no pareamento. Sem ela, "Nosso Lar" |
| `LAR_LAN_IP` | IP fixo do Beelink na rede de casa |
| `LAR_VPN_SUBNET` | Faixa da VPN, ex. `10.13.13.0/24` |
| `LAR_DATA_DIR` | `/srv/lar` |
| `DNS_PROVIDER`, `DNS_API_TOKEN` | Validação do certificado |
| `ACME_EMAIL` | E-mail do Let's Encrypt |
| `POSTGRES_PASSWORD` | Senha do banco |
| `WG_HOST` | Endereço público para o WireGuard (IP ou nome) |
| `WG_ADMIN_PASSWORD_HASH` | Painel do wg-easy, só na rede de casa |
| `RESTIC_PASSWORD` | Chave do backup |
| `B2_ACCOUNT_ID`, `B2_ACCOUNT_KEY`, `B2_BUCKET` | Destino na nuvem |
| `BACKUP_HD_LABEL` | Rótulo do HD, `backup-casa` |

### 4. Subir

```
docker compose up -d
docker compose ps          # todos "healthy"
```

Cada serviço tem `healthcheck`. A API só fica pronta depois de rodar as migrações do banco.

### 5. Primeiro admin

```
docker compose exec api node dist/cli.js create-admin --login <login> --name "<nome>"
```

Mostra uma senha temporária uma vez. No primeiro login, a pessoa troca. O comando recusa se já houver um admin.

### 6. VPN de cada celular

1. No painel do wg-easy (`http://<LAR_LAN_IP>:51821`, só na rede de casa), criar um cliente por celular.
2. Conferir na configuração: `AllowedIPs` só com o IP do servidor `/32` e a faixa da VPN, sem `DNS` (ADR 0023).
3. No celular, instalar o app WireGuard (ou o WG Tunnel, se o teste de NAT loopback pedir) e ler o QR.
4. Android: Ajustes > Rede > VPN > ligar "VPN sempre ativa" e deixar **desligado** "Bloquear conexões sem VPN".
5. Instalar o app ntfy (distribuidor do UnifiedPush) e apontar para `https://<LAR_DOMAIN>/ntfy`.
6. Instalar o APK do Nosso Lar (ver "Atualizar o app") e parear (`06-seguranca.md`).

## Depois de uma queda de luz

O Beelink liga sozinho (configurar na BIOS: "ligar ao voltar a energia"), mas a partição de dados fica fechada.

```
ssh lar@<LAR_LAN_IP>
sudo cryptsetup open /dev/<particao> lar-dados
sudo mount /dev/mapper/lar-dados /srv/lar
cd /opt/lar/infra && docker compose up -d
```

Um script `infra/scripts/destravar.sh` faz os três passos e pede a frase. Até alguém destravar, os celulares seguem funcionando offline e os alarmes tocam. Ao voltar, sincronizam sozinhos.

## Atualizar

### Servidor

```
cd /opt/lar && git pull
cd infra && docker compose build && docker compose up -d
```

- As migrações rodam ao subir a API. Toda migração é só para frente e testada com uma cópia do banco de exemplo.
- Antes de atualizar, rodar um backup à mão (`docker compose exec backup /backup.sh`).
- A API mantém compatível o contrato do app da versão anterior. Quando não der, sobe `min_app_version` e o app velho mostra a tela de atualizar (`05-sync.md`).

### App (ADR 0029)

1. Gerar o APK assinado no computador do admin (`./gradlew assembleRelease`), com a chave fora do repositório.
2. Publicar no servidor:

```
docker compose exec api node dist/cli.js publish-apk /caminho/lar-1.4.0.apk
```

O comando lê `version_code` e `version_name` do APK, confere a assinatura com a chave já conhecida e grava em `app_release`.

3. No sync seguinte, cada celular vê que há versão nova e mostra o cartão "Tem uma versão nova do app". O botão baixa de `/api/v1/app/latest.apk` e abre o instalador do Android (permissão "instalar apps desconhecidos" para o Nosso Lar, pedida uma vez).

Perder a chave de assinatura obriga a desinstalar e reinstalar o app em todos os celulares (e parear de novo). Por isso ela vai no backup e a senha dela no papel.

## Backup (ADR 0015)

### O que entra

- Dump do Postgres (`pg_dump -Fc`), feito pelo container `backup` às 03:00.
- A pasta de arquivos (`/srv/lar/files`).
- A configuração do WireGuard e o `.env` (cifrados pelo restic, como todo o resto).
- A chave de assinatura do APK, copiada à mão uma vez para `/srv/lar/secrets/` (fora do repositório).

Não entra: o cache do ntfy e os certificados (são refeitos sozinhos).

### Para onde

| Destino | Quando | Observação |
|---|---|---|
| Backblaze B2 | Todo dia, 03:00 | Os primeiros 10 GB são grátis segundo o B2; acima disso, cobra por GB. Aviso no Hoje do admin ao passar de 10 GB |
| HD em casa | Todo dia, 03:00, se o HD estiver ligado | Se não estiver, o arquivo de situação registra "HD ausente" e o Hoje do admin avisa depois de 7 dias sem cópia no HD |

### Retenção

```
restic forget --keep-daily 30 --keep-monthly 12 --prune
```

Roda depois de cada backup, nos dois destinos. `restic check` uma vez por semana (domingo).

### Arquivo de situação

O script grava `/srv/lar/backup-status/status.json` ao fim de cada execução:

```json
{
  "finished_at": "2027-06-10T03:07:12-03:00",
  "ok": true,
  "b2": { "ok": true, "size_bytes": 3221225472, "snapshot": "a1b2c3d4" },
  "hd": { "ok": false, "reason": "hd_absent" },
  "last_restore_test": "2027-04-02",
  "disk": { "data_used_pct": 41 }
}
```

A API só lê esse arquivo (`status/`) para mostrar ao admin, em Ajustes, o último backup, o tamanho no B2, o último teste de restauração e o uso do disco. O app nunca faz backup.

## Restaurar

### Teste trimestral (obrigatório)

A cada três meses, num computador qualquer ou num container separado:

1. `restic -r <b2> snapshots` e escolher o mais recente.
2. `restic restore latest --target /tmp/teste-lar`.
3. Subir um Postgres descartável, `pg_restore` do dump e conferir: número de pessoas, de documentos e um arquivo aberto ao acaso.
4. Registrar a data: `docker compose exec api node dist/cli.js mark-restore-test`.
5. Apagar a pasta de teste.

Se passar de 100 dias sem teste, o Hoje do admin avisa.

### Restauração de verdade (máquina nova)

1. Instalar sistema, disco cifrado e Docker (passos 1 a 3 da instalação).
2. Restaurar o último snapshot (do HD se estiver à mão, senão do B2) para `/srv/lar`.
3. Restaurar o banco com `pg_restore` no container `postgres` antes de subir a API.
4. `docker compose up -d`.
5. Os celulares continuam pareados (os tokens estão no banco). A VPN volta se o `wg-config` foi restaurado e o IP público não mudou.

Tempo alvo: uma tarde. Anotar aqui o tempo real do primeiro teste.

## Acompanhar

O que o admin vê no Hoje (cartão de aviso, só para admin):

| Aviso | Quando |
|---|---|
| Backup falhou | `ok: false` no arquivo de situação, ou sem execução há mais de 36 h |
| B2 acima de 10 GB | `size_bytes` acima de 10 GB |
| HD sem cópia há 7 dias | `hd.ok` falso há 7 dias |
| Disco em 80% | `data_used_pct` ≥ 80 |
| Teste de restauração atrasado | Mais de 100 dias |
| Certificado perto de vencer | Menos de 14 dias (o Traefik renova sozinho; o aviso só aparece se falhar) |

Logs:

- `docker compose logs api --since 1h` para olhar à mão.
- Logs da API em JSON, sem corpo de requisição, sem tokens e sem conteúdo de saúde (`06-seguranca.md`). Rotação do Docker: 10 MB por arquivo, 5 arquivos.

## Rotinas

| Quando | O quê | Quem |
|---|---|---|
| Todo dia, 03:00 | Backup e retenção | Automático |
| Toda semana | `restic check`; atualizações de segurança do sistema | Automático |
| Todo mês | Olhar o cartão de situação em Ajustes | Admin |
| A cada 3 meses | Teste de restauração | Admin |
| Todo ano | Renovar o domínio | Admin |
| Ao trocar de celular | Revogar o antigo, criar cliente novo na VPN, parear | Admin e a pessoa |

## Comandos do CLI da API

| Comando | Para quê |
|---|---|
| `create-admin` | Primeiro admin |
| `reset-password --user <login>` | Admin que esqueceu a senha |
| `publish-apk <arquivo>` | Publicar versão nova do app |
| `mark-restore-test` | Registrar o teste trimestral |
| `revoke-device --device <id>` | Revogar um celular sem abrir a web |
| `seed-sample-family` | Carregar a família de exemplo (só em ambiente de teste; recusa se já houver dados) |
