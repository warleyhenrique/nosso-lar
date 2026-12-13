# Operação

Como instalar, atualizar, fazer backup, restaurar e acompanhar o servidor no segundo Beelink T4 Pro. Escrito para o Warley seguir no terminal e para o Claude Code gerar os scripts de `infra/`.

Decisões por trás: ADR 0015, 0022, 0028, 0029, 0033. Arquitetura em `04-arquitetura.md`.

## Antes de instalar (F0)

Conferir e anotar aqui o resultado de cada item.

| Item | Como conferir | Resultado |
|---|---|---|
| Memória e disco do Beelink | `free -h`, `lsblk` | Memória: 3,3 GiB (2,6 GiB livres) e 3,7 GiB de swap, em 04/12/2026. Disco: eMMC interna de 58,3 GB; LVM com 55,2 GB, dos quais 27,6 GB no sistema (`/`) e 27,6 GB livres no grupo `ubuntu-vg` (`vgs`). Em `/`, 11 GB usados de 28 GB (41%), depois de remover projetos antigos |
| IP público ou CGNAT | Comparar o IP WAN do roteador com o de um site "qual é meu IP" | IP público fixo (informado pelo Warley em 04/12/2026). Conferido: é o mesmo do WAN do roteador, sem CGNAT |
| Roteador abre porta UDP | Painel do roteador | Sim (IPv4 Port Mapping). A 51820/UDP já é usada pela VPN do Home Assistant, então o Nosso Lar precisa de outra porta externa |
| NAT loopback | Ver `04-arquitetura.md`, teste 3 | Funciona: com a VPN ligada no Wi-Fi de casa, o Home Assistant abre (04/12/2026) |
| Proteção contra DNS rebinding | Ver `04-arquitetura.md`, teste 2 | Não bloqueia: o roteador resolve `lar.quintaldigital.app.br` para o IP interno (04/12/2026) |
| Domínio e provedor de DNS com API | Provedor compatível com o Traefik (Cloudflare, por exemplo) | `quintaldigital.app.br`, registrado, com DNS na Cloudflare. O Nosso Lar fica em `lar.quintaldigital.app.br` |
| Conta no Backblaze B2 | Criar bucket privado e chave só para ele | Feito em 05/12/2026: bucket `nosso-lar-backup`, privado, "Keep only the last version", Object Lock desligado, endpoint `s3.us-east-005.backblazeb2.com` |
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

- Criar com `sudo bash infra/scripts/criar-disco.sh ubuntu-vg 25G` (volume `lar-cifrado` no grupo LVM).
- Partição (ou disco) de dados com LUKS2, montada em `/srv/lar`. Ali ficam os volumes do Docker: `pgdata`, `files`, `ntfy-cache`, `traefik-certs`, `backup-status`, `backup-work`, `secrets` (na F0.2, só `pgdata` e `traefik-certs`; o `ntfy-cache` chega na F0.6).
- Com o disco travado essas pastas não existem, e o Compose não sobe quem depende delas.
- O `wg-config` fica fora dessa partição, em `LAR_VPN_DIR` (ADR 0033).
- Não entra no `/etc/crypttab` com abertura automática. Abre à mão (ver "Depois de uma queda de luz").
- Guardar a frase do LUKS em papel, junto da senha do restic.

### 3. Docker e o repositório

O repositório é privado. No servidor, gere uma chave só para ele (`ssh-keygen -t ed25519 -f ~/.ssh/nosso_lar`) e cadastre a parte pública no GitHub, em Settings > Deploy keys, **sem** permissão de escrita.

```
sudo apt install docker.io docker-compose-v2 git   # só em máquina nova, sem Docker
sudo install -d -o "$USER" /opt/lar
GIT_SSH_COMMAND='ssh -i ~/.ssh/nosso_lar' git clone git@github.com:warleyhenrique/nosso-lar.git /opt/lar
git -C /opt/lar config core.sshCommand 'ssh -i ~/.ssh/nosso_lar'
cd /opt/lar/infra
cp .env.example .env && chmod 600 .env   # preencher à mão
```

Antes de subir, deixar o Docker publicar portas no IP da rede de casa mesmo que ele ainda não exista no boot. Sem isso a VPN pode não voltar:

```
echo 'net.ipv4.ip_nonlocal_bind=1' | sudo tee /etc/sysctl.d/90-lar.conf && sudo sysctl --system
```

Carregar no boot os módulos `iptables` que o wg-easy usa (no Ubuntu 26.04 o sistema usa `nftables` e não os carrega sozinho):

```
printf '%s\n' ip_tables iptable_filter iptable_nat | sudo tee /etc/modules-load.d/lar.conf && sudo systemctl restart systemd-modules-load
```

Variáveis do `.env` (nomes; valores nunca no repositório):

| Variável | Para quê |
|---|---|
| `LAR_DOMAIN` | Nome do servidor, ex. `lar.<dominio>` |
| `LAR_HOME_NAME` | Nome da casa mostrado no pareamento. Sem ela, "Nosso Lar" |
| `LAR_LAN_IP` | IP fixo do Beelink na rede de casa |
| `LAR_VPN_DIR` | Pasta do `wg-config`, fora do disco cifrado, ex. `/var/lib/lar/wg-config` |
| `WG_PORT` | Porta UDP aberta no roteador, ex. `51830` |
| `LAR_DATA_DIR` | `/srv/lar` |
| `DNS_API_TOKEN` | Token da Cloudflare (Zone/Zone/Read e Zone/DNS/Edit) para validar o certificado |
| `ACME_EMAIL` | E-mail do Let's Encrypt |
| `ACME_CA_SERVER` | Só no primeiro teste: `https://acme-staging-v02.api.letsencrypt.org/directory` |
| `POSTGRES_PASSWORD` | Senha do banco |
| `NTFY_PUBLISH_TOKEN` | Token com que a API publica no ntfy (ver "Push"). Vazio deixa o push desligado |
| `RESTIC_PASSWORD` | Chave do backup |
| `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET`, `B2_S3_ENDPOINT` | Destino na nuvem (API do B2 compatível com S3, a recomendada pelo restic) |
| `BACKUP_HD_DIR` | Pasta acima do ponto de montagem do HD, `/var/lib/lar/hd` |

### 4. Subir

```
docker compose up -d
docker compose ps          # "healthy"; o wireguard fica só "running" se não informar saúde
```

Cada serviço tem `healthcheck`. A API só fica pronta depois de rodar as migrações do banco.

### 5. Primeiro admin

A partir da F0.3.

```
docker compose exec api node dist/cli.js create-admin --login <login> --name "<nome>"
```

Mostra uma senha temporária uma vez. No primeiro login, a pessoa troca. O comando recusa se já houver um admin. O login tem de 3 a 64 letras minúsculas, números ou ponto.

Depois, abrir `https://<LAR_DOMAIN>/` e entrar.

A `POSTGRES_PASSWORD` vai dentro do endereço do banco: usar só letras e números (o `openssl rand -hex 32` do `.env.example` já serve). Num servidor que já tem banco, mudar o `.env` não muda a senha do Postgres: se a atual tiver outros caracteres, trocar primeiro no banco (`ALTER USER lar PASSWORD ...`) e depois no `.env`.

### 6. VPN de cada celular

Uma vez só, no painel do wg-easy (`http://<LAR_LAN_IP>:51821`, só na rede de casa):

