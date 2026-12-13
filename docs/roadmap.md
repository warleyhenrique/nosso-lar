# Roadmap

Fases e fatias verticais. Cada fatia atravessa tudo o que precisa (contrato, API, banco, app, web, testes) e termina com algo que a família consegue usar ou que o Warley consegue ver funcionando. Uma fatia por vez (`../CLAUDE.md`).

Decisão por trás: ADR 0030. Visão das fases em `00-visao.md`.

## Como ler

- **Fatia:** um pedaço entregável, na ordem em que deve ser feito.
- **Pronta quando:** o teste de aceite da fatia. Os critérios detalhados estão nas specs de módulo.
- **Situação:** `Pendente`, `Em andamento`, `Aguardando teste` (código pronto e conferido; falta o que só o Warley faz) ou `Pronta em AAAA-MM-DD`.
- Não começar uma fatia antes de a anterior estar pronta, a não ser que esta página diga que podem andar juntas ou que o Warley libere. `Aguardando teste` não é pronta.

## F0 — Esqueleto

Objetivo: servidor no ar, acesso pela VPN, login, pareamento e o sync funcionando ponta a ponta com uma entidade só (Pessoa).

| # | Fatia | Pronta quando | Situação |
|---|---|---|---|
| F0.1 | **Repositório e contrato.** Estrutura de pastas (`04-arquitetura.md`), `contract/openapi.yaml` com `/hello`, geração do cliente Kotlin e dos tipos da web, CI com lint e testes | O CI passa num PR que muda o contrato e regenera os clientes | Pronta em 2026-12-04 |
| F0.2 | **Máquina e rede.** Testes da F0 em `08-operacao.md` (CGNAT, NAT loopback, DNS rebinding), disco de dados com LUKS2, Docker Compose com Traefik, certificado por DNS, wg-easy e Postgres | Um celular com a VPN ligada abre `https://<LAR_DOMAIN>/api/v1/hello` com certificado válido, e de fora da VPN nada responde além do WireGuard. A navegação do celular continua saindo direto. O Home Assistant abre pela mesma VPN, um celular da família não alcança o resto da rede de casa, e a VPN volta sozinha depois de reiniciar a máquina (ADR 0033) | Pronta em 2026-12-04 |
| F0.3 | **Login e primeiro admin.** CLI `create-admin` e `reset-password`, Argon2id, sessão web, tela Entrar e troca de senha obrigatória | Ana entra na web, troca a senha temporária e a sessão fecha após 15 min parada | Pronta em 2026-12-04 |
| F0.4 | **App: conectar e parear.** Telas Conectar, Quem está usando? e Desbloquear; token no Keystore; PIN e digital; banco SQLCipher vazio | O celular da Ana pareia, pede PIN ao voltar e aparece em Família > Celulares na web, onde pode ser desconectado | Pronta em 2026-12-04 |
| F0.5 | **Sync de Pessoa.** `change_log`, push e pull, versões por campo, WorkManager, tela simples de pessoas no app e na web | Critério da F0: Ana cadastra uma pessoa no app **offline** e ela aparece na web depois do sync. Cenários 1, 3, 5 e 13 de `05-sync.md` passam | Pronta em 2026-12-05 |
| F0.6 | **Push.** ntfy no Compose, UnifiedPush no app, push para acordar o sync | Com os dois celulares na VPN, uma pessoa criada na web aparece no celular em poucos segundos sem abrir o app | Pronta em 2026-12-05 |
| F0.7 | **Backup.** Container `backup` com restic para o B2 e o HD, arquivo de situação, primeiro teste de restauração | Existe um snapshot no B2, a restauração num container separado traz o banco, e o tempo gasto está anotado em `08-operacao.md` | Pronta em 2026-12-05 |

F0.6 e F0.7 podem andar juntas depois da F0.5.

O nome do app está decidido: Nosso Lar (ADR 0032). O identificador do pacote Android é fixado na F0.4, a partir do domínio, porque é difícil de trocar depois.

## F1 — Organização da casa

Objetivo: a família usa agenda, listas e tarefas no lugar do que usa hoje.

