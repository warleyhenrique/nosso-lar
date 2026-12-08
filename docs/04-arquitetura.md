# Arquitetura

Status: v1.0 (04/12/2026). Base: ADRs 0003, 0004, 0016, 0017, 0022, 0024, 0025, 0026, 0027, 0033.

## Visão de componentes

```
 Celular (fora de casa)                Mini PC Beelink T4 Pro (dedicado)
┌──────────────────────┐              ┌──────────────────────────────────────────┐
│ App Android           │  WireGuard   │ wireguard ── só a porta UDP aberta        │
│  Compose + Room       │═════════════▶│     │                                     │
│  SQLCipher, alarmes   │  túnel       │ traefik (HTTPS, Let's Encrypt via DNS)    │
│  WorkManager (sync)   │  dividido    │     ├── api  (Fastify, serve também a web)│
│  UnifiedPush ◀────────┼──────────────┼─────┤        │                            │
│  (app ntfy)           │              │     └── ntfy (push)                       │
└──────────────────────┘              │          │                                │
 Navegador (casa ou VPN)               │ postgres ◀┘   arquivos (volume próprio)   │
┌──────────────────────┐   HTTPS      │                                           │
│ Web React             │─────────────▶│ backup (restic + cron) ──▶ Backblaze B2   │
└──────────────────────┘              │                         └─▶ HD em casa     │
                                       └──────────────────────────────────────────┘
 Mini PC 1: Home Assistant (de fora, acessado pela mesma VPN)
```

- O app grava sempre no banco local e sincroniza em segundo plano.
- A web não tem banco local: chama a API direto.
- Tudo que é do servidor fica no mini PC 2. O Home Assistant segue no mini PC 1, sem integração por enquanto; a VPN do mini PC 2 também dá acesso a ele (ADR 0033).

## Repositório

Um repositório só (ADR 0024):

```
CLAUDE.md
docs/
contract/openapi.yaml     contrato da API, fonte da verdade
server/                   API Node + TypeScript + Fastify
web/                      React + TypeScript (Vite)
android/                  Kotlin + Compose + Room (Gradle)
infra/
  compose.yaml            os serviços abaixo
  .env.example            variáveis, sem segredos
  backup/                 scripts do restic e do arquivo de situação
  scripts/                instalar, atualizar, criar admin, restaurar
```

- `server/` e `web/` num workspace pnpm, com os tipos gerados do contrato num pacote compartilhado, `@lar/contract` (em `contract/`).
- `android/` gera o cliente da API a partir do mesmo `contract/openapi.yaml`. Dois módulos: `api-client` (Kotlin/JVM, pacote `lar.api`) e `app` (o aplicativo, pacote `lar.app`). O APK é montado no CI (ADR 0035).
- Código gerado não vai para o Git: é refeito a cada build, na máquina e no CI. O contrato é OpenAPI 3.0.3.
- Segredos nunca entram no repositório: `.env` real, chave de assinatura do APK e senha do restic ficam no servidor e no papel guardado em casa.

### Comandos

Precisa de Node 24.7 ou mais novo e pnpm (versão fixada no `package.json`). A parte Kotlin precisa de JDK 21 e Gradle 9.9.

| Comando | Faz |
|---|---|
| `pnpm install` | Instala as dependências |
| `pnpm generate` | Gera os tipos TypeScript a partir do contrato |
| `pnpm lint` | Confere o contrato (Redocly) e o TypeScript (ESLint) |
| `pnpm typecheck`, `pnpm test`, `pnpm build` | Gera os tipos e roda cada passo na API e na web |
| `gradle build` (em `android/`) | Gera o cliente Kotlin, roda o ktlint, compila e testa |

Os testes da API usam o Postgres de `DATABASE_URL`; sem essa variável, sobem um Postgres temporário (`embedded-postgres`).

O CI (`.github/workflows/ci.yml`) roda tudo isso em cada PR e em cada push na `main`.

## Servidor

### Serviços do Docker Compose