- No assistente inicial, criar o usuário do painel (senha só no papel), informar o IP público como endereço e `WG_PORT` como porta.
- Admin > Interface: mudar a faixa (CIDR) para `10.13.13.0/24` (a `10.8.0.0/24` é da VPN antiga) e ligar o firewall por cliente. A faixa muda **antes** de criar qualquer cliente.
- Admin > Hooks: acrescentar ao fim do PostUp `iptables -I INPUT -i wg0 -p tcp --dport 51821 -j DROP;` e ao PostDown `iptables -D INPUT -i wg0 -p tcp --dport 51821 -j DROP;`, para nenhum celular abrir o painel pela VPN.
- Admin > Config: deixar o DNS vazio.
- No roteador, redirecionar a `WG_PORT` UDP para o servidor.

O firewall por cliente é marcado como experimental pelo wg-easy: o teste 9 de `06-seguranca.md` é obrigatório. O host precisa ter `iptables`.

| Celular | Allowed IPs | Firewall Allowed IPs |
|---|---|---|
| Do Warley | rede de casa, `10.13.13.0/24` | rede de casa |
| Da família | IP do servidor `/32`, IP do Home Assistant `/32`, `10.13.13.0/24` | `<LAR_LAN_IP>:443/tcp`, `<IP do Home Assistant>:8123/tcp` |

Nos celulares da família, o firewall libera só as portas usadas, para não expor o SSH e o painel.

O servidor e o Home Assistant veem todos os celulares da VPN com um mesmo endereço, o do container. No Home Assistant, o bloqueio por IP após senhas erradas atingiria a família toda; um limite de SSH por rede de casa recusaria quem vem pela VPN.

1. No painel, criar um cliente por celular.
2. Conferir na configuração: `AllowedIPs` conforme o celular (`04-arquitetura.md`, "Túnel dividido e alcance"), sem `DNS` (ADR 0033), e a regra de firewall correspondente no servidor.
3. No celular, instalar o app WireGuard (ou o WG Tunnel, se o teste de NAT loopback pedir) e ler o QR.
4. Android: Ajustes > Rede > VPN > ligar "VPN sempre ativa" e deixar **desligado** "Bloquear conexões sem VPN".
5. Preparar o distribuidor, **antes** de abrir o Nosso Lar: instalar o app ntfy pelo F-Droid (sem Firebase); em Settings > Default server, pôr `https://push.<LAR_DOMAIN>`; em Settings > Manage users, entrar com o usuário deste celular (ver "Push"); e deixar o ntfy sem restrição de bateria.
6. Instalar o APK do Nosso Lar (ver "Atualizar o app") e parear (`06-seguranca.md`).

### 7. Push (ntfy)

A partir da F0.6.

1. Na Cloudflare, criar o registro A `push.<LAR_DOMAIN>` apontando para `LAR_LAN_IP`, em "DNS only". Conferir que o nome resolve no Wi-Fi de casa (DNS rebinding).
2. Em disco criado antes da F0.6: `sudo mkdir /srv/lar/ntfy-cache`.
3. `docker compose up -d --wait ntfy && docker compose up -d --force-recreate traefik`. O Traefik precisa ser recriado para ler o `dynamic.yml` novo.
4. Criar o usuário da API e o token. O primeiro comando pede uma senha que ninguém vai usar: pôr uma longa e aleatória.

```
docker compose exec ntfy ntfy user add lar-api
docker compose exec ntfy ntfy access lar-api 'up*' write-only
docker compose exec ntfy ntfy token add lar-api
```

5. Pôr o token (`tk_…`) em `NTFY_PUBLISH_TOKEN` no `.env` e rodar `docker compose up -d --wait api`.
6. Criar um usuário por celular (a senha é a que vai no app ntfy dele):

```
docker compose exec ntfy ntfy user add celular-ana
docker compose exec ntfy ntfy access celular-ana 'up*' read-only
```

Ao trocar ou perder um celular: `docker compose exec ntfy ntfy user del celular-ana` e criar de novo para o aparelho novo.

Os usuários ficam no `ntfy-cache`, que não entra no backup: numa máquina nova, repetir os passos 4 a 6.

Nunca ligar o log do ntfy em `debug` ou `trace`: ele registra as mensagens.

### 8. Preparar o backup

A partir da F0.7. Faça com o disco destravado.

**Antes, fora do servidor** (criar conta é passo do Warley):

1. No Backblaze B2: bucket **privado**, Object Lock desligado, ciclo de vida **"Keep only the last version"** (sem isso, o que o restic apaga continua guardado e cobrado). Em "Caps & Alerts", um limite de gasto baixo.
2. Application key **restrita a esse bucket**, com leitura e escrita (a retenção precisa apagar). Guardar o `keyID`, a `applicationKey` (aparece uma vez só) e o endpoint S3 do bucket.
3. Gerar a senha do restic (`openssl rand -hex 16`) e **anotar no papel antes** de criar o repositório, junto da frase do LUKS. Sem ela, o backup não abre. É uma só para o B2 e o HD.

**No servidor:**

```
cd /opt/lar/infra
# em disco criado antes da F0.7
sudo install -d /srv/lar/backup-status
sudo install -d -m 700 /srv/lar/files /srv/lar/secrets /srv/lar/backup-work
# a API roda como o usuário 1000 (o `node` da imagem) e é quem grava os arquivos
sudo chown 1000:1000 /srv/lar/files
sudo mkdir -p /var/lib/lar/hd/backup-casa
nano .env    # RESTIC_PASSWORD, B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_S3_ENDPOINT
# a chave de assinatura do APK (ADR 0035), antes da primeira cópia
sudo install -m 600 <caminho-do-arquivo>.p12 /srv/lar/secrets/
docker compose build backup && docker compose up -d backup
docker compose exec backup /init.sh b2
docker compose exec backup /backup.sh
```

**HD (quando houver).** Formatar **apaga tudo** o que está nele; conferir o dispositivo com `lsblk` antes. A linha no `fstab` faz o Linux montar o HD sozinho; `nofail` deixa a máquina ligar sem ele.

```
sudo mkfs.ext4 -L backup-casa /dev/<particao-do-hd>
sudo chattr +i /var/lib/lar/hd/backup-casa    # sem o HD, ninguém grava na pasta
echo 'LABEL=backup-casa /var/lib/lar/hd/backup-casa ext4 nofail,x-systemd.device-timeout=5s 0 2' | sudo tee -a /etc/fstab
sudo systemctl daemon-reload && sudo mount /var/lib/lar/hd/backup-casa
cd /opt/lar/infra && docker compose exec backup /init.sh hd && docker compose exec backup /backup.sh
```

Antes de desligar o cabo do HD, desmontar: `sudo umount /var/lib/lar/hd/backup-casa`. Depois de religar: `sudo mount /var/lib/lar/hd/backup-casa`.

## Depois de uma queda de luz

O Beelink liga sozinho (configurar na BIOS: "ligar ao voltar a energia"), mas a partição de dados fica fechada. A VPN volta sozinha, e com ela o acesso ao Home Assistant (ADR 0033). Os outros serviços só sobem depois de destravar: nenhum pode iniciar gravando em `/srv/lar` desmontado.

```
ssh <usuario>@<LAR_LAN_IP>
sudo bash /opt/lar/infra/scripts/destravar.sh
```

O script abre o disco (pede a frase), monta e sobe os serviços. Até alguém destravar, os celulares seguem funcionando offline e os alarmes tocam. Ao voltar, sincronizam sozinhos.

## Teste da F0.2

Regras: a VPN antiga (51820) não é tocada até o fim; manter uma segunda sessão SSH aberta e teclado e monitor por perto; não mexer em sshd, firewall do host, fstab ou crypttab.

