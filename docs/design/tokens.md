# Tokens

Os valores que viram o tema do Compose (`LarTheme`) e as variáveis CSS da web (`--lar-*`). Os nomes na coluna "Token" são os do código; os nomes em português são os do quadro.

Fonte: quadros "Guia · fundamentos", "Guia · ícones, forma e tom" e "Guia web: fundamentos" (links em `telas.md`).

## Cores

### Base, modo claro

| Token | Nome no quadro | Valor | Uso |
|---|---|---|---|
| `background` | Linho | `#F6F1E9` | Fundo das telas |
| `surface` | Papel | `#FFFDF9` | Cartões, barras, barra lateral, tabelas |
| `surfaceVariant` | Areia | `#EFE8DC` | Campos, trilhos, chips neutros, linha de tabela no mouse |
| `outline` | Borda | `#E2D8C8` | Linhas de 1 px, borda de cartão |
| `onBackground` | Tinta | `#2A241D` | Texto principal |
| `onBackgroundMuted` | Tinta 2 | `#6A5F52` | Texto de apoio (5,5:1 sobre Linho) |
| `onBackgroundSubtle` | — | `#8F8577` | Dica dentro do campo vazio. Não usar em texto que precisa ser lido |
| `outlineStrong` | — | `#948979` | Borda de campo e de caixa de marcar vazia (3:1 sobre `surface` e `background`) |
| `primary` | Nogueira | `#6B4226` | Marca, botão principal, item ativo, foco, links |
| `primaryPressed` | — | `#4E2F1A` | Botão e link com mouse por cima ou pressionado |
| `primaryContainer` | Nogueira clara | `#F0E2D3` | Item ativo da navegação, linha selecionada |
| `accent` | Âmbar | `#E9A23B` | "Tomei", progresso, meta, o que "acende o dia". **Nunca texto** e nunca botão de apagar |
| `accentContainer` | Âmbar claro | `#FBEBCB` | Fundo de aviso de atenção |
| `onAccentContainer` | — | `#8A5410` | Texto sobre Âmbar claro |

### Módulos

Cada módulo tem uma cor de ícone e um tom claro para a placa do ícone e os chips.

| Token | Módulo | Ícone | Tom claro |
|---|---|---|---|
| `module.agenda` | Agenda | `#2F6B8A` | `#DCEAF1` |
| `module.lists` | Listas e tarefas | `#4D6929` | `#E4ECD6` |
| `module.documents` | Documentos | `#55606E` | `#E3E6EA` |
| `module.health` | Saúde | `#A8452F` | `#F6DFD6` |
| `module.family` | Família | `#6B4226` | `#F0E2D3` |
| `module.reminders` | Lembretes | `#8A5410` | `#FBEBCB` |

### Estados

Cada estado vem **sempre com ícone e texto**, nunca só com a cor.

| Token | Estado | Cor | Tom claro | Exemplo |
|---|---|---|---|---|
| `state.success` | Sucesso | `#37704A` | `#DDEDE1` | "Tomado às 08:12" |
| `state.warning` | Atenção | `#8A5410` | `#FBEBCB` | "Vence em 20 dias" |
| `state.error` | Erro | `#A63A2C` | `#F6DFD6` | "Dose esquecida" |
| `state.offline` | Offline | `#6A5F52` | `#EFE8DC` | "Sem conexão com a casa" |

### Pessoas

Cada pessoa escolhe uma cor no perfil. A cor aparece no anel do avatar e no ponto do evento na agenda, **sempre com a inicial junto**.

| Token | Cor cheia (anel, ponto) | Tom claro (fundo do avatar) | Inicial |
|---|---|---|---|
| `person.1` | `#C9821F` | `#FBEBCB` | `#7A4A0E` |
| `person.2` | `#3F78A6` | `#DCE8F2` | `#23506F` |
| `person.3` | `#5E8A3A` | `#E2EDD6` | `#3B5A22` |
| `person.4` | `#B0476C` | `#F6DDE6` | `#7E2848` |
| `person.5` | `#8B8178` | `#ECE7E1` | `#4A433C` |

Nas telas, as cores se chamam Âmbar, Azul, Verde, Rosa e Cinza, nessa ordem.

Mais de 5 pessoas: as cores repetem em ordem; a inicial continua diferenciando. O campo `person.color` (`03-modelo-de-dados.md`) guarda o nome do token (`person.1` a `person.5`), não o valor, para que a paleta possa mudar sem mexer nos dados.

### Modo escuro ("madeira escura")