| Serviço | Imagem | Faz | Exposto para |
|---|---|---|---|
| `wireguard` | WireGuard (sugestão: wg-easy, com a tela de administração só na rede de casa) | VPN; gera o QR code de cada celular | Internet: só a porta UDP do WireGuard |
| `traefik` | Traefik v3 | HTTPS com certificado Let's Encrypt validado por DNS; encaminha para `api` e `ntfy` | Rede de casa e VPN, porta 443 |
| `api` | construída de `server/` | API REST, sync, arquivos, e os arquivos estáticos da web | Só via traefik |
| `ntfy` | ntfy | Push para os celulares (UnifiedPush) | Via traefik, em `push.<LAR_DOMAIN>`; a `api` publica pela rede interna |
| `postgres` | Postgres 17 | Banco | Só rede interna do Compose |
| `backup` | construída de `infra/backup/` | restic + cron, 03:00 todo dia | Sai só para o B2 (rede `backup-out`, sem porta publicada) |

Volumes: `pgdata`, `files` (os blobs), `ntfy-cache`, `wg-config`, `traefik-certs`, `backup-status`, `backup-work` (dump e cache do restic), `secrets`. O volume `files` e o `pgdata` ficam no disco de dados criptografado (ADR 0028). O `wg-config` fica fora dele (ADR 0033).

A web é servida pela própria `api` (build estático de `web/` em `/`, API em `/api`). Um contêiner a menos para manter.

### Máquina

Conferir na F0, antes de fechar os limites: processador, memória, disco e se o armazenamento interno comporta os arquivos da família por alguns anos. Se for pequeno, os volumes de dados vão para um SSD. A regra de aviso é disco em 80%.

### Organização da API

```
server/src/
  app.ts                  monta o Fastify, plugins, rotas
  cli.ts                  create-admin, reset-password
  web.ts                  serve o build estático de web/
  http/                   cabeçalhos de segurança e CSRF
  auth/                   login, pareamento, sessão web, PIN não (é local)
  permissions/            podeVer*, podeEditar*, podeVerSaude (uma função por regra)
  sync/                   envio, pull, change_log, sync seletivo
  files/                  upload, download, limpeza de blobs órfãos e miniaturas (sharp para foto, pdftoppm para PDF); lê a pasta de LAR_FILES_DIR
  modules/<modulo>/       rotas e regras de cada módulo
  status/                 lê o arquivo de situação do backup e o disco
  db/migrations/          migrações SQL versionadas, rodam ao subir
```

- Rotas sob `/api/v1`. Todo corpo validado contra o contrato.
- Fastify com validação por JSON Schema gerado do contrato.
- Postgres com migrações SQL simples (sem ORM pesado); o acesso fica num repositório por módulo.
- Logs em JSON no stdout, sem dado de saúde nem conteúdo de documento.

## App Android

| Camada | Escolha |
|---|---|
| Interface | Jetpack Compose, Material 3 com os tokens de `design/` (`ui/theme/`). Fontes em `res/font` e ícones Material Symbols como vetores gerados da mesma fonte (`android/tools/fontes.py`); nada baixado em execução |
| Estado | ViewModel + StateFlow, uma tela por rota de navegação |
| Banco | Room sobre SQLCipher. Chave no Android Keystore |
| Sync | WorkManager: periódico (15 min, com rede), ao abrir o app, ao receber push e depois de cada gravação local (com atraso curto) |
| Rede | Cliente gerado do OpenAPI; HTTPS para o domínio interno |
| Alarmes | AlarmManager com alarme exato (`USE_EXACT_ALARM`, permitido porque o app não vai para a Play Store) e reagendamento no `BOOT_COMPLETED` |
| Push | Biblioteca UnifiedPush; o distribuidor é o app ntfy, instalado em cada celular e apontado para o servidor de casa |
| Arquivos | Pasta interna do app, criptografada; cache com limite (`05-sync.md`) |
| Câmera e arquivos | Seletor do sistema e câmera do sistema; foto reduzida antes do envio |
| Versão mínima | Android 14 (API 34) |
| Atualização | O app compara a versão no sync e oferece baixar o APK do servidor (ADR 0029) |