| # | Fatia | Spec | Pronta quando | Situação |
|---|---|---|---|---|
| F1.1a | **Grupos e responsáveis.** Sync de várias entidades, grupos, responsáveis, apagar pessoa, telas Família e Pessoa | `modulos/familia-e-pessoas.md` | Grupos e responsáveis criados na web aparecem nos celulares, e apagar uma pessoa a tira deles; critérios 1, 5, 6 e 9 (a parte possível) e 8 passam | Pronta em 2026-12-05 |
| F1.1b | **Acesso.** Usuários e papéis, desativar, redefinir senha, celulares por pessoa | `modulos/familia-e-pessoas.md` | Critérios 2, 3, 4 e 7 passam | Pronta em 2026-12-05 |
| F1.1c | **Foto.** Envio de arquivos e foto de perfil | `modulos/familia-e-pessoas.md` | Família de exemplo cadastrada pela interface, com foto | Pronta em 2026-12-05 |
| F1.2a | **Listas.** Listas, itens, pegos, "Limpar pegos", sem conexão | `modulos/listas.md` | A família faz uma ida ao mercado só com o app, sem sinal no mercado; critérios 1, 2, 4 e 7 passam | Pronta em 2026-12-05 |
| F1.2b | **Favoritos, pedidos e impressão.** "Sempre compramos" com o uso contado pela casa (ADR 0038), pedido de criança (regra), imprimir na web | `modulos/listas.md` | Critérios 3, 5 e 6 passam | Pronta em 2026-12-05 |
| F1.2c | **Visual (primeira versão).** Substituída pela F1.2d (ADR 0039): o resultado não tinha padrão | `design/` | — | Pronta em 2026-12-06 (só a web, PRs 1 a 4; o resto foi para a F1.2d) |
| F1.2d | **Visual do Stitch na web.** Tailwind compilado, fontes e ícones dentro de casa, componentes React base e as telas existentes (Entrar, Listas, Família, Nova pessoa) refeitas; módulos futuros como "em breve" | `design/`, ADR 0039 | As telas existentes batem com as do `design/stitch/` em cores, letras, ícones, componentes e disposição, sem requisição fora de casa, com os testes passando, conferidas pelo Warley na web | Pronta em 2026-12-09 |
| A1 | **Tema e fontes no app.** `LarTheme` em Compose com todos os tokens do claro, fontes e ícones Material Symbols dentro do app, ícone novo | `design/tokens.md`, ADR 0039 | `LarTheme` traz todos os tokens claros, os testes JVM passam, e o PNG da amostra do tema e o ícone novo saem do CI, conferidos pelo Warley no celular | Pronta em 2026-12-06 |
| A2 | **Listas no app.** A tela de Listas no visual do Stitch, com as peças em `ui/kit` e a barra de baixo | `design/stitch/listas_app.html`, `modulos/listas.md` | Os testes JVM e de emulador passam, o PNG da tela sai no CI e o Warley confere no celular, comparando com a referência e a web | Pronta em 2026-12-06 |
| A3 | **Família no app.** Pessoas, grupos, foto, acesso e celulares no visual do Stitch, derivados das telas da web | `design/`, `modulos/familia-e-pessoas.md` | Os PNGs saem no CI e o Warley confere a Família no celular | Pronta em 2026-12-06 |
| A4 | **Entrar no app.** Desbloquear (PIN e digital) e celular desconectado no visual do Stitch, com a moldura de entrada | `design/`, `06-seguranca.md` | Os PNGs saem no CI e o Warley abre o app com PIN e digital no celular | Pronta em 2026-12-06 |
| A5 | **Pareamento no app.** Endereço da casa, quem usa, senha e criação do PIN no visual do Stitch | `design/`, `06-seguranca.md` | Os PNGs saem no CI e o Warley pareia um celular do começo ao fim | Pronta em 2026-12-06 |
| F1.3a | **Tarefas.** Quem faz, prazo, etiquetas de fábrica, feita, agrupamentos, regra da criança, na web e no app | `modulos/tarefas.md` | Tarefas criadas na web chegam ao celular do Bruno; marcar sem rede enquanto o título muda na web termina igual nos três; critérios 6, 7, 8 e o 3 sem repetição passam | Pronta em 2026-12-07 |
| F1.3b | **Repetição de tarefas.** Repetição, conclusão por ocorrência, "Pular esta" | `modulos/tarefas.md` | As tarefas que se repetem na casa estão no app e são marcadas por uma semana; critérios 1, 2, 3 e 7 com repetição passam | Em andamento |
| F1.4a | **Agenda.** Eventos, repetição com exceções ("Só este", "Este e os próximos", "Todos"), etiquetas (criar, mudar e apagar), na web e no app | `modulos/agenda.md` | Critérios 1, 2, 3, 7, 8 e 9 passam | Pronta em 2026-12-07 |
| F1.4b | **Aniversários e Semana.** Aniversários na agenda, grade Semana na web, próximos eventos na tela Pessoa | `modulos/agenda.md` | A agenda da semana da família está só no Nosso Lar (app e web); critérios 5 e 6 passam | Pronta em 2026-12-09 |
| F1.5 | **Lembretes.** Alarmes locais, avisados, manuais, de evento e de tarefa, ações na notificação, Ajustes de notificação | `modulos/lembretes.md`, `07-lembretes.md` | Um lembrete com Ana e Bruno toca nos dois com os celulares em modo avião, e o "Feito" de um para o do outro com a VPN ligada; critérios 4 e 5 de `modulos/tarefas.md` passam | Pronta em 2026-12-07 |
| F1.6a | **Documentos: dados e validade.** Tipos, documentos, situação, aviso de validade no canal "Avisos", na web e no app | `modulos/documentos.md` | Os documentos da casa (só os dados) estão no app e na web, e o aviso de uma validade chega no celular; critérios 2, 3, 8 e o 7 sem arquivo passam, além do 4 e do 5 de `modulos/lembretes.md` | Pronta em 2026-12-08 |
| F1.6b | **Documentos: arquivos.** Arquivos, miniaturas, manter offline, versão anterior, histórico de acesso | `modulos/documentos.md` | Os documentos da casa estão no app, e a carteirinha do plano abre no celular sem conexão; critérios 1, 4, 5, 6, 9 e o 7 completo passam | Pronta em 2026-12-08 |
| F1.6c | **Documento de mais de uma pessoa.** `person_ids` no lugar de `person_id`: certidão de casamento, documento do carro, contratos. Aviso à união das pessoas, histórico de acesso e apagar pessoa ajustados; o app 250 continua sincronizando | `modulos/documentos.md`, ADR 0010 | Um documento de Ana e Bruno aparece para os dois no app e na web, avisa os dois e sobrevive ao apagar um deles; o APK anterior continua sincronizando | Aguardando teste |
| F1.7 | **Hoje.** Cartões da F1, cartão de administração, filtro Só eu | `modulos/hoje.md` | O Hoje é a primeira tela que a família abre de manhã | Pronta em 2026-12-09 |
| F1.7b | **Hoje mais cheio.** Retorno do teste da F1.7: cartões sempre à vista, Próximos dias e Próximas tarefas | `modulos/hoje.md` | Sem nada para hoje, o Hoje ainda mostra os cartões e os próximos dias, na web e no app; o Warley confere | Pronta em 2026-12-09 |
| F1.8a | **Atualização do app pelo servidor** (ADR 0029 e 0035). `publish-apk`, download pelo app e o aviso de versão nova no Hoje | `08-operacao.md` | Uma versão nova do app chega aos dois celulares pelo aviso "Tem uma versão nova do app"; o critério 8 de `modulos/hoje.md` passa | Pronta em 2026-12-08 |
| F1.8b | **Ajustes.** Tela na web e no app: situação do servidor e do backup (admin) e versão do app | `modulos/ajustes.md` | A Ana vê o backup, o disco e a versão publicada na web e no app; o Bruno não vê o que é do servidor | Pronta em 2026-12-09 |
| F1.8c | **Modo escuro** na web e no app, com "Aparência" em Ajustes | `design/tokens.md` | O contraste do escuro passa nos testes e o Warley confere no celular e na web | Pronta em 2026-12-09 |
| F1.8d | **Busca em tudo (Ctrl K)** na web | `modulos/busca.md` | Ctrl K acha o que o usuário pode ver, e só isso | Pronta em 2026-12-09 |
| F1.8e | **Revisão de textos e acessibilidade** | `01-glossario.md`, `design/` | Revisão registrada no PR e uma volta do Warley com o TalkBack | Pronta em 2026-12-09 |
| F1.8f | **Alinhamento dos cartões** no app: o conteúdo a 16 dp das bordas em todos os cartões e o "Apagar" das janelas na linha dos botões, à esquerda | `design/componentes.md` | Nos PNGs do CI e no celular, nada colado na borda e o texto na mesma coluna | Pronta em 2026-12-09 |
| F1.9a | **Hoje e Novo evento com ideias do One Roof** (ADR 0045). Frase de situação, cartão "A seguir" e grade "Módulos" no Hoje; Novo evento em folha com o botão principal embaixo; `IconTile` do módulo, `ModuleTile` e `FormSheet` no kit | `modulos/hoje.md`, `modulos/agenda.md`, `design/componentes.md` | Os PNGs do Hoje e do Novo evento saem no CI e batem com os mockups; os critérios de `modulos/hoje.md` e de `modulos/agenda.md` continuam passando; o Warley confere no celular | Aguardando teste |
| F1.9b | **Listas sem quantidade** (ADR 0045). Migração que junta a quantidade ao texto e para de usar `quantity` em itens e favoritos; campo único preso embaixo, barra de progresso e "Pegos · N" no app; web sem o campo de quantidade | `modulos/listas.md`, `03-modelo-de-dados.md` | Depois da migração, nenhum item nem favorito perde a quantidade que tinha (vira parte do texto), o APK anterior continua sincronizando e os critérios de `modulos/listas.md` passam; o Warley faz uma ida ao mercado com a tela nova | Aguardando teste |