| Token | Nome no quadro | Valor |
|---|---|---|
| `background` | Fundo | `#1C1813` |
| `surface` | Superfície | `#26211B` |
| `surfaceVariant` | Superfície 2 | `#312A22` |
| `onBackground` | Texto | `#F3ECE2` |
| `onBackgroundMuted` | Texto 2 | `#B8AC9C` |
| `primary` | Caramelo | `#E2B88E` |
| `accent` | Âmbar | `#F0B457` |

Valores que aparecem na tela "Hoje · modo escuro" e ainda não têm nome no guia (conferir no quadro ao implementar o tema escuro):

| Provável token | Valor |
|---|---|
| `outline` | `#3D352B` |
| `onBackgroundSubtle` | `#A2978A` |
| `state.success` | `#9ED3AE` |
| `module.agenda` | `#9CC6DD` |
| `state.warning` | `#F0C987` |

No claro, `onBackgroundSubtle` é `#8F8577` e `outlineStrong` é `#948979` (o quadro usa `#A2978A`, claro demais para borda de campo): ao fazer o tema escuro, conferir qual dos dois papéis o quadro usa.

Regra para o que faltar no escuro: o ícone de módulo e o estado usam a versão clara da cor (a que tem contraste ≥ 4,5:1 sobre `#26211B`), e o tom de fundo vira a cor com 18% de opacidade sobre a superfície. As cores de pessoa ficam iguais. O símbolo da casa fica em caramelo, com a luz mais forte, não mais fraca.

## Letras

Duas famílias, ambas do Google Fonts:

- **Nunito** (700 e 800): títulos e números. Redonda, boa em números grandes.
- **Figtree** (400, 500, 600 e 700): texto e interface. Clara em tamanhos pequenos, bons acentos.

### App (em sp, respeita o tamanho de letra do Android)

| Token | Família e peso | Tamanho / altura | Exemplo |
|---|---|---|---|
| `display` | Nunito 800 | 32 / 38 | "Bom dia, Ana" |
| `titleScreen` | Nunito 800 | 26 / 30 | "Agenda da semana" |
| `titleSection` | Nunito 800 | 17 / 22 | "Remédios de hoje" |
| `body` | Figtree 400 | 16 / 24 | Texto corrido |
| `listItem` | Figtree 600 | 15 / 20 | "Reunião de pais · Clara" |
| `support` | Figtree 400 | 13 / 18 | "Sincronizado às 08:40" |
| `label` | Figtree 600, caixa alta | 12 / 16 | "ESCOLA · SAÚDE" |
| `number` | Nunito 800 | 34 / 36 | "1.240 kcal" |

### Web (em px)

| Token | Família e peso | Tamanho / altura | Exemplo |
|---|---|---|---|
| `titlePage` | Nunito 800 | 30 / 36 | "Planejar a semana" |
| `titleSection` | Nunito 800 | 18 / 24 | "Tarefas de hoje" |
| `number` | Nunito 800 | 34 a 40 | "82,4 kg" |
| `body` | Figtree 400 | 15 / 22 | Texto corrido |
| `tableCell` | Figtree 400 e 600 | 14,5 / 20 | "RG · Clara · 24/12/2026" |
| `tableHeader` | Figtree 700, caixa alta | 12,5 | "VALIDADE" |

Na web, os demais tamanhos (`listItem`, `support`, `label`) seguem os do app em px.

## Espaços

Tudo em múltiplos de 4, no app e na web.

| Token | Valor | Uso |
|---|---|---|
| `space.1` | 4 | Entre ícone e texto |
| `space.2` | 8 | Dentro de chips |
| `space.3` | 12 | Entre itens de lista |
| `space.4` | 16 | Dentro de cartões, entre cartões (app) |
| `space.5` | 20 | Margem lateral da tela (app); entre cartões (web) |
| `space.6` | 24 | Entre seções |
| `space.8` | 32 | Respiro de telas vazias |
| `space.10` | 40 | Margem da página (web) |

## Cantos

| Token | Valor | Uso |
|---|---|---|
| `radius.xs` | 8 | Miniaturas, caixa de seleção |
| `radius.sm` | 12 | Placas de ícone, itens da barra lateral (web) |
| `radius.md` | 14 | Campos e avisos |
| `radius.lg` | 18 | Cartões, diálogo (web) |
| `radius.xl` | 28 | Folhas que sobem |
| `radius.pill` | 999 | Botões, chips, avatares, seletor Dia/Semana/Mês |

## Sombras e bordas

- **Sem sombra, com borda.** Cartão é `surface` sobre `background`, com borda de 1 px em `outline`.
- Só têm sombra o que fica por cima do resto:

