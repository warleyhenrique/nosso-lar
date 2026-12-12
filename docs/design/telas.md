# Telas

As telas de referência do pacote do Stitch (ADR 0039), guardadas em `stitch/`. São HTML com Tailwind, a referência de **disposição e hierarquia**: barra lateral, filtros, cartões, ordem das seções. Papéis de acesso, nomes de campo e os termos do glossário vêm do código e das specs (`../modulos/`), não do HTML.

As telas usam nomes de exemplo (Ana, Bruno, Clara, Vovó Lúcia). Ao implementar e testar, use a família de exemplo (`../familia-de-exemplo.md`).

## Web (1440 de largura)

| Tela | Arquivo | Fase | Módulo / documento | Na web hoje |
|---|---|---|---|---|
| Entrar | `stitch/entrar.html` | F0 | Login (`../06-seguranca.md`) | Feita na F1.2d |
| Listas | `stitch/listas.html` | F1.2 | `../modulos/listas.md` | Feita na F1.2d |
| Família | `stitch/fam_lia.html` | F1.1 | `../modulos/familia-e-pessoas.md` | Feita na F1.2d |
| Nova pessoa | `stitch/nova_pessoa.html` | F1.1 | `../modulos/familia-e-pessoas.md` | Feita na F1.2d (por estado, sem rota nova) |
| Aparelhos | `stitch/aparelhos.html` | F1.1 | Os celulares pareados: no glossário são **Celular pareado** e ficam dentro de Família, em cada pessoa | O desenho das linhas entra no detalhe da pessoa |
| Hoje | `stitch/hoje.html` | F1.7 | `../modulos/hoje.md` | Aguardando teste |
| Agenda | `stitch/agenda.html` | F1.4 | `../modulos/agenda.md` | Feita (F1.4a e F1.4b) |
| Tarefas | `stitch/tarefas.html` | F1.3 | `../modulos/tarefas.md` | Feita (F1.3a e F1.3b) |
| Ajustes | `stitch/ajustes.html` | F1.8b (e F1.8c, aparência) | `../modulos/ajustes.md` | Aguardando teste (F1.8b e F1.8c) |

Ficam sem tela de referência Documentos, Saúde (F2) e Lembretes. As de Documentos e Lembretes são derivadas das outras e do kit; a de Saúde é pedida ao Stitch quando a fase chegar. As telas do PIN são derivadas de Entrar.

Na barra lateral, os módulos sem tela aparecem como "em breve", sem link e sem foco (`componentes.md`, `NavItem`).

### O que o Stitch tem que a spec não aceita

Quando a tela do Stitch for implementada, estas frases e escolhas **não** passam:

- "Aparelhos" no lugar de **Celular pareado**; "Incluir" no lugar de **Adicionar**; "Remover" no lugar de **Apagar** (apagar pessoa, apagar item); "Para pegar" como título de seção (só na contagem "N para pegar, M pegos"); "Ocultar senha" no lugar de **Esconder**.
- Parentesco como lista de escolha: é texto livre (`../modulos/familia-e-pessoas.md`).
- "Rede local" e `http://nossolar.local`: o servidor é alcançado por HTTPS na rede de casa ou pela VPN (`../04-arquitetura.md`).
- Dica "Apelido: usado para entrar": quem entra usa o **usuário** (`../06-seguranca.md`).
- Valores preenchidos em Entrar (usuário e nome da casa): o campo começa vazio.
- Título "Bem-vindo de volta": fica o título atual da tela, "Quem está entrando?" (`web/src/screens.tsx`).

Do `tarefas.html` não passam: "Criar" (fica "Nova tarefa"); "Concluídas" ("Feitas"); "Responsável" como quem faz a tarefa ("Quem faz"); as abas "Da família", "Minhas" e "Atrasadas" (fica o seletor de agrupamento Por pessoa, Por etiqueta, Por data); "Mensal" na linha (os textos são os da repetição, como "Todo mês"); a etiqueta "Manutenção", que não é de fábrica. Também não passam o campo "Adicionar tarefa rápida" (fica o botão "Nova tarefa") e "responsável" no subtítulo.

Do `hoje.html` passa "Próximos dias" (F1.7b), com "Ver tudo" no lugar de "Ver mês", o título de aniversário da Agenda e "Dia todo". Não passam: Remédios, calorias, "Planejar a semana" e a frase sobre alarmes sincronizados.

Do `ajustes.html` não passam: "Gerenciar aparelhos"; a frase de apoio de "Aparência" (ficam o título e as três escolhas de `../modulos/ajustes.md`); "Nosso Lar v1.4.2 (Web + Android)"; "Sincronizado com o aplicativo Android"; "Em funcionamento" fixo; e o endereço `http://` local (mostra o da casa).

O seletor de repetição do formulário não tem tela no Stitch: é montado só com os componentes que já existem (seleção, chips e campo de texto).

## App Android (390 × 844)

