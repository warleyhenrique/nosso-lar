# Componentes

As peças que se repetem nas telas. No app, viram componentes do Compose com estes nomes; na web, componentes React com os mesmos nomes. Valores de cor, espaço e canto vêm de `tokens.md`.

Fonte: quadros "Guia · componentes" (app) e "Guia web: componentes" (links em `telas.md`).

## Do app e da web

### Orientações da Apple que valem para tudo

Do Human Interface Guidelines (Buttons, Toolbars, Text fields, Lists and tables), aplicadas à web e ao app:

- Alvo de toque ou clique de 44 px; o ícone sozinho (`IconButton`) também. Só o botão de texto dentro de uma linha pode ter 36 px, como diz a regra dos botões.
- No alto de uma tela ou cartão, as ações são símbolos simples com dica; o que sobra vai no menu "Mais opções". Mesmo tamanho e mesma altura para todos.
- Um botão destacado por tela (no máximo dois). Para destacar a escolha, muda o estilo, nunca o tamanho.
- Todo botão tem estado de pressionado. O que apaga é vermelho, e nunca o principal.
- Campos: rótulo sempre visível, mesma largura e espaço entre campos empilhados.
- Linhas de lista: texto curto, grupos separados por cabeçalho e espaço, e a linha escolhida fica marcada de forma fixa.

### Botões — `LarButton`

| Variante | Fundo | Texto | Uso |
|---|---|---|---|
| `primary` | `primary` | `surface` | A ação principal. **Um por tela** ("Conectar", "Salvar") |
| `secondary` | `primaryContainer` | `primary` | Ação ao lado ("Adicionar à lista", "Copiar de ontem") |
| `ghost` | transparente | `primary` | Ação leve ("Ver tudo") |
| `neutral` | `surfaceVariant` | `onBackground` | Ação neutra |
| `danger` | `surface`, borda de 1,5 px `state.error` | `state.error` | Apagar ("Apagar documento"). Nunca âmbar |
| `taken` | `accent` | `onBackground` | Só o "Tomei" e o que "acende o dia" |

- Forma de pílula, altura de **48 px** no app (36 a 44 na web), padding lateral 22 px (16 no "Tomei"), texto Figtree 700 de 15, ícone opcional a 8 px do texto.
- Na web: 44 px, e 36 px dentro de linhas e listas. `ghost` é só para ação de texto (Cancelar, Mudar, Desconectar) e leva padding lateral de 12 px, para o texto alinhar com o que está ao lado. Num grupo de ações da mesma pessoa ou item: as comuns são `secondary`, as que tiram ou apagam são `danger`, e só a principal da tela é `primary`.
- Texto com verbo: "Tomei", "Conectar", "Adicionar à lista". Nunca "OK" ou "Confirmar" sozinhos.
- Estados na web: normal, mouse por cima (`primaryPressed`), foco do teclado (anel de 2 px afastado 2 px), desligado (50% de opacidade, sem mouse).

### Botão flutuante — `AddButton`

O (+) no canto do Hoje e das listas. Abre a folha "Adicionar" (abaixo). Único botão com sombra (`elevation.fab`).

### Campos — `LarTextField`

- Fundo `surface`, borda de 1,5 px `outlineStrong` (`primary` com o foco), cantos `radius.md` (14), altura mínima 50 px, padding 0 × 14.
- Rótulo sempre visível acima do campo (não só como dica dentro).
- Ícone à esquerda quando ajuda ("Buscar alimento", "Endereço do servidor").
- Erro: borda `state.error` e uma frase embaixo, com ícone, dizendo o que fazer.
- Foco: borda `primary` de 1,5 px mais um anel de 1 px da mesma cor, sem o contorno do navegador por cima.
- Lista de escolha (`LarSelect`): rótulo em cima, mesma borda, canto e altura (44) dos campos da linha.
- Exemplos no quadro: "Endereço do servidor", "Título", "Buscar alimento", "Número do documento".

### Etiquetas e chips — `LarChip`

