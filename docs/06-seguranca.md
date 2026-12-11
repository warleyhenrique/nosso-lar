# Segurança

Como o sistema protege os dados da família: quem entra, como cada celular se liga à casa, o que fica criptografado e o que acontece ao apagar.

Decisões por trás: ADR 0001, 0003, 0019, 0028, 0031, 0033. Quem vê o quê está em `02-permissoes.md`.

## Ameaças que importam

O sistema é de uma família, numa rede de casa, sem acesso pela internet aberta. As ameaças que guiam este documento:

| Ameaça | Defesa principal |
|---|---|
| Celular perdido ou roubado | PIN ou digital, banco e arquivos criptografados, revogar o celular pela web |
| Alguém da casa abrindo o que não deve (saúde de outro adulto) | Regra na API, sync seletivo, mascaramento, teste por caso |
| Criança mexendo no celular do pai ou da mãe | PIN do app; saúde pede de novo após 15 min |
| Servidor exposto na internet | Só a porta do WireGuard aberta; API só dentro da VPN |
| Celular com root | Aceito (ADR 0036): um app com root alcança o token e os dados. Dar root só a apps conhecidos; desconectar pela web se houver suspeita |
| Mini PC roubado ou disco descartado | Disco de dados criptografado; backup criptografado; chaves novas na VPN, que ficam fora do disco criptografado (ADR 0033) |
| Perder tudo (disco morre, casa pega fogo) | Backup diário no B2 e num HD (`08-operacao.md`) |

Fora de alcance, e dito com honestidade (ADR 0019): quem administra o servidor tem acesso técnico ao banco. A regra de privacidade da saúde vale dentro do app, não contra o dono da máquina.

## Contas e senhas

- Só o admin cria usuários, em Família. Não existe cadastro aberto.
- O login tem de 3 a 64 letras minúsculas, números ou ponto.
- A senha tem no mínimo 10 caracteres. Sem regra de maiúscula ou símbolo. No máximo 256. A API recusa as 10.000 senhas mais comuns (lista embutida no servidor, `server/src/auth/NOTICE.md`), uma lista curta de senhas óbvias em português e qualquer senha que contenha o login. A comparação ignora maiúsculas. A senha é normalizada (Unicode NFC) antes de contar e de guardar.
- Guardada com **Argon2id** (`password_hash`), parâmetros: 64 MB de memória, 2 passadas, paralelismo 1 (começou em 3 passadas; no Beelink deu 450 ms). Usa o `crypto.argon2` do Node (24.7 ou mais novo) e guarda no formato PHC; quando os parâmetros mudam, o hash é refeito no login seguinte. No máximo 2 cálculos ao mesmo tempo, por causa da memória. Medir no Beelink na F0 e ajustar para cerca de 250 ms por login.
- O hash nunca sai do servidor, nem vai no sync.
- Na fase 4, a criança tem senha curta definida pelo admin (mínimo 6). Ela só entra pelo app, já pareado.

### Tentativas erradas

- 5 erros seguidos no mesmo usuário: espera de 1 min. Cada novo bloco de 5 dobra a espera, até 1 h.
- Bloqueio por usuário, não por IP (dentro da VPN os IPs são poucos e conhecidos).
- A mensagem é a mesma para usuário que não existe, desativado e senha errada, e o bloqueio também vale para login que não existe.
- Errar a senha atual na troca de senha conta no mesmo contador do login.
- Durante a espera a API responde `429` sem conferir a senha, e essa tentativa não conta. Um acerto ou `reset-password` zera o contador.

### Senha esquecida (ADR 0031)

- O admin redefine a senha de outro usuário em Família. A pessoa entra com a senha temporária e precisa trocar (`must_change_password`).
- Redefinir a senha encerra as sessões web dessa pessoa. Os celulares pareados continuam, porque usam o token do celular.
- Desativar um usuário revoga os celulares e encerra as sessões web. Reativar não devolve nenhum dos dois e mantém a senha; se for preciso, o admin a redefine.
- Admin que esqueceu a própria senha: comando no servidor, com acesso ao terminal do Beelink:

```
docker compose exec api node dist/cli.js reset-password --user <login>
```

O comando mostra uma senha temporária uma vez, no terminal, e marca `must_change_password`. O mesmo CLI cria o primeiro admin na instalação (`08-operacao.md`).

## Pareamento do celular

O celular não guarda a senha. Ele troca a senha uma vez por um **token do celular** de longa duração.