| # | Fazer | Esperado |
|---|---|---|
| 0 | Só consultar: `snap list docker`, `ip -br a`, `ls /lib/modules/$(uname -r)/kernel/net/ipv4/netfilter/`, `sudo vgs`, `dig NS <dominio> +short`, `dig <LAR_DOMAIN> +short` | Docker não é snap; portas 443, 51821 e `WG_PORT` livres; zona na Cloudflare; o nome resolve no Wi-Fi de casa (DNS rebinding). Registro `lar` em "DNS only" |
| 1 | CI do PR | Job "Servidor em contêiner" verde |
| 2 | `criar-disco.sh`, clone e `.env` com `ACME_CA_SERVER` de teste | `/srv/lar` montado |
| 3 | `sudo umount /srv/lar && sudo cryptsetup close lar-dados`, depois `docker compose up -d postgres` | Erro "bind source path does not exist" e `/srv/lar` vazio. Voltar com `destravar.sh` |
| 4 | Assistente do painel (seção 6) e `docker compose exec wireguard wg show` | Porta igual a `WG_PORT`; `iptables -S` mostra as regras. Se o módulo `iptables` legado faltar, parar aqui |
| 5 | `docker run --rm --network lar_vpn curlimages/curl -sk --resolve <LAR_DOMAIN>:443:<LAR_LAN_IP> https://<LAR_DOMAIN>/api/v1/hello` | JSON do hello. Se der timeout, o container da VPN não alcança o Traefik: ajustar a rede no Compose |
| 6 | Certificado de teste emitido: apagar `acme.json`, esvaziar `ACME_CA_SERVER`, `docker compose up -d traefik` | `curl` na rede de casa com certificado válido |
| 7 | Roteador: redirecionar `WG_PORT`/UDP | Desfazer: apagar a regra |
| 8 | Um cliente do Warley e um de família, em dados móveis e depois no Wi-Fi de casa (NAT loopback) | Testes 8 e 9 de `06-seguranca.md`; a navegação sai pela operadora |
| 9 | `sudo reboot` com o disco travado, depois `destravar.sh` | Antes: VPN e Home Assistant funcionam, postgres e traefik parados. Depois: tudo no ar |
| 10 | Só se tudo passou: desligar a VPN antiga e apagar a regra 51820 | |

Resultados em 04/12/2026: passos 0, 2, 4, 6 e 7 feitos, com certificado verdadeiro. Do 8, com o celular do Warley em dados móveis o `hello` abre pela VPN com certificado válido e não abre sem ela, e a navegação sai pela operadora; com um celular de teste da família, o Home Assistant abriu e o roteador e o painel não. Teste 8 pelo IPv6, partindo de outra rede: a porta 22 não respondeu. Passo 9 feito: com o disco travado, VPN e API subiram sozinhas, postgres e traefik ficaram parados e `/srv/lar` vazio; o `destravar.sh` subiu tudo. Falta: o 443 com um celular da família, o passo 10 e a opção da BIOS.

## Teste da F0.3

No servidor, com a branch da fatia:

| # | Fazer | Esperado |
|---|---|---|
| 1 | `docker compose build && docker compose up -d --wait` | API `healthy`, migrações no log |
| 2 | Medir o Argon2 (comando abaixo) | Perto de 250 ms |
| 3 | `create-admin` (seção 5) | Senha temporária uma vez |
| 4 | Abrir `https://<LAR_DOMAIN>/` pela VPN ou em casa e entrar | Tela "Crie sua senha" |
| 5 | Tentar uma senha curta e uma comum; depois uma boa | As duas recusadas; a boa entra na casa (hoje, em Listas) |
| 6 | Sair; entrar com a senha nova e com a temporária | Só a nova entra |
| 7 | Deixar a aba parada 16 min | Volta sozinha para Entrar, avisando |
| 8 | Errar a senha 5 vezes | Espera de 1 min |
| 9 | Com a web aberta, `reset-password --user <login>` | A sessão aberta cai no próximo uso |

```
docker compose exec api node -e "import('./dist/auth/password.js').then(async (p)=>{const t=Date.now();for(let i=0;i<5;i++)await p.hashPassword('medida-de-tempo');console.log((Date.now()-t)/5,'ms')})"
```

Resultados: Argon2 com 64 MB e 3 passadas levou 450 ms por cálculo no Beelink; baixou para 2 passadas e a nova medida foi 326,8 ms, aceita. Em 04/12/2026, informado pelo Warley: entrar, trocar a senha temporária, sair e entrar com a nova (passos 3, 4 e 6), a sessão parada fechar (7) e a espera depois de 5 erros (8) funcionaram. As recusas de senha curta ou comum (5) e o `reset-password` (9) não foram informados no servidor; estão cobertos pelos testes automatizados.

## Teste da F0.4

No servidor, com a branch da fatia (dentro do tmux, se estiver pela VPN):

```
cd /opt/lar && git fetch && git checkout f0-4-app-conectar-e-parear && git pull
cd infra && docker compose exec -T postgres pg_dump -U lar -Fc lar > ~/antes-f0-4.dump
docker compose build api && docker compose up -d --wait api
docker compose logs api --since 5m | grep 0002_device
```

Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

O APK sai no artefato `nosso-lar-apk` da execução mais recente do CI (ADR 0035). Baixar no celular, extrair e permitir "instalar apps desconhecidos".

| # | Fazer | Esperado |
|---|---|---|
| 1 | VPN ligada, abrir o app e digitar o `LAR_DOMAIN` | Lista de quem tem usuário. Sem a VPN, fora de casa, pede para ligá-la |
| 2 | Escolher o nome, senha, nome do celular, PIN e digital | Início com "Conectado à casa." |
| 3 | Sair do app por 30 s e voltar; depois por 70 s | Sem PIN; com PIN ou digital |
| 4 | Errar o PIN 5 vezes | Espera de 30 s |
| 5 | Na web, Família | O celular aparece, com versão e último acesso |
| 6 | "Desconectar" na web e abrir o app | "Este celular foi desconectado da casa." |
| 7 | Parear de novo e instalar um APK mais novo por cima | Continua pareado |
| 8 | Ler o logcat no celular (marcas `NossoLar` e `AndroidRuntime`) | Sem erros, sem token nem senha |

Resultados: em 04/12/2026, o Warley informou que os passos 1 a 8 funcionaram no celular dele, com o Beelink na branch da fatia.

## Teste da F0.5

No servidor, com a branch da fatia (dentro do tmux, se estiver pela VPN):

```
cd /opt/lar && git fetch && git checkout f0-5-sync-de-pessoa && git pull
cd infra && docker compose exec -T postgres pg_dump -U lar -Fc lar > ~/antes-f0-5.dump
docker compose build api && docker compose up -d --wait api
docker compose logs api --since 5m | grep 0003_sync
```

A migração é só para frente: para voltar atrás, é preciso restaurar o `antes-f0-5.dump`. Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

Instalar o APK do CI por cima do da F0.4.

| # | Fazer | Esperado |
|---|---|---|
| 1 | Abrir o app depois de instalar | Continua pareado, pede o PIN |
| 2 | Com a VPN ligada, olhar a tela Família | Ana e as pessoas que já existiam; "Sincronizado às …" |
| 3 | Ligar o modo avião (em casa, só desligar a VPN pode não cortar o acesso) e cadastrar "Vó Helena", sem marcar "Mora na casa" | Aparece na hora em "De fora da casa"; em instantes, "1 mudança esperando a VPN" |
| 4 | Desligar o modo avião, ligar a VPN e puxar a tela para baixo | A faixa some |
| 5 | Na web, Família | Vó Helena aparece |
| 6 | Na web, cadastrar "Davi"; puxar a tela no app | Davi chega ao celular |
| 7 | No app, mudar o telefone de uma pessoa e esperar sem puxar | Em poucos segundos, o telefone aparece na web (depois de recarregar) |
| 8 | Ler o logcat (marcas `NossoLar` e `AndroidRuntime`) | Sem erros, sem token e sem dados de pessoas |