O app usa **os mesmos tokens e componentes** (`tokens.md`, `componentes.md`) em Compose, nas fatias A1 a A5 (`../roadmap.md`): tema, depois Listas, Família, Entrar e pareamento. Cada tela do app pode ser pedida ao Stitch em formato de celular quando chegar a hora (prompt em `prompt-stitch.md`); as que não foram são derivadas da web.

| Tela | Arquivo | Fatia | No app hoje |
|---|---|---|---|
| Listas | `stitch/listas_app.html` | A2 | Pronta |
| Família, Pessoa, Nova pessoa | derivadas da web (`stitch/fam_lia.html`, `nova_pessoa.html`) | A3 | Pronta |
| Entrar (Desbloquear, Desconectado) | derivada de `stitch/entrar.html` e da web | A4 | Pronta |
| Pareamento (endereço, quem usa, senha, PIN, digital) | `stitch/parear_app.html` | A5 | Pronta |

Na Família do app não entram: a tabela da web e as colunas "Como entra" e "Situação"; o cartão "Quem vê o quê"; "Papel na casa" no formulário (o papel é dado em "Dar acesso"); parentesco como lista (é texto livre); "Aparelhos" (o termo é **Celulares**); as seções de módulos futuros da Pessoa.

Na tela de Listas do app, estas escolhas do HTML **não** passam:

- "4 faltando" e "Offline ok" no alto: fica "N para pegar, M pegos", e sem conexão aparece só a faixa.
- "Para pegar" como título de seção: o termo é só da contagem do alto (glossário).
- Estrela vazia nos itens e toque na estrela: favorito é pelo toque longo; só o favorito mostra a estrela cheia.
- Chips de "Sempre compramos" em várias cores: só `pastel-butter`.
- Exemplo "Adicionar item (ex.: Maçã 1 kg)": o campo é único (sem quantidade, ADR 0045), com o texto "Adicionar à lista", preso embaixo da tela.
- Botão "Nova lista" com `playlist_add`: `add`, com "Editar lista" ao lado.
- Hoje com `wb_sunny`: `today` (tabela de ícones).

Do `entrar.html` não entram no Desbloquear: "Bem-vindo de volta", "Rede local", os campos Usuário e Senha, "Esqueceu sua senha?" (o app tem "Esqueci o PIN") e o botão de mostrar o que foi digitado no PIN.

Do `parear_app.html` fica a disposição: a marca, o título com a frase de apoio, o cartão e o botão principal na largura toda. Não entram: "Código de pareamento" (o pareamento usa a senha da pessoa, `../06-seguranca.md`); o endereço preenchido e o `http://`; "Conectar este celular", "Conectar ao servidor", "App Android · Offline-first" e "aparelho"; o QR Code; a faixa de Wi-Fi; o rodapé "Sem nuvem externa"; e as pessoas em chips no mesmo cartão do endereço (quem usa é um passo próprio, depois que a casa responde, em linhas com avatar e papel). O endereço fica na letra do resto do app, não na monoespaçada.

## Tom de voz

O app fala como alguém da casa que anota tudo e avisa na hora certa.

- **Fala como gente da casa.** "Você", frases curtas, sem jargão de sistema.
- **Diz o que fazer.** Botão com verbo ("Tomei", "Conectar", "Adicionar à lista"). Aviso com o próximo passo.
- **Com a criança, mais simples.** Menos palavras, letra maior, ícone sempre junto. Nunca bronca.
- **Na web, igual.** Mesmas frases curtas, com o próximo passo junto do aviso.

| Escreva assim | Evite |
|---|---|
| Sem conexão com a casa. Suas mudanças ficam guardadas e sobem quando a VPN ligar. | Erro de sincronização: falha ao conectar ao endpoint. |
| O RG de Clara vence em 20 dias. | ATENÇÃO! Documento próximo do vencimento!! |
| Davi não tomou o remédio das 14:00. Avisamos Bruno. | Dose não registrada (ID 4821). |
| Nada para hoje. Aproveite a tarde. | Nenhum registro encontrado. |
| Oi, Clara! Falta só uma tarefa. | Você tem 1 tarefa pendente em atraso. |
| Arraste PDFs e fotos para cá. Depois você diz de quem é cada um. | Upload de arquivos: formatos suportados PDF, JPG, PNG. |
| O alarme toca no celular. Aqui você vê e marca, se esquecerem. | Notificações push indisponíveis neste cliente. |
| Quinta, 09:30: você e Bruno estão na reunião de pais. | Conflito de agenda detectado (2 eventos). |

Regras de texto:

- Datas como "Quinta, 10/06" e horas como "09:30" (24 h). "Hoje", "amanhã" e "ontem" quando couber.
- Números com vírgula decimal e ponto de milhar ("82,4 kg", "1.240 kcal").
- Nomes das pessoas como estão no cadastro; "você" quando é o próprio usuário.
- Mensagens de erro dizem o que aconteceu e o que fazer, em uma ou duas frases, sem código técnico. O código vai para o log.