1. Na tela "Conectar ao servidor", o usuário digita o endereço da casa (o nome do domínio, `casa.<dominio>`). A VPN precisa estar ligada.
2. O app confere o certificado (Let's Encrypt comum, sem certificado instalado à mão) e chama `GET /api/v1/hello`, que responde o nome da casa e a lista de quem mora na casa e tem usuário (só `user_id`, nome, inicial, cor e papel; dentro da VPN). A resposta é a mesma com ou sem credencial: a rota não lê cookie nem `Authorization`.
3. Tela "Quem está usando este celular?": o app mostra as pessoas da casa que têm usuário (avatar, nome e papel), vindas de `GET /api/v1/hello`. A pessoa toca no próprio nome e digita a senha. O app envia junto o nome do celular (começa como "Celular de Ana" e pode ser mudado) e a versão do app. O endereço de push vai depois, numa chamada própria (ver "Push"). O celular fica com essa pessoa; para trocar, "Sair deste celular".
4. A API cria um `device`, gera um token aleatório de 32 bytes, guarda só o hash (`device_token`) e devolve o token.
5. O app guarda o token no **Android Keystore** (chave AES do Keystore cifrando o token, que fica no armazenamento do app).
6. O app pede para criar o PIN, oferece a digital e cria o banco local vazio. O primeiro sync entra na F0.5.

Regras do pareamento (`POST /api/v1/devices`):

- Usa o mesmo contador de tentativas do login da web. Para um `user_id` que não existe, o contador é do próprio id.
- Quem ainda tem a senha temporária recebe `403 password_change_required` e troca a senha no site antes.
- Aceita qualquer papel. Antes da F4 nenhuma criança tem usuário.

Regras do token:

- Vai no cabeçalho `Authorization: Bearer` de toda chamada do app.
- Não expira por tempo. Termina quando o celular é revogado, ou quando o usuário sai da conta no app.
- `last_seen_at` é atualizado no máximo uma vez por hora. `app_version` vem no cabeçalho `X-Lar-App-Version` e é gravado quando muda.
- Com o cabeçalho `Authorization` presente, vale só o token; o cookie é ignorado.
- Token desconhecido: `401 unauthenticated`. O app avisa que a casa não reconhece o celular e só apaga quando a pessoa tocar em "Conectar de novo".
- Celular desconectado, usuário desativado ou pessoa apagada: `401 device_revoked`, e o app apaga sozinho.
- `reset-password` e senha temporária não derrubam o celular.
- Um usuário pode ter vários celulares. Cada um é um `device` próprio.

### Revogar um celular

- Em Família (web ou app), o admin vê os celulares de cada pessoa, com o último acesso, e pode revogar. Quem não é admin vê e desconecta só os próprios (matriz de `02-permissoes.md`).
- Revogar marca `revoked_at`. A próxima chamada do celular recebe `401 device_revoked`, e o app apaga o banco local, os arquivos e as chaves.
- Desconectar duas vezes não dá erro. O celular de outra pessoa, para quem não é admin, responde `404`.
- "Sair deste celular" desconecta o próprio celular e apaga os dados. Sem conexão, apaga do mesmo jeito, mas o celular continua na lista do servidor até ser desconectado pela web.
- Celular perdido: revogar pela web assim que der. Até lá, o PIN e a criptografia seguram.

## Celular: PIN e digital (ADR 0031)

- O app todo abre com PIN de 6 dígitos ou digital (BiometricPrompt, classe forte). O PIN é do celular, não vai ao servidor.
- Pede o PIN ao abrir o app e quando ele volta depois de 1 min em segundo plano.
- Passado o PIN, o app volta à tela em que estava, com o que estava sendo preenchido. Quem sai ou é desconectado não deixa rascunho.
- A área de Saúde pede de novo (PIN ou digital) após 15 min sem mexer nela.
- PIN errado 5 vezes: espera de 30 s, que dobra a cada nova série. São, portanto, 30 s no 5º erro, 60 s no 10º, 120 s no 15º e 240 s no 20º. Depois de 20 erros, o app oferece sair da conta (apaga os dados locais; precisa parear de novo).
- PIN esquecido: sair da conta e parear de novo com a senha.
- O app nunca registra token, senha nem PIN no logcat.
- Alarmes de lembrete tocam e mostram título e pessoa com o app travado. "Tomei" pela notificação funciona sem PIN, porque marcar uma dose é seguro e é o que importa na hora. Abrir o detalhe pede o PIN.
- Notificação na tela de bloqueio do Android: lembrete de saúde de adulto mostra "Lembrete · [nome]", sem o nome do remédio. Lembrete de criança mostra completo para os responsáveis.

### Ficha de emergência sem login

- Ligada por pessoa, só para crianças (ADR 0019). Desligada por padrão.
- Fica num atalho na tela de PIN: "Ficha de emergência". Mostra só os campos da ficha (nome, foto, idade, tipo sanguíneo, alergias, condições, remédios em uso, contatos e plano de saúde).
- Nunca mostra exames, documentos ou notas.
- **Como abre sem PIN (ADR 0044):** o app guarda uma cópia só da ficha das crianças com a opção ligada, em arquivo à parte cifrado com AES-GCM e chave própria no Keystore. A tela de PIN lê só esse arquivo e nunca toca o banco da saúde (o app pode abrir o banco enquanto o PIN é digitado; a garantia é do código da tela). A cópia é apagada ao desligar a opção, no `revoke` da pessoa e ao sair da conta. Cada abertura é registrada (`access_log`, `kind = emergency_card`) e sobe no próximo sync.

## Web: sessão (ADR 0031)

- Entrar com login e senha. A API cria uma `web_session` e manda o cookie `__Host-lar_session`, `HttpOnly`, `Secure`, `SameSite=Strict`, com id aleatório de 32 bytes. O banco guarda só o SHA-256 dele. Cada entrada cria um id novo. Só admin e membro entram na web.
- A sessão comum fecha após 15 min parada e, mesmo em uso, 12 h depois de aberta.
- "Lembrar por 30 dias" é uma caixa na tela de entrada, desmarcada por padrão. A sessão lembrada não fecha por ficar parada; fecha 30 dias depois de aberta.
- Com `must_change_password`, a API só aceita ver a própria sessão, sair e trocar a senha (`403 password_change_required` no resto). Essa primeira troca não pede a senha atual; as outras pedem.
- Trocar a senha encerra as outras sessões web da pessoa.
- Saúde pede a senha de novo: abrir a área de saúde exige senha se a última confirmação (`health_unlocked_at`) tem mais de 15 min. Cada chamada de saúde que passa renova o prazo (15 min sem mexer na saúde), menos a leitura que a tela faz sozinha (`?renew=false`: os avisos de vacina no Hoje e em Lembretes), que obedece à trava sem renovar.
- Proteção contra CSRF: `SameSite=Strict` mais cabeçalho `X-Requested-With: lar` em toda chamada que muda dados.
- Cabeçalhos: `Content-Security-Policy` sem scripts de fora, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- Sair encerra a sessão no servidor, não só no navegador.

## Atualização do app (ADR 0029 e 0035)

- O servidor só publica um APK assinado com a nossa chave: a impressão SHA-256 do certificado está fixa no código (não é segredo), a assinatura e o conteúdo do arquivo são conferidos, e a versão tem que ser maior que a publicada.
- O CI confere a mesma impressão ao assinar, para uma troca da chave aparecer antes de chegar à casa.
- Baixar exige o token de um celular ou a sessão web.
- O celular confere o SHA-256 do arquivo baixado antes de abrir o instalador. O próprio Android recusa uma atualização assinada com outra chave.
- A permissão "instalar apps desconhecidos" é pedida uma vez, na primeira atualização.

## Criptografia

### No celular

| O quê | Como |
|---|---|
| Banco local | Room sobre **SQLCipher**. Chave aleatória de 32 bytes, cifrada por uma chave AES do Keystore |
| Arquivos baixados e fotos de perfil | Pasta interna do app, cada arquivo cifrado com AES-GCM, chave própria no Keystore |
| Token do celular | Cifrado com chave do Keystore |
| Backup do Android | Desligado (`allowBackup=false` e `dataExtractionRules` excluindo nuvem e cópia entre aparelhos); nada vai para o Google |
| Capturas de tela | Bloqueadas (`FLAG_SECURE`) nas telas de saúde e documento |

A chave do Keystore não exige autenticação do usuário a cada uso, para que o sync e os alarmes funcionem em segundo plano. O PIN protege a interface; o Keystore protege o disco.

### No servidor

- O disco (ou a partição) de dados, onde ficam os volumes `pgdata` e `files`, usa **LUKS2**.
- O sistema operacional fica fora da partição cifrada, para o Beelink ligar sozinho.
- **Depois de queda de luz:** a partição de dados não abre sozinha. O admin destrava pelo terminal (ou SSH dentro da rede de casa) com a frase do LUKS e sobe o Compose. Até lá, os celulares seguem offline e os alarmes tocam normalmente. Procedimento em `08-operacao.md`.
- Recomendação: um nobreak pequeno no Beelink e no roteador, para que quedas curtas não exijam destravar.
- Alternativa avaliada na F0: destravar pelo TPM do Beelink (Clevis). Mais cômodo, mas protege menos contra roubo da máquina inteira. Só entra se o Warley preferir, com ADR novo.

### Em trânsito

- Celular e navegador falam com a API só por HTTPS (TLS 1.2 ou mais), dentro do túnel WireGuard.
- A porta 443 do Traefik só escuta na interface da rede de casa e da VPN. Nada fica aberto para a internet além da UDP do WireGuard.
- O ntfy fica atrás do mesmo Traefik, em `push.<LAR_DOMAIN>`, fechado para quem não tem usuário. Cada celular tem o seu, que só lê tópicos `up*`; a API tem um usuário que só publica neles, com token.

### Push

- O app informa o endereço de push em `PUT /api/v1/devices/current/push`, com o token do celular, e o retira com `DELETE`.
- A API só aceita `https://push.<LAR_DOMAIN>/up…`, sem usuário, porta estranha nem outro caminho. E **nunca faz pedido ao endereço recebido**: tira dele o tópico e publica no ntfy pela rede interna.
- Endereço, tópico e token nunca vão para o log: quem os tem pode escutar o celular. O log leva só o id do celular e o status.
- O termo da busca em tudo vai no corpo do `POST /search`, não na URL, e nunca é logado.

### No backup

restic cifra tudo antes de sair (AES-256). A senha do repositório fica no servidor e num papel guardado em casa (ADR 0015). Detalhes em `08-operacao.md`.

## Apagar de verdade (ADR 0028)

- Apagar um item marca `deleted_at` e limpa no servidor os campos de conteúdo (título, notas, números, valores). Sobram só o id, as datas e quem apagou (e, na conclusão de tarefa, de qual tarefa ela era e a data da ocorrência).
- O arquivo sai do disco quando nada vivo aponta para ele: nenhum anexo e nenhuma foto de perfil.
- A foto de perfil com metadados (onde e quando foi tirada) é recusada pelo servidor (ADR 0037).
- Os celulares recebem a exclusão e apagam a linha e os arquivos locais.
- O backup ainda guarda o item até a retenção vencer (12 meses no pior caso). A tela de apagar não promete o contrário: "Some do servidor e dos celulares. Não dá para desfazer."
- Apagar uma pessoa: só o admin, com confirmação digitando o nome. Apaga tudo dela, saúde incluída.

## Histórico de acesso

- Registro só de acréscimo (`access_log`): quem, quando, de qual celular ou da web, e qual item. Fica só na casa.
- Registra: abrir ou baixar um exame, abrir ou baixar o arquivo de um documento, abrir a ficha de emergência sem login.
- Baixar para manter offline entra como "baixou para manter offline", separado de "abriu" (ADR 0040).
- Abrir um arquivo que o celular já tem, com ou sem rede, é anotado nele e enviado depois. Vale a hora do celular, guardada ao lado da hora em que a casa recebeu; hora no futuro vira a da casa.
- Na web, o detalhe mostra só a miniatura. O arquivo só é carregado quando a pessoa toca em "Abrir", para olhar a lista não virar registro.
- Compartilhar com outro app do celular cria uma cópia temporária sem cifra, apagada ao fechar o visualizador, na abertura do app ou depois de 1 h.
- Não registra: ler listas, agenda e dados de documento sem o arquivo.
- Quem vê: o dono do item (ou os responsáveis, se for de criança) e o admin, em "Quem abriu" no próprio item. No documento de várias pessoas, vê quem é uma delas ou responsável por alguma.
- Guardado por 2 anos.

## Segredos

| Segredo | Onde fica | Cópia |
|---|---|---|
| Frase do LUKS | Só na cabeça e no papel do admin | Papel guardado em casa |
| Senha do restic | `.env` do servidor | Papel guardado em casa |
| Chave de assinatura do APK | GitHub Secrets e com o admin, fora do repositório (ADR 0035) | Backup cifrado e papel com a senha do keystore |
| Token da API do provedor de DNS | `.env` do servidor | Pode ser gerado de novo |
| Chaves do WireGuard | Volume `wg-config`, fora do disco criptografado (ADR 0033) | No backup |

Nenhum segredo entra no repositório. O `.env.example` traz só os nomes das variáveis.

## Testes de segurança

1. Para cada linha da matriz de `02-permissoes.md`: um teste de rota e um de pull.
2. Item escondido devolve `404`, igual a item que não existe.
3. Token revogado devolve `401` e o app apaga tudo.
4. Sessão web parada há 16 min devolve `401`.
5. Saúde na web sem senha confirmada há mais de 15 min devolve `403 health_locked`.
6. Upload com extensão `.pdf` e conteúdo de outro tipo é recusado.
7. Nenhum log da API grava corpo de requisição, senha, token ou conteúdo de saúde.
8. Nenhuma porta além da UDP do WireGuard responde de fora (teste manual na F0, de uma rede móvel sem VPN). Vale também para o IPv6 público da máquina: 22, 443 e 51821 não respondem.
9. De um celular da família na VPN, só respondem o servidor do Nosso Lar e o Home Assistant; o resto da rede de casa não (ADR 0033). Conferir um a um: SSH e painel do servidor (pelo IP de casa e pelo IP da VPN), roteador e outro aparelho.