Se a faixa aparecer com a VPN desligada mas o Wi-Fi ligado, o app tenta de novo sozinho em 30 s a alguns minutos depois de a VPN voltar.

Resultados: em 05/12/2026, o Warley informou que testou no servidor e no celular e que está tudo certo.

## Teste da F0.6

No servidor, com a branch da fatia (dentro do tmux, se estiver pela VPN), depois do DNS (seção 7, passo 1):

```
cd /opt/lar && git fetch && git checkout f0-6-push && git pull
cd infra && docker compose exec -T postgres pg_dump -U lar -Fc lar > ~/antes-f0-6.dump
sudo mkdir -p /srv/lar/ntfy-cache
docker compose build api && docker compose up -d --wait postgres api ntfy
docker compose up -d --force-recreate traefik
```

Depois, os passos 4 a 6 da seção 7. A migração é só para frente. Depois do merge: `git checkout main && git pull` e os mesmos `build` e `up`.

| # | Fazer | Esperado |
|---|---|---|
| 1 | Com a VPN, abrir `https://push.<LAR_DOMAIN>/v1/health` | `{"healthy":true}`, certificado válido |
| 2 | Preparar o app ntfy (seção 6, passo 5) e instalar o APK do CI por cima | Continua pareado; sem aviso sobre o ntfy no Início |
| 3 | Na web, Família > pessoa > Celulares | "Avisos na hora: Sim" no celular |
| 4 | Tirar o Nosso Lar dos recentes (sem "forçar parada"), apagar a tela e, na web, cadastrar "Teste Push". Esperar 10 s, **ligar o modo avião** e só então abrir o app | "Teste Push" já está lá |
| 5 | No servidor: `docker compose logs api --since 2m` | `push enviado` e, logo depois, um `GET /api/v1/sync/changes` do celular |
| 6 | Mudar uma pessoa no próprio celular e olhar o log | Nenhum push para ele; com um segundo celular, só o outro recebe |
| 7 | Repetir o 4 com a tela apagada há mais de 30 min | Anotar se chega e em quanto tempo |
| 8 | Com a VPN desligada no celular, mudar algo na web; ligar a VPN | O app sincroniza sozinho |
| 9 | Deixar o ntfy conectado 10 min | Não fica reconectando |
| 10 | Um dia inteiro com a VPN e o ntfy | Anotar o gasto de bateria (teste 4 de `04-arquitetura.md`) |
| 11 | Se houver como ler o logcat (marcas `NossoLar` e `AndroidRuntime`) | "push recebido"; sem endereço, token nem dados |

Quando não funciona:

| Sintoma | O que conferir |
|---|---|
| "A casa não aceitou o endereço do ntfy" no app | O "Default server" do ntfy e o `NTFY_PUBLISH_TOKEN` no `.env`. Depois, fechar e abrir o Nosso Lar |
| `push enviado` no log da API e o celular não sincroniza | Ligar "Record logs" no ntfy e copiar (nunca "upload", que publica num site de terceiros). `403 User not authorized`: o usuário em "Manage users" falta ou está com outra URL; corrigir e forçar a parada do ntfy |

Resultados: em 05/12/2026, com um celular, o Warley informou que a pessoa criada na web chegou sem abrir o app (passo 4). No caminho, a casa recusou o primeiro endereço (resolvido ajustando o ntfy do celular) e o ntfy deu 403 até o usuário ser acertado em "Manage users". Com um segundo celular ainda não testado, e sem resultado dos passos 6 a 11.

## Teste da F0.7

No servidor, com a branch da fatia (dentro do tmux, se estiver pela VPN), com a conta do B2 e a senha no papel prontas (seção 8):

```
cd /opt/lar && git fetch && git checkout f0-7-backup && git pull
```

Depois, os comandos da seção 8. Depois do merge: `git checkout main && git pull` e `docker compose build backup && docker compose up -d backup`.

| # | Fazer | Esperado |
|---|---|---|
| 1 | `docker compose ps backup` e `docker compose logs backup` | `running`, sem erros |
| 2 | `/init.sh b2` e `/backup.sh` (seção 8) | "Repositório de b2 criado"; "b2: cópia … guardada"; "hd: sem cópia (hd_absent)" |
| 3 | `cat /srv/lar/backup-status/status.json` | `ok: true`, com `snapshot` e `size_bytes` |
| 4 | Painel do B2, no bucket | A pasta `nosso-lar/` com arquivos |
| 5 | `docker compose exec -e RESTIC_PASSWORD= backup /restic.sh b2 snapshots`, digitando a senha **do papel** quando pedir | Lista a cópia: o papel está certo. Se não pedir a senha, avisar |
| 6 | `sudo bash scripts/testar-restauracao.sh b2` | Números iguais, "Arquivos, VPN e .env iguais"; anotar o tempo |
| 7 | No dia seguinte: `docker compose logs backup --since 24h` | Uma execução às 03:00 |
| 8 | (com HD) desmontar, `/backup.sh`, montar de novo, `/backup.sh` | Primeiro `hd_absent` com o B2 certo; depois o HD recebe a cópia |
| 9 | Com o 6 certo: `rm ~/antes-f0-*.dump` | Somem as cópias do banco sem cifra |

Daqui em diante, o dump de antes de atualizar é o backup à mão, e não mais um `pg_dump` na pasta do usuário.

Resultados em 05/12/2026, no servidor, com a saída mostrada pelo Warley: repositório criado no B2; primeira cópia (`ea92c219`) com `ok: true` e `hd_absent`; a senha digitada listou a cópia (passo 5); a restauração trouxe 5 pessoas, 1 usuário e 3 celulares, os mesmos números do banco da casa, com arquivos, VPN e `.env` iguais, em **9 segundos** (banco ainda pequeno, sem documentos). Falta conferir: a execução sozinha às 03:00 (7), o HD (8) e apagar os dumps antigos (9).

Na primeira tentativa o `.env` tinha o nome errado do bucket e o `init.sh` falhou com `client.MakeBucket: not entitled`. Depois de mudar o `.env`, é preciso recriar o contêiner (`docker compose up -d backup`). A linha "repository does not exist" antes de criar o repositório é normal.

## Teste da F1.1c

No servidor, com a branch da fatia (dentro do tmux, se estiver pela VPN):

```
cd /opt/lar && git fetch && git checkout f1-1c-foto && git pull
cd infra && docker compose exec backup /backup.sh
sudo chown 1000:1000 /srv/lar/files
docker compose build api && docker compose up -d --wait api
```

Sem o `chown`, a API não sobe e o log diz o que rodar. A migração é só para frente. Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

| # | Fazer | Esperado |
|---|---|---|
| 1 | Na web, cadastrar o que faltar da família de exemplo, com foto em cada um | Foto no avatar da tabela e do detalhe, com o anel da cor |
| 2 | Ainda com o app antigo: puxar a tela e editar o telefone do Davi | Sincroniza normal; a foto do Davi continua na web |
| 3 | Instalar o app 0.9.0 por cima | Continua pareado, e as fotos do passo 1 aparecem |
| 4 | Modo avião; na Clara, "Usar a câmera" | Aparece na hora; "1 mudança esperando a VPN" |
| 5 | Voltar a rede e a VPN, puxar a tela | A faixa some; na web (recarregar), a foto nova |
| 6 | Contar `sudo find /srv/lar/files -type f \| wc -l`, trocar a foto da Vó Helena pela galeria, contar de novo | O número não cresce |
| 7 | Na web, escolher um `.pdf` renomeado para `.jpg` | "Só dá para usar foto JPG ou PNG." |
| 8 | Criar "Teste Foto" com foto e apagar | Some da web e do celular; o arquivo some da pasta |
| 9 | Com o segundo celular, se houver | As fotos chegam |
| 10 | `docker compose exec backup /backup.sh` e `sudo bash scripts/testar-restauracao.sh b2` | "Arquivos, VPN e .env iguais" |
| 11 | Logcat (marcas `NossoLar` e `AndroidRuntime`) | Sem erros e sem token |