Pacotes do app por módulo, espelhando o servidor: `pessoas`, `documentos`, `agenda`, `listas`, `tarefas`, `lembretes`, `hoje`, `ajustes`, e mais tarde `saude`.

## Web

- React + TypeScript com Vite. Roteamento por módulo.
- O PDF de um documento é desenhado pelo pdf.js (`pdfjs-dist`), empacotado no site. Os decodificadores de PDF escaneado vão em JavaScript, não em WebAssembly, para a CSP não precisar mudar.
- Estilo: Tailwind v4 compilado no build, com o tema de `design/tokens.md` (ADR 0039). Fontes (Nunito, Figtree, Source Code Pro) e ícones (Material Symbols Outlined) empacotados por `@fontsource` e servidos pela própria API: nada de CDN, por causa da CSP. Componentes base em `web/src/ui/`.
- Tipos e cliente gerados do contrato.
- Sessão por cookie `HttpOnly`, `Secure`, `SameSite=Strict` (`06-seguranca.md`).
- Sem modo offline nem service worker de cache de dados.
- Só admin e membro entram.

## Rede

### Endereços

| Coisa | Valor |
|---|---|
| IP do servidor na rede de casa | Fixo, por reserva no DHCP do roteador |
| Nome do servidor | Um nome num domínio próprio, por exemplo `casa.<dominio>`, com registro A apontando para o IP interno |
| Certificado | Let's Encrypt, validado por DNS (o provedor do domínio precisa ter API compatível com o Traefik) |
| Rede da VPN | Uma faixa privada só dela, por exemplo `10.13.13.0/24` |
| Porta aberta no roteador | Só a UDP do WireGuard |

### Túnel dividido e alcance (ADR 0033)

A configuração de cada celular no WireGuard:

- `AllowedIPs`, nos celulares da família: o IP do servidor (`/32`), o IP do Home Assistant (`/32`) e a faixa da VPN. No celular do Warley: a rede de casa e a faixa da VPN. Nada de `0.0.0.0/0`.
- O servidor impõe o mesmo limite por firewall, para cada celular.
- Um acesso por celular. Configuração nunca é copiada de um aparelho para outro.
- No app do Home Assistant, o endereço é o IP dele.
- Sem `DNS`: o celular continua usando o DNS de sempre. O nome do servidor resolve no DNS público para o IP interno.
- No Android, "VPN sempre ativa" ligada e "bloquear conexões sem VPN" desligada.

### O que testar na F0

1. **IP público ou CGNAT.** Comparar o IP WAN do roteador com o IP que um site de "qual é meu IP" mostra. Se forem diferentes, é CGNAT e entra o plano B (Headscale ou túnel parecido).
2. **Proteção contra DNS rebinding.** Alguns roteadores bloqueiam nomes públicos que apontam para IP interno. Se o nome não resolver no Wi-Fi de casa, liberar o domínio no roteador.
3. **VPN ligada dentro de casa.** Com a VPN sempre ligada, no Wi-Fi de casa o tráfego para o servidor sai pelo túnel e volta pelo roteador. Se o roteador não fizer esse retorno (NAT loopback), há duas saídas: um app de WireGuard que desliga o túnel no Wi-Fi de casa (o WG Tunnel, de código aberto, faz isso), ou um endpoint interno para quem está em casa.
4. **Bateria.** Medir o gasto de bateria de um dia com a VPN sempre ligada e o ntfy conectado.

## Fluxo de uma gravação no app

1. O usuário salva. O app grava no Room, marca a linha como pendente e atualiza a tela na hora.
2. O WorkManager agenda um sync em poucos segundos.
3. O sync envia as pendências, recebe as mudanças desde o cursor e aplica (`05-sync.md`).
4. A API grava, numera no `change_log` e manda um push para os celulares de quem pode ver aquele item, menos o que fez a mudança.
5. Os outros celulares acordam e sincronizam.

Sem rede ou sem VPN, o passo 3 em diante espera, e o app continua funcionando.