| Token | Valor | Uso |
|---|---|---|
| `elevation.sheet` | `0 -6px 24px rgba(60,35,15,.16)` | Folha que sobe (app) |
| `elevation.fab` | `0 2px 10px rgba(42,36,29,.18)` | Botão flutuante (+) |
| `elevation.dialog` | `0 16px 48px rgba(42,36,29,.22)` | Diálogo e busca em tudo (web) |

- Fundo atrás de diálogo (web): `rgba(42,36,29,.42)`.
- Anel de avatar: `0 0 0 2px <surface>, 0 0 0 4px <cor da pessoa>` (2 px de respiro, 2 px de anel).

## Movimento

- Transições de **200 ms**, saindo rápido e chegando devagar (Compose: `FastOutSlowInEasing`; CSS: `cubic-bezier(.4,0,.2,1)`).
- "Tomei" e o visto da lista dão um pequeno pulo no ícone e vibram uma vez (`HapticFeedbackType.Confirm` ou equivalente).
- Nada pisca nem gira à toa. Indicador de progresso só quando a espera passa de 400 ms.
- Respeitar "remover animações" do Android e `prefers-reduced-motion` na web: sem pulo, só troca de estado.

## Acessibilidade

- Contraste de texto de pelo menos **4,5:1** (o Âmbar nunca é texto por isso).
- Alvos de toque de **48 px** no app; alvos de clique de **36 a 44 px** na web.
- O tamanho de letra do Android vale no app: nada com tamanho fixo em dp para texto.
- Cor de pessoa e de estado sempre com inicial, ícone ou texto.
- Todo botão só com ícone tem nome (`contentDescription` no app; `aria-label` e dica no mouse na web).
- Web: foco do teclado sempre visível, anel de 2 px em `primary`, afastado 2 px. Tudo funciona só com teclado.

## Ícones

- Um traço só: **1,8 px numa grade de 24**, pontas e cantos arredondados. No item ativo da navegação o traço vai a 2,2 px, na cor `primary`.
- Implementação: os próprios SVGs do quadro, em `web/src/icons.tsx` (no app, `ImageVector` com os mesmos desenhos). Nada de biblioteca de ícones.
- **Placa de ícone:** 40 px, cantos de 12, fundo no tom claro do módulo, ícone na cor do módulo. É o que diz de onde a coisa vem.
- Nomes dos ícones usados nas telas (a lista do quadro): Hoje, Agenda, Listas, Saúde, Mais, Documento, Família, Lembrete, Remédio, Vacina, Consulta, Exame (PDF), Peso, Atividade, Sono, Glicose, Refeição, Calorias, Código de barras, Compras, Escola, Aniversário, Repete, Horário, Local, Foto, Anexo, Manter offline, Offline, Sincronizar, Servidor, VPN, Bloqueio, Digital, Mostrar, Editar, Buscar, Filtrar, Etiqueta, Atenção, Ajustes, Aparência, Casa, Copiar, Adicionar, Feito, Sair, Compartilhar. Das telas vêm ainda: Imprimir, Mais opções, Fechar, Avançar e Voltar. Estrela e Informação não têm desenho no quadro e seguem o mesmo traço. Um arquivo `icons.kt` (e `icons.tsx`) liga cada nome ao desenho; cada ícone entra no arquivo quando a primeira tela precisa dele.

## Grade da web

| Coisa | Valor |
|---|---|
| Barra lateral | 232 px, fixa |
| Conteúdo | até 1.180 px, centralizado |
| Margem da página | 40 px |
| Entre cartões | 20 px |
| Linha de tabela | 52 px |

| Largura | Layout |
|---|---|
| 1280 px ou mais | Barra lateral fixa, conteúdo em duas colunas (principal e resumo ou detalhe) |
| 900 a 1279 px | Barra lateral fixa, uma coluna; o resumo desce. Tabelas rolam de lado |
| até 899 px | A barra vira menu no topo, tudo em uma coluna. No celular, o app é melhor |

## Marca

- Símbolo: uma casa com a luz acesa. Funciona em nogueira sobre linho, linho sobre nogueira e em uma cor só.
- Ícone do app: telhado e paredes em linho sobre nogueira, luz âmbar dentro. No escuro: caramelo sobre madeira escura.
- Abaixo de 24 px, usar só o ícone do app, não o símbolo solto.
- Assinatura: símbolo à esquerda, nome "Nosso Lar" em Nunito 800.
- Os arquivos finais (SVG do símbolo, ícone adaptativo do Android, favicon) são feitos na F0 a partir do quadro "Guia · fundamentos".