## Teste da F1.2a

No servidor, com a branch da fatia (dentro do tmux, se estiver pela VPN):

```
cd /opt/lar && git fetch && git checkout f1-2a-listas && git pull
cd infra && docker compose exec -T postgres pg_dump -U lar -Fc lar > ~/antes-f1-2a.dump
docker compose build && docker compose up -d --wait
docker compose logs api --since 5m | grep 0007_lists
```

A migração é só para frente. Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

Instalar o APK do CI por cima do atual, nos dois celulares.

| # | Fazer | Esperado |
|---|---|---|
| 1 | Na web, Ana monta a "Mercado" | Os itens chegam ao celular do Bruno |
| 2 | No Bruno, modo avião: marcar, adicionar um "Leite" repetido, reordenar, "Limpar pegos" e "Desfazer", fechar e reabrir o app | Tudo funciona sem rede e continua depois de reabrir |
| 3 | Na web, Ana desmarca um item | |
| 4 | Bruno volta à rede | A web e os dois celulares terminam iguais |
| 5 | Abrir o teclado numa lista | Sem espaço sobrando acima da barra de baixo |

Resultados: em 05/12/2026, o Warley informou que está tudo certo.

## Teste da F1.2b

**Antes de instalar o APK**, atualizar o servidor para a branch da fatia (dentro do tmux, se estiver pela VPN). Sem isso, a casa não soma o uso dos favoritos.

```
cd /opt/lar && git fetch && git checkout f1-2b-favoritos-pedidos-imprimir && git pull
cd infra && docker compose exec backup /backup.sh
docker compose build && docker compose up -d --wait
```

Sem migração. Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

Depois, instalar o APK do CI por cima do atual.

| # | Fazer | Esperado |
|---|---|---|
| 1 | Na web, na "Mercado", pôr leite, pão, ovos e café com a estrela e depois apagar ovos e café da lista (critério 3) | "Sempre compramos" mostra ovos e café |
| 2 | Tocar em "ovos" em "Sempre compramos", na web e no app | Entra na lista com a quantidade salva |
| 3 | No app, sem rede, marcar e desmarcar o mesmo item (que não é favorito) até a terceira marcação | "… já foi 3 vezes. Pôr em sempre compramos?"; com "Agora não", não pergunta de novo |
| 4 | No app, toque longo num item | "Pôr em" ou "Tirar de sempre compramos" |
| 5 | Voltar a rede | Os favoritos chegam à web; o mais pego vem primeiro |
| 6 | Na web, "Imprimir" (critério 6) | Aba nova com a caixa de impressão; só os abertos, com caixas, em preto e branco, sem os botões na prévia |

O pedido de criança (critério 5) só tem teste automatizado: o login de criança é da F4.

Resultados: em 05/12/2026, o Warley informou que todos os testes da fatia deram certo. Ficou anotado que o favorito é difícil de achar e que o visual das telas ainda está fraco.

## Teste da F1.3a

**Antes de instalar o APK**, atualizar o servidor para a branch do servidor da fatia (dentro do tmux, se estiver pela VPN). Um servidor antigo recusa as tarefas do celular.

```
cd /opt/lar && git fetch && git checkout f1-3a-tarefas-servidor && git pull
cd infra && docker compose exec backup /backup.sh
docker compose build && docker compose up -d --wait
```

Há migração (`0008_tasks.sql`): o backup vem antes. Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

Depois, instalar o APK do CI por cima do atual. Os testes do app vêm primeiro; os da web, na tabela seguinte.

| # | Fazer | Esperado |
|---|---|---|
| 1 | Abrir a aba Tarefas | "Nenhuma tarefa. Comece pelo que se repete: lixo, contas, mochila." e o botão "Nova tarefa" |
| 2 | Criar "Levar o lixo" para o Bruno, hoje, com hora, etiqueta casa | Aparece no bloco do Bruno com o prazo e o avatar |
| 3 | No outro celular, puxar a tela para baixo | A tarefa chega |
| 4 | Criar uma com prazo de ontem | "Atrasada", em vermelho e com ícone |
| 5 | "Por data" e "Por etiqueta"; tocar numa etiqueta | Os blocos mudam e o filtro vale |
| 6 | Sem rede, um celular marca a tarefa e o outro muda o título; voltar a rede (critério 7) | Os dois mostram feita e com o título novo |
| 7 | Abrir uma feita hoje e tocar em "Desmarcar" | Volta a aberta |
| 8 | Criar para um grupo, marcar (critério 3, sem repetição) | Feita para o grupo, com "feito por" quem marcou |
| 9 | Apagar uma tarefa | Pede confirmação e some dos dois |

A regra da criança (critério 8) só tem teste automatizado: o login de criança é da F4.

Resultados: em 06/12/2026, o Warley informou que os testes da parte do app deram certo. Antes disso, o servidor tinha sido voltado para a `main` antes do merge: com o banco já migrado, o sync do celular dava erro e o app mostrava falta de conexão. Só volte o servidor para a `main` depois de os PRs da fatia serem mesclados.

### Web

A parte da web não tem migração. Para testar antes do merge, pôr o servidor na branch dela (dentro do tmux, se estiver pela VPN):

```
cd /opt/lar && git fetch && git checkout f1-3a-tarefas-web && git pull
cd infra && docker compose build && docker compose up -d --wait
```

Depois do merge: `git checkout main && git pull` e o mesmo `build` e `up`.

| # | Fazer | Esperado |
|---|---|---|
| W1 | Abrir Tarefas no menu da web | As tarefas da casa, ou "Nenhuma tarefa" com "Nova tarefa" |
| W2 | Criar uma para o Bruno e puxar a tela do celular dele para baixo | A tarefa chega ao celular |
| W3 | Criar "Assinar a agenda escolar" e "Arrumar a mochila" com a etiqueta escola; escolher "Por etiqueta" (critério 6) | O bloco "escola" tem as duas |
| W4 | Criar uma para o grupo "filhos" e marcar na web (critério 3, sem repetição) | Feita, com "feito por" quem marcou, na web e nos celulares |
| W5 | Um celular sem rede marca uma tarefa; na web, mudar o título dela; voltar a rede, puxar no outro celular e voltar à aba da web (critério 7) | Nos três: feita e com o título novo |
| W6 | Desmarcar na web uma feita hoje | Volta a aberta, também nos celulares |
| W7 | Criar uma com prazo de ontem | "Atrasada: ontem", em vermelho e com ícone |
| W8 | Apagar na web | Pede confirmação e some dos três |

Resultados: em 07/12/2026, com o servidor na branch da web, o Warley testou e autorizou o merge, sem relatar falhas.

### F1.3b Repetição de tarefas

Há migração (`0009_task_recurrence.sql`): o backup vem antes. O servidor e o APK dos dois celulares são atualizados juntos, porque o app anterior não marca tarefa com repetição.