A F1.1 foi dividida em três para os PRs ficarem revisáveis. A F1.2 foi dividida em duas, e a F1.3, a F1.4 e a F1.6 também. Com o sim do Warley em 07/12/2026, a F1.4a anda junto com a semana de uso da F1.3b. A F1.2c entrou depois e foi substituída pela F1.2d, que segue o pacote do Stitch (ADR 0039) e sai em 8 PRs na web (PR 0 de docs e ADR, 1 fundação, 2 componentes, 3 barra e Entrar, 4 Listas, 5 Família, 6 Nova pessoa, 7 limpeza); o app vem nas fatias A1 a A5. Com o sim do Warley em 07/12/2026, a F1.5 começou antes de a F1.3b e a F1.4b serem marcadas como prontas. Com o sim do Warley em 08/12/2026, a F1.7 começou antes de a F1.2d, a F1.3b e a F1.4b serem marcadas como prontas. Com o sim do Warley em 08/12/2026, a F1.8a começou antes de a F1.2d, a F1.3b, a F1.4b e a F1.7 serem marcadas como prontas, e a F1.8b antes de a F1.8a ser marcada como pronta. Com o sim do Warley em 08/12/2026, a F1.8c começou antes de a F1.8b ser marcada como pronta. A F1.8 foi dividida em cinco: a "a" vem primeiro, depois a "b"; a "c" e a "d" podem andar juntas; a "e" fica por último. F1.2 e F1.3a podem andar juntas. F1.5 depende de F1.3 e F1.4. F1.7 vem por último porque junta os outros. A F1.9 entrou em 12/12/2026, a pedido do Warley, depois dos mockups com ideias do One Roof (ADR 0045); com o sim dele no mesmo dia, começa sem esperar a F1.3b e a F1.6c, e a "a" e a "b" podem andar juntas.