| Tipo | Aparência | Exemplos |
|---|---|---|
| Etiqueta de módulo | Tom claro do módulo, ícone e texto na cor do módulo | Escola, Saúde, Casa |
| Informação | `surfaceVariant`, texto `onBackgroundMuted` | PDF, Repete toda semana |
| Estado | Tom claro do estado, ícone e texto na cor do estado | Vence em 20 dias, Offline |
| Ação | `primaryContainer`, ícone e texto `primary` | Manter offline |
| Pessoa | Avatar de 24 px e nome | Ana, Bruno |

Pílula, padding 3 × 9 px, texto `label` sem caixa alta.

### Seleção — `Segmented`

Seletor tipo "Dia · Semana · Mês": trilho `surfaceVariant` em pílula, opção ativa em `surface` com texto `primary`.

### Interruptor — `LarSwitch`

28 px de altura, trilho `primary` ligado e `#CFC5B6` desligado.

### Avatares — `PersonAvatar`

- Tamanhos: 24, 28, 32, 40, 56, 64 e 76 px.
- Inicial em Nunito 800, na cor de inicial da pessoa, sobre o tom claro dela, com anel na cor cheia (`tokens.md`, Pessoas e Sombras e bordas). Tamanhos maiores no seletor de perfil (76 px).
- Com foto: a foto entra no lugar da inicial e o anel fica.
- Lido pelo leitor de tela com o nome da pessoa.

### Itens de lista — `ListRow`

Linha de 12 px entre itens, conteúdo em até três partes:

| Parte | Exemplo |
|---|---|
| Começo | Caixa de marcar (lista de compras), placa de ícone do módulo (40 px) ou avatar |
| Meio | Título em `listItem`; linha de apoio em `support` ("2 caixas · pedido por Clara", "09:30 · Escola · Clara") |
| Fim | Ação ("Tomei"), avatar de quem pediu, ou seta |

- Item marcado na lista de compras: texto riscado em `onBackgroundMuted`, desce para "Pegos".
- Toque longo (app) ou mouse por cima (web) mostra as ações secundárias.

### Cartões — `LarCard`

`surface`, borda de 1 px `outline`, cantos `radius.lg` (18), padding 16. O Hoje é feito de cartões (ADR 0030): cada cartão tem título de seção, até 3 linhas e "Ver tudo".

### Avisos — `Notice`

Faixa com ícone, uma frase e, quando há, a ação. Cantos 14, padding 12 × 16.

| Tipo | Aparência | Exemplo |
|---|---|---|
| Offline | `surfaceVariant`, ícone offline | "Sem conexão com a casa. 2 mudanças esperando a VPN." |
| Atenção | `accentContainer`, texto `onAccentContainer` | "O RG de Clara vence em 20 dias." + "Ver" |
| Erro | Tom claro de erro | "Davi não tomou o remédio das 14:00." |
| Confirmação passageira (snackbar) | `onBackground` com texto `surface` | "Item marcado como pego." + "Desfazer" |

O snackbar some em 4 s. Desfazer é a regra para ações rápidas (marcar, concluir); diálogo de confirmação só para o que não dá para desfazer.

### Estado vazio — `EmptyState`

Ícone grande do módulo, título curto, uma frase gentil e no máximo um botão. Respiro de 32 px.

> **Nada para hoje**
> Aproveite a tarde. O que entrar na agenda aparece aqui.
> [Novo evento]

### Navegação — `BottomBar` (app)

| Papel | Abas |
|---|---|
| Adulto | Hoje, Agenda, Listas, Saúde, Mais |
| Criança (F4) | Hoje, Agenda, Tarefas, Compras |

- "Mais" leva a Documentos, Família, Lembretes e Ajustes.
- Item ativo: pílula `primaryContainer` atrás do ícone (30 px de altura, cantos 15), ícone com traço 2,2 px em `primary`, texto em `primary`.
- Na F1 a aba Saúde aparece só a partir da F2. Até lá, quatro abas: Hoje, Agenda, Listas, Mais.

### Folha que sobe — `AddSheet` (app)

Aberta pelo (+). Cantos de 28 no topo, sombra `elevation.sheet`. Opções com placa de ícone do módulo:

| Opção | Linha de apoio | Fase |
|---|---|---|
| Evento | na agenda da família | F1 |
| Item ou tarefa | numa das listas | F1 |
| Registro de saúde | consulta, exame, vacina, remédio | F2 |
| Documento | foto ou arquivo | F1 |