| # | Fazer | Esperado |
|---|---|---|
| R1 | Criar as tarefas da casa que se repetem (o lixo toda quinta, a mochila de segunda a sexta, a comida do cachorro todo dia para "filhos") | Chegam ao outro celular, com o ícone e o texto da repetição |
| R2 | Criar uma semanal com o prazo de uma semana atrás e tocar em "Pular esta" (critério 2) | Aparece atrasada; sai a mais antiga e vem a seguinte |
| R3 | Marcar a de hoje (critérios 1 e 3) | A linha passa para a próxima, e "Feitas" mostra quem fez |
| R4 | Os dois celulares sem rede marcam a mesma ocorrência; voltar a rede | Fica uma só, sem aviso, igual nos dois e na web |
| R5 | Um celular sem rede marca; na web, mudar o título; voltar a rede (critério 7) | Nos três: marcada e com o título novo |
| R6 | No dia seguinte, tentar desmarcar uma conclusão de ontem | Não dá para desmarcar |
| R7 | Mudar a repetição de uma tarefa que já tem conclusões | O prazo salta para hoje ou depois, e as "Feitas" ficam |

A fatia fica pronta depois de uma semana de uso na casa, sem marcação perdida nem em dobro. Não conta como perda marcar sem rede uma tarefa que, enquanto isso, deixou de repetir: essa marcação é descartada.

### F1.4a Eventos e etiquetas

Há migração (`0010_agenda.sql`): o backup vem antes. O servidor e o APK dos dois celulares são atualizados juntos.

| # | Fazer | Esperado |
|---|---|---|
| E1 | Criar no app a natação quarta e sexta, 17:00 às 18:00, até uma data (critério 1) | Aparece nos dois celulares e na web, nos dois dias, com a cor de quem participa |
| E2 | Cancelar "Só este" numa sexta (critério 2) | Some só aquele dia, em todos |
| E3 | "Este e os próximos" mudando o horário para 17:30 (critério 3) | Antes fica 17:00, daí em diante 17:30 |
| E4 | Criar a etiqueta "natação", usar num evento e numa tarefa, depois apagar | Some do evento e da tarefa, que ficam |
| E5 | Filtrar a semana por "escola" (critério 7) | Só o que tem a etiqueta |
| E6 | Os dois celulares sem rede: um cria um evento, o outro muda o local de outro; voltar a rede (critério 8) | As duas mudanças nos dois e na web |
| E7 | Mudar o fuso de um celular para Lisboa e abrir um evento (critério 9) | Hora convertida e "em São Paulo" com o horário original |

### F1.5 Lembretes

Há migração (`0011_reminders.sql`, só acrescenta): o backup vem antes. O servidor e o APK dos dois celulares são atualizados juntos. Na primeira abertura, o app pede para mandar notificações: aceitar nos dois.

| # | Fazer | Esperado |
|---|---|---|
| L1 | Criar um lembrete para daqui a 5 minutos, avisando Ana e Bruno, esperar chegar aos dois e ligar o modo avião nos dois | Toca nos dois na hora |
| L2 | Com a rede ligada (VPN), tocar "Feito" num deles | A notificação some no outro em até 10 s |
| L3 | Repetir e tocar "Dispensar" num só | Some só nele |
| L4 | "Adiar 10 min" | Volta a tocar 10 minutos depois, só naquele celular |
| L5 | Criar uma tarefa para quem usa o outro celular, com prazo e "No prazo" | Aparece em Lembretes dos dois como "da tarefa"; "Feito" marca a tarefa |
| L6 | Criar um evento com os dois e "30 min antes"; depois mudar o horário dele | Toca no horário novo, sem mexer no lembrete |
| L7 | Reiniciar um celular antes de um lembrete e destravar | Toca na hora |
| L8 | Desligar as notificações do app no Android e abrir Lembretes | Aviso de atenção com "Ligar" |

### F1.6a Documentos: dados e validade

Há migração (`0012_documents.sql`, só acrescenta): o backup vem antes. O servidor e o APK dos dois celulares são atualizados juntos, porque o APK antigo não conhece documentos. Usar documentos de verdade da casa só no servidor da casa, nunca em prints ou no PR.

| # | Fazer | Esperado |
|---|---|---|
| D1 | No app, em Mais → Documentos, criar o RG de alguém com número, com o celular em modo avião; depois ligar a rede | Aparece na hora; depois chega ao outro celular e à web |
| D2 | Tocar no documento e em "Copiar" no número; colar em outro app | O número é colado |
| D3 | Com um documento aberto, tentar tirar um print | O Android não deixa |
| D4 | Criar uma CNH com validade para daqui a 40 dias | Entra em "Vencendo" com "vence em 40 dias", no app e na web |
| D5 | Criar um documento seu com validade para amanhã e antecedência de 1 dia, antes das 09:00; esperar as 09:00 | Chega um aviso sem som ("... vence amanhã"); tocar nele, depois do PIN, abre o documento |
| D6 | Abrir Lembretes no dia do aviso | A linha diz "validade do documento", leva ao documento e não tem "Apagar" |
| D7 | Em Lembretes com "Só os meus", no celular de quem não é o dono do documento | O aviso do outro adulto não aparece |
| D8 | Apagar um documento pela web e sincronizar os celulares | Some dos dois, junto com o aviso dele |
| D9 | Em "Tipos", criar um tipo com 15 dias; tentar criar outro com o mesmo nome | O primeiro entra; o segundo é recusado |

### F1.6b Documentos: arquivos

Há migração (`0013_attachments.sql`, só acrescenta): o backup vem antes. O servidor pode ser atualizado antes do APK. A imagem da API passa a levar o `pdftoppm`.

| # | Fazer | Esperado |
|---|---|---|
| D10 | No celular do Bruno em modo avião, criar um documento com foto e número; ligar a rede | Aparece na hora com a foto; depois chega ao celular da Ana e à web, com miniatura |
| D11 | No celular da Ana, abrir a carteirinha de um filho e ligar "Manter offline"; modo avião; abrir o arquivo | Abre sem conexão |
| D12 | Em modo avião, abrir um arquivo nunca aberto | "Esse arquivo não está neste celular…", sem erro técnico |
| D13 | Bruno abre a CNH da Ana no celular; Ana olha "Quem abriu" na web | Bruno, o celular dele e a hora |
| D14 | Bruno, em modo avião, abre um arquivo já baixado; liga a rede | Depois do sync, aparece em "Quem abriu" com a hora em que abriu |
| D15 | Na web, como Ana, ligar "Manter offline" num arquivo | Em até 1 min o celular da Ana o tem; o do Bruno não muda |
| D16 | Em Ajustes, pôr o limite em 250 MB e abrir arquivos grandes até passar | Os abertos há mais tempo saem; o mantido offline fica; se só ele passa, aviso em Ajustes |
| D17 | Trocar o arquivo de um documento; trocar de novo | O novo é o principal; "Versão anterior" mostra só a imediatamente anterior, com a data |
| D18 | Na web, arrastar o mesmo PDF para dois documentos | Os dois abrem; na pasta de arquivos do servidor entra um só |
| D19 | Apagar pela web um documento com arquivo | Some dos dois celulares, com o arquivo e o aviso; o arquivo sai da pasta do servidor |
| D20 | Com um arquivo aberto, tentar tirar um print | O Android não deixa |
| D21 | Compartilhar um arquivo com outro app; fechar e reabrir o Nosso Lar | O outro app abre; a cópia temporária não fica |
| D22 | Na web, enviar um `.docx` e um PDF de mais de 20 MB | "Só dá para guardar PDF, JPG ou PNG." e "O arquivo tem N MB…" |
| D23 | Abrir um PDF na web com o console do navegador aberto | Nenhuma recusa de CSP |
| D24 | Rodar o teste de restauração (abaixo) | O número de documentos confere e um arquivo ao acaso também |