## F2 — Saúde

Objetivo: vacinas, remédios e exames dos filhos estão no app.

Spec escrita em `modulos/saude.md` (09/12/2026). Decidido: dono e responsáveis (ADR 0019), exames só em PDF (ADR 0021), profissionais ligados ao perfil (ADR 0041), calendário de vacinas embutido até os 19 anos (ADR 0042), mascaramento na agenda, ficha sem login para crianças, reforço de dose (`07-lembretes.md`), histórico de acesso. Os adultos entram desde a F2.

| # | Fatia | Spec | Pronta quando | Situação |
|---|---|---|---|---|
| F2.1 | **Perfil, profissionais e ficha de emergência**, com impressão em A4 e ficha sem login | `modulos/saude.md` | Critérios 1 a 10 da F2.1 passam; o Warley abre a ficha do Davi sem conexão | Aguardando teste |
| F2.2 | **Consultas e exames**, com eventos de saúde mascarados na agenda | `modulos/saude.md` | Critérios 1 a 9 da F2.2 passam | Aguardando teste |
| F2.3 | **Vacinas**: carteira, calendário nacional, aviso de atraso, impressão | `modulos/saude.md`, ADR 0042 | Critérios 1 a 8 da F2.3 passam e o Warley confere a tabela contra a Instrução Normativa em vigor | Aguardando teste |
| F2.4 | **Remédios, doses e reforço**; remédio "se precisar" | `modulos/saude.md`, `07-lembretes.md` | Critérios 1 a 10 da F2.4 passam; o alarme toca nos dois celulares em modo avião | Aguardando teste |
| F2.5 | **Hoje e tarefa a partir de um aviso** | `modulos/saude.md`, `modulos/hoje.md` | Critérios 1 a 5 da F2.5 passam | Aguardando teste |
| F2.6 | **Episódio de febre**: medições, alerta de medir a cada X minutos, gráfico com a hora dos remédios, histórico (ADR 0043) | `modulos/saude.md`, `07-lembretes.md` | Critérios 1 a 11 da F2.6 passam; o alarme de medir toca nos dois celulares em modo avião | Pendente |
| F2.7 | **Peso e altura** de adultos e crianças, registro manual, gráfico e histórico (ADR 0043) | `modulos/saude.md` | Critérios 1 a 7 da F2.7 passam | Pendente |