## Só da web

### Busca em tudo — `CommandPalette`

- Abre com **Ctrl K** de qualquer tela. Fecha com Esc.
- Um campo e resultados agrupados: pessoas, documentos, exames (só os que o usuário pode ver), ações ("Enviar resultado de exame", "Novo evento na agenda").
- Cada resultado com placa de ícone e uma linha de apoio ("vence em 20 dias"). Enter abre.
- Na F1 busca pessoas, documentos, eventos, listas e tarefas, e as ações da F1. A busca é feita na API, com a mesma regra de permissão.

### Tabela — `DataTable`

- Cabeçalho em `tableHeader`, clicável para ordenar (seta no ativo).
- Linha de 52 px, inteira clicável. Mouse por cima: `surfaceVariant`. Selecionada: `primaryContainer`.
- Larga demais: rola de lado dentro da moldura (cartão com cantos 16).
- Exemplo do quadro: Documentos com as colunas Documento, De quem, Validade, Situação.

### Área de envio — `DropZone`

| Estado | O que mostra |
|---|---|
| Parada | "Arraste PDFs e fotos" + "ou escolha no computador" + botão "Escolher arquivos" |
| Arquivo por cima | Fundo `primaryContainer`: "Solte para enviar 3 arquivos" |
| Enviando | Uma linha por arquivo: tipo, nome, barra de progresso em `accent`, porcentagem |

Depois de soltar, a pessoa diz de quem é cada arquivo e de que tipo.

### Visualizador de PDF — `PdfViewer`

Fundo cinza quente, páginas brancas, barra com nome do arquivo, "página 1 de 2", ampliar, baixar e imprimir. Abrir registra no histórico de acesso quando é exame ou documento (`../06-seguranca.md`).

### Barra lateral — `Sidebar`

232 px, `surface`. Só aparecem os itens que já existem; sem tela própria, o início abre Listas até o Hoje existir. Até 899 px a barra vira um menu no topo. De cima para baixo:

1. Assinatura (símbolo e "Nosso Lar").
2. "Buscar em tudo" com o atalho Ctrl K.
3. Hoje, Semana, Agenda, Listas, Tarefas, Lembretes.
4. Grupo **CASA**: Documentos, Família.
5. Grupo **SAÚDE** (F2): Visão geral, Exames, Vacinas, Remédios, Alimentação, Corpo e atividade.
6. Embaixo: Ajustes, quem está usando (avatar e nome) e o estado da conexão ("Conectado à casa", ponto `state.success`).

Item: cantos 12, padding 0 × 12, ativo em `primaryContainer`.

### Cabeçalho da página — `PageHeader`

Sobretítulo em `support` ("Compras e listas" em Listas, "Pessoas, papéis e responsáveis" em Família), título em `titlePage` e, à direita, as ações da página.

### Diálogo — `ConfirmDialog`

Só para confirmar o que não dá para desfazer ou para tarefas curtas (enviar exames). Título com a pergunta ("Apagar o RG de Clara?"), uma frase com a consequência ("O arquivo some do servidor e dos celulares. Não dá para desfazer."), botões "Cancelar" e a ação com verbo em `danger`. Nas tarefas curtas que não apagam nem tiram nada (grupo, responsáveis, dar acesso), a ação é `primary`.

### Dica no mouse — `Tooltip`

Fundo `onBackground`, texto `surface`, cantos 8. Todo botão só com ícone tem uma ("Manter offline no celular de Ana").

### Filtro de pessoas — `PersonFilter`

Fileira de chips: "Todos" e um chip com avatar por pessoa. Pode marcar vários. Usado na Semana, Agenda, Tarefas e Documentos.

### Atalhos

| Atalho | Ação |
|---|---|
| Ctrl K | Buscar em tudo |
| N | Novo, na tela em que está |
| G depois H | Ir para Hoje |
| G depois S | Ir para a Semana |
| / | Filtrar a tabela |
| Esc | Fechar painel ou diálogo |

Atalhos de uma letra não funcionam com o foco num campo de texto.