## Teste da F1.7

Não há migração. A API ganha uma pasta montada (`backup-status`, somente leitura): atualizar com `docker compose up -d --build` já a recria. O servidor pode ser atualizado antes do APK.

| # | Fazer | Esperado |
|---|---|---|
| H1 | Abrir o app e a web | Abrem no Hoje, com a saudação e a data |
| H2 | Como Ana, olhar o cartão "Administração" no celular e na web | Mostra o que estiver pendente (o HD sem cópia, enquanto não houver HD); sem pendência, o cartão não aparece |
| H3 | Como Bruno, olhar o Hoje | Não existe cartão "Administração" |
| H4 | Trocar para "Só eu" e fechar o app | Só o que é meu; ao reabrir, a escolha continua |
| H5 | Marcar uma tarefa pelo Hoje e tocar em "Desfazer" | Volta a aberta, nos celulares e na web |
| H6 | Desligar as notificações do Nosso Lar no Android e abrir o Hoje | O aviso com "Ligar" |
| H7 | Em modo avião, abrir o Hoje; depois ligar a rede e puxar para baixo | Funciona com os dados do celular; atualiza ao puxar |
| H8 | Abrir cada opção de "Adicionar" | Cada uma abre o formulário novo do módulo |
| H9 | Usar o Hoje de manhã por alguns dias | É a primeira tela que a família abre |

## Teste da F1.8a

Antes: o servidor atualizado (backup à mão primeiro) e a versão A (a primeira com a F1.8a) instalada à mão nos dois celulares.

| # | O que fazer | O que esperar |
|---|---|---|
| U1 | Gerar a versão B ("Run workflow" na `main`) e publicar | "Publicada a versão X (N)" |
| U2 | Publicar o mesmo arquivo de novo | Recusa: "A versão N não é mais nova que a publicada (N)." |
| U3 | No celular da Ana, abrir o app com a VPN ligada | No Hoje, "Tem uma versão nova do app" com "Atualizar" |
| U4 | Tocar em "Atualizar" e permitir a instalação | O instalador do Android atualiza o app; ele pede o PIN e os dados continuam lá |
| U5 | Repetir no celular do Bruno | O mesmo |
| U6 | Na web, Família > Celulares | Os dois mostram a versão B |
| U7 | Um lembrete marcado antes da atualização | Toca na hora |

## Teste da F1.8b

Sem migração. Atualizar primeiro o servidor e depois instalar o APK novo pelo aviso do próprio app.

| # | Fazer | Esperado |
|---|---|---|
| S1 | Como admin, abrir Ajustes na web | "Servidor da casa" e "Backup" com os números de `cat /srv/lar/backup-status/status.json` |
| S2 | Como admin, Mais > Ajustes no celular, depois de puxar o Hoje | Os mesmos dados, a hora da situação, a versão deste celular e "Sincronizado às" |
| S3 | Ligar o modo avião e abrir Ajustes | A cópia guardada, com a hora dela |
| S4 | Como membro, Ajustes na web e no app | Sem "Servidor da casa" e sem "Backup"; na web, os celulares dele com a versão |
| S5 | Na web como membro, abrir `https://<LAR_DOMAIN>/api/v1/server/status` | `{"error":"forbidden"}` |
| S6 | Passar o membro a admin, puxar o Hoje no celular dele, voltá-lo a membro e puxar de novo | No meio ele vê o servidor; no fim some, inclusive em modo avião |
| S7 | Publicar um APK novo (`publish-apk`) | A versão publicada muda; "Tem uma versão nova do app" aparece em Ajustes |
| S8 | Rodar `docker compose exec backup /backup.sh` e recarregar Ajustes | "Último backup" passa para agora |
| S9 | Abrir Família no app | Sem "Sincronizado às"; a faixa de mudanças esperando continua quando há pendência sem conexão |

## Teste da F1.9b

Tem migração (0021): a quantidade guardada em itens e favoritos vai para o fim do texto ("Leite" e "2" viram "Leite 2") e a coluna fica vazia. Se um favorito ficar com o mesmo texto de outro ("Leite" com "2" e "Leite 2"), os dois viram um só, com o uso somado; o script de volta separa de novo. Antes de atualizar, abrir o app em todos os celulares com internet, até nenhum ter mudança esperando (uma quantidade mudada no celular e ainda não enviada pode chegar à casa depois da migração e ir duas vezes para o texto), e rodar o backup à mão. O servidor vai primeiro; o APK anterior continua sincronizando (a casa junta ao texto a quantidade que ele mandar), e o novo vem pelo aviso do próprio app.

| # | Fazer | Esperado |
|---|---|---|
| Q1 | Antes de atualizar, anotar dois itens e um favorito com quantidade | — |
| Q2 | Atualizar o servidor e puxar a lista no celular ainda com o APK anterior | Os anotados aparecem com a quantidade no fim do texto e o campo "Qtd." vazio |
| Q3 | No APK anterior, pôr um item com quantidade | Na web e no outro celular, ele chega com a quantidade no texto |
| Q4 | Instalar o APK novo e abrir Listas | Um só campo, preso embaixo, que sobe com o teclado; a contagem "N para pegar, M pegos." com a barra embaixo; "Pegos · M" |
| Q5 | Pôr "Leite" com "leite" já aberto | "leite já está na lista", com "Entendi"; o texto fica no campo |
| Q6 | Na web, adicionar, editar e imprimir | Sem campo de quantidade; a impressão mostra só o texto |
| Q7 | Uma ida ao mercado com a tela nova | Marcar, desmarcar e "Limpar pegos" como antes |

### Voltar a F1.9b

A migração guarda o texto e a quantidade de antes em `list_quantity_backup`. Há dois jeitos de voltar:

1. **Restaurar o backup feito antes de atualizar** (como em "Restauração de verdade", passo 3). Perde o que a família mudou depois, em tudo.
2. **Desfazer só a migração**, sem perder nada do resto. Na pasta `infra`:

```
docker compose stop api
docker compose exec -T postgres psql -U lar -d lar -v ON_ERROR_STOP=1 < ../server/scripts/revert-0021-list-quantity.sql
cd /opt/lar && git checkout <commit anterior à F1.9b>
cd infra && docker compose build && docker compose up -d
```

O script volta o texto e a quantidade dos itens e favoritos que ninguém mudou depois da migração, e a mudança vai aos celulares. O que foi mudado depois fica como está, com a quantidade no texto. Um favorito que a migração juntou a outro de mesmo texto ("Leite" com "2" e "Leite 2") volta, com o uso que tinha, e esse uso sai do outro; só não volta se, depois da migração, alguém criou um favorito com o texto dele. No fim, o script apaga a `list_quantity_backup` e tira a 0021 de `schema_migration`: subir a versão nova outra vez roda a migração de novo. O APK novo funciona com o servidor anterior (ele só deixa de mandar a quantidade).

Um texto de 120 caracteres com quantidade fica maior que 120 depois da migração; a casa aceita, e só ao editar o item o limite volta a valer.

## Atualizar

### Servidor

```
# se estiver conectado pela VPN, rodar dentro do tmux
cd /opt/lar && git pull
cd infra && docker compose build && docker compose up -d
# se infra/traefik/dynamic.yml mudou:
docker compose up -d --force-recreate traefik
```

- As migrações rodam ao subir a API. Toda migração é só para frente e testada com uma cópia do banco de exemplo.
- Antes de atualizar, rodar um backup à mão (`docker compose exec backup /backup.sh`).
- A API mantém compatível o contrato do app da versão anterior. Quando não der, sobe a constante `MIN_APP_VERSION_CODE` (`server/src/app-release/signer.ts`) e o app velho mostra a tela de atualizar (`05-sync.md`).