Uma fatia por vez, na ordem. Com o sim do Warley em 10/12/2026, a F2.3 começou antes de a F2.1 e a F2.2 serem marcadas como prontas; em 11/12/2026, do mesmo jeito, a F2.4 começou com a F2.1 a F2.3 em teste. A F2.6 só começa com a F2.4 pronta. A F2.1 pede, antes de codar, o desenho da ficha sem login com o banco cifrado (`modulos/saude.md`, "Pontos para o plano").

## F3 — Medições e alimentação

Objetivo: o diário alimentar substitui o Foodvisor.

Peso e altura manuais já saem na F2.7 (ADR 0043); a F3 traz a leitura do Health Connect na mesma `measurement`, glicose, passos, sono e o diário. Spec escrita quando a F2 estiver em uso, junto com `09-health-connect.md`. Já decidido: alimentação híbrida (ADR 0020), Android 14 ou mais novo. Antes de começar: conferir a licença da TBCA e testar o Health Connect num app instalado fora da Play Store.

## F4 — Acesso das crianças

Objetivo: a filha entra no app com o próprio login.

Pode vir antes da F3 se ela precisar antes. A matriz de permissões (`02-permissoes.md`) e as regras de criança nos módulos já valem desde a F1; a F4 liga o papel `child` na interface, a senha curta, o pareamento do celular dela e o Hoje da criança.

## Backlog

Funções que apareceram nas telas sem requisito (C10) e outras ideias, com a fase proposta. Só entram numa fatia com o sim do Warley.

| Item | Origem | Fase proposta |
|---|---|---|
| Busca em tudo (Ctrl K) | C10 | **F1** (F1.8) |
| Imprimir a lista de compras | C10 | **F1** (F1.2) |
| Versão anterior de documento (só uma) | C10 | **F1** (F1.6) |
| Imprimir ficha de emergência | C10 | F2 |
| Imprimir carteira de vacinação | C10 | F2 |
| Remédio "se precisar" | C10 | F2 |
| Criar tarefa a partir de um aviso | C10 | F2 |
| Pular todas as atrasadas de uma tarefa de uma vez | F1.3b | Sem fase |
| Aviso de choque de horário na agenda | C10 | Depois da F1, quando a F1 estiver em uso |
| Arrastar tarefas e eventos na Semana (web) | C10 | Depois da F1 |
| Imprimir a semana | C10 | Depois da F1 |
| Baixar tabelas como planilha | C10 | Sem fase |
| Compartilhar saúde entre adultos | ADR 0019 | Sem fase |
| Login de criança na web | ADR 0017 | Não (decidido) |
| Pets como entidade | ADR 0030 | Não (decidido) |