### App (ADR 0029)

1. Baixar o `nosso-lar-N.apk` (artefato `nosso-lar-apk`) de um build **da `main`**. Os builds de PR também são assinados, mas não se publicam. Para gerar uma versão sem mudar nada: Actions > CI > "Run workflow" na `main`.
2. Levar ao servidor (do computador: `scp nosso-lar-N.apk nosso-lar:`).
3. No servidor, na pasta `infra`, publicar pela entrada padrão (o contêiner não enxerga os arquivos do servidor):

```
docker compose exec -T api node dist/cli.js publish-apk - < ~/nosso-lar-N.apk
```

O comando confere a assinatura com a chave já conhecida e recusa uma versão igual ou menor que a publicada. Depois grava em `app_release` e responde "Publicada a versão X (N)".

4. No sync seguinte, cada celular mostra no Hoje "Tem uma versão nova do app". O botão "Atualizar" baixa de `/api/v1/app/latest.apk` e abre o instalador do Android (na primeira vez, o Android pede para permitir que o Nosso Lar instale apps).

O número da versão é o número da execução do workflow "CI". Renomear ou recriar o `ci.yml` zera a contagem, e os celulares deixam de aceitar atualizações: não fazer.

Perder a chave de assinatura obriga a desinstalar e reinstalar o app em todos os celulares (e parear de novo). Por isso ela vai no backup e a senha dela no papel.

## Backup (ADR 0015)

### O que entra

- Dump do Postgres (`pg_dump -Fc`), feito pelo container `backup` às 03:00 em `/srv/lar/backup-work` (disco cifrado) e apagado depois da cópia. Se o dump falhar, nada é enviado.
- A pasta de arquivos (`/srv/lar/files`).
- A configuração do WireGuard (`LAR_VPN_DIR`, que o container `backup` monta só para leitura) e o `.env` (cifrados pelo restic, como todo o resto).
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

Roda depois de cada backup, nos dois destinos (com `--host lar --group-by host --prune`). `restic check` uma vez por semana (domingo, 04:30).

Backup à mão: `docker compose exec backup /backup.sh`. Ver as cópias: `docker compose exec backup /restic.sh b2 snapshots` (ou `hd`).

### Arquivo de situação

O script grava `/srv/lar/backup-status/status.json` ao fim de cada execução:

```json
{
  "finished_at": "2027-06-10T03:07:12-03:00",
  "ok": true,
  "dump": { "ok": true },
  "b2": { "ok": true, "size_bytes": 3221225472, "snapshot": "a1b2c3d4",
          "last_ok_at": "2027-06-10T03:06:40-03:00", "check_ok": true, "checked_at": "2027-06-06T04:31:02-03:00" },
  "hd": { "ok": false, "reason": "hd_absent", "last_ok_at": "2027-06-01T03:07:02-03:00" },
  "last_restore_test": "2027-04-02",
  "disk": { "data_used_pct": 41 }
}
```

- `ok`: o dump e o B2 deram certo, e a última conferência do B2 não falhou. O HD tem a situação própria.
- `reason`: `hd_absent`, `not_configured` (falta no `.env` ou o repositório não foi criado) ou `failed`.
- `last_ok_at`: a última cópia que deu certo naquele destino. Numa falha, `snapshot` e `size_bytes` continuam sendo os dela.
- `last_restore_test`: vem do `restore-test.json`, gravado pelo script de teste e copiado no backup seguinte.

A partir da F1.7, a API só lê esse arquivo: monta a pasta `backup-status` como somente leitura (`LAR_STATUS_DIR`) e responde `GET /server/status`, só para admin, com os avisos do cartão Administração do Hoje. Desde a F1.8b a resposta traz também os dados do último backup, e Ajustes mostra o último backup, o B2, o HD, o último teste de restauração e o uso do disco (`modulos/ajustes.md`). O arquivo em si continua em `/srv/lar/backup-status/status.json`. O app nunca faz backup.

## Restaurar

Se, depois de restaurar, o download do app responder que não achou o arquivo, publicar de novo o mesmo APK (`publish-apk`): ele repõe o arquivo.

### Teste trimestral (obrigatório)

A cada três meses, no servidor:

```
sudo bash /opt/lar/infra/scripts/testar-restauracao.sh b2
```

O script baixa a última cópia para o disco cifrado, restaura o banco num Postgres descartável (em memória e sem rede), compara o número de pessoas, usuários e celulares e os arquivos com os de agora, grava a data em `restore-test.json`, mostra o tempo e apaga o que baixou. O banco da casa não é tocado. Compara também o número de documentos e de anexos e confere o hash de um arquivo de documento escolhido ao acaso.

Se passar de 100 dias sem teste, o Hoje do admin avisa (F1).

### Restauração de verdade (máquina nova)

1. Instalar sistema, disco cifrado e Docker (passos 1 a 3 da instalação).
2. Com a senha do papel e uma chave do B2 (criar outra no painel se preciso), restaurar o último snapshot (do HD se estiver à mão, senão do B2) para uma pasta **dentro do disco cifrado**. Num terminal de administrador (`sudo -i`; um `sudo` na frente de cada comando perderia as variáveis), com o pacote `restic` instalado:

```
export AWS_ACCESS_KEY_ID=<keyID> AWS_SECRET_ACCESS_KEY=<applicationKey>
restic -r s3:https://<endpoint>/<bucket>/nosso-lar restore latest --target /srv/lar/restaurado
cd /srv/lar/restaurado
cp config/.env /opt/lar/infra/.env
cp -a data/files data/secrets /srv/lar/
cp -a vpn/. <LAR_VPN_DIR>/        # antes de subir o Compose: a VPN usa as mesmas chaves
```

3. Restaurar o banco antes de subir a API:

```
cd /opt/lar/infra && docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U lar -d lar --no-owner --exit-on-error < /srv/lar/restaurado/work/lar.dump
rm -rf /srv/lar/restaurado        # tem o banco, o .env e as chaves
```

4. `docker compose up -d`.
5. Os celulares continuam pareados (os tokens estão no banco). A VPN volta se o `wg-config` foi restaurado e o IP público não mudou.

Tempo alvo: uma tarde. O primeiro teste de restauração (05/12/2026, só o banco e a configuração, pelo script) levou 9 segundos; uma máquina nova inteira ainda não foi restaurada.

## Acompanhar

O que o admin vê no Hoje (cartão de aviso, só para admin):

| Aviso | Quando |
|---|---|
| Backup falhou | `ok: false` no arquivo de situação, ou sem execução há mais de 36 h |
| B2 acima de 10 GB | `size_bytes` acima de 10.000.000.000 (GB decimal, como o B2 cobra) |
| HD sem cópia há 7 dias | `hd.last_ok_at` há 7 dias ou mais, ou nenhuma cópia até hoje |
| Disco em 80% | `data_used_pct` ≥ 80 |
| Teste de restauração atrasado | Mais de 100 dias, ou nenhum teste anotado |
| Certificado perto de vencer (ainda não feito) | Menos de 14 dias. Fica fora da F1.7: para ler a validade, a API precisaria do `acme.json`, que guarda as chaves privadas |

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
| `publish-apk <arquivo \| ->` | Publicar versão nova do app (`-` lê da entrada padrão) |
| `revoke-device --device <id>` | Revogar um celular sem abrir a web |
| `seed-sample-family` | Carregar a família de exemplo (só em ambiente de teste; recusa se já houver dados) |
