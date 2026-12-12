# Tokens

Os números do visual, iguais no app Android (Material 3 no Compose) e na web (variáveis de CSS e Tailwind v4). A origem é o pacote do Stitch (`stitch/design-system.md`, ADR 0039). **Este arquivo manda**: se o pacote e este arquivo discordarem, vale este.

Regra de ouro: **nenhuma cor, letra, canto ou espaço fora desta lista.** Na web, o `@theme` só conhece estes nomes, então uma cor fora do sistema nem compila. No app, tudo vem do `MaterialTheme` e de `LarTheme`.

Nomes: o da esquerda é o papel do Material 3 (o mesmo no Stitch). Na web é a variável `--color-<papel>` e a classe do Tailwind `bg-<papel>`, `text-<papel>`, `border-<papel>`. No Compose é `MaterialTheme.colorScheme.<papel>` (em camelCase).

## Cores

### Base

| Papel | Claro | Escuro | Uso |
|---|---|---|---|
| `background`, `surface` | `#FBF8F3` | `#181411` | Fundo da página |
| `surface-bright` | `#FFFDF9` | `#38302A` | Cartões, campos, diálogos, barra de baixo |
| `surface-container-lowest` | `#FFFDF9` | `#120F0C` | Não usado nas telas: no escuro é mais fundo que a página. Peça elevada usa `surface-bright` |
| `surface-container-low` | `#F5F0E6` | `#1F1A16` | Barra lateral, faixas |
| `surface-container` | `#EFE8DC` | `#26201B` | Passar o mouse, linha escolhida suave |
| `surface-container-high` | `#E8DFD1` | `#302923` | Botão neutro apertado |
| `surface-container-highest` | `#E2D8C8` | `#3B332C` | Fundo neutro mais forte |
| `outline-variant` | `#E2D8C8` | `#473D35` | Linhas de separação, bordas de cartão (com 60% de opacidade) |
| `surface-variant` | `#EFE8DC` | `#473D35` | Fundos de ícone, chips neutros |
| `surface-dim` | `#EDE5D8` | `#14100E` | Fundo atrás de diálogo |
| `on-background`, `on-surface` | `#2A241D` | `#EFE8DC` | Texto principal |
| `on-surface-variant` | `#6A5F52` | `#C9BEB0` | Texto secundário e rótulos |
| `outline` | `#8C7F70` | `#968A7C` | **Borda de campo e caixa de marcar** (3:1), ícone sem texto |
| `inverse-surface` | `#2A241D` | `#EFE8DC` | Avisos curtos (snackbar), dica |
| `inverse-on-surface` | `#FBF8F3` | `#2A241D` | Texto sobre `inverse-surface` |
| `inverse-primary` | `#E6B89C` | `#6B4226` | Ação dentro do snackbar |
| `shadow` | `#2A241D` | `#000000` | Cor das sombras |
| `scrim` | `#000000` | `#000000` | Atrás de diálogo, a 40% |

### Marca e ação

| Papel | Claro | Escuro | Uso |
|---|---|---|---|
| `primary` | `#6B4226` | `#E6B89C` | Botão principal, item escolhido, links |
| `on-primary` | `#FFFDF9` | `#3D210E` | Texto sobre `primary` |
| `primary-container` | `#845433` | `#54331C` | Passar o mouse no botão principal, placa da marca |
| `on-primary-container` | `#FFFDF9` | `#FBE8DA` | Texto sobre `primary-container` |
| `secondary` | `#8A5410` | `#F2C57C` | Destaque quente, texto de aviso de atenção |
| `on-secondary` | `#FFFDF9` | `#422700` | Texto sobre `secondary` |
| `secondary-container` | `#FBEBCB` | `#5E3905` | Botão secundário, chip de destaque |
| `on-secondary-container` | `#5E3706` | `#FBEBCB` | Texto sobre `secondary-container` |
| `tertiary` | `#4E6A45` | `#B4CFA9` | Realce verde calmo |
| `on-tertiary` | `#FFFDF9` | `#1E3317` | Texto sobre `tertiary` |
| `tertiary-container` | `#E2EDD6` | `#324B29` | Chip verde |
| `on-tertiary-container` | `#22381C` | `#E2EDD6` | Texto sobre `tertiary-container` |
| `accent` | `#E9A23B` | `#E9A23B` | A luz âmbar: "Tomei", ponto de atenção, brilho da marca. Nunca texto nem ícone sozinho sobre fundo claro (2,1:1) |

### Estados

Só para dizer o que aconteceu. Nunca decoram.

| Papel | Claro | Escuro | Uso |
|---|---|---|---|
| `success` | `#2E6F4E` | `#B4CFA9` | Ativo, conectado, feito |
| `on-success` | `#FFFDF9` | `#1E3317` | Texto sobre `success` |
| `success-container` | `#E2EDD6` | `#324B29` | Fundo de aviso de sucesso |
| `on-success-container` | `#22381C` | `#E2EDD6` | Texto no container |
| `warning` | `#8A5410` | `#F2C57C` | A vencer, atenção |
| `on-warning` | `#FFFDF9` | `#422700` | Texto sobre `warning` |
| `warning-container` | `#FBEBCB` | `#5E3905` | Fundo de aviso de atenção |
| `on-warning-container` | `#5E3706` | `#FBEBCB` | Texto no container |
| `error` | `#B42318` | `#FFB4AB` | Erro, apagar |
| `on-error` | `#FFFDF9` | `#690005` | Texto sobre `error` |
| `error-container` | `#FDE8E6` | `#93000A` | Fundo de aviso de erro |
| `on-error-container` | `#7A160E` | `#FFDAD6` | Texto no container |

Estado nunca vai só em cor: sempre junto de ícone ou texto ("Ativo" com ponto, "Sem conexão com a casa").

### Pastéis (etiquetas, módulos, chips)

Mesmos nos dois modos. Sempre o par: fundo pastel e texto escuro `on-pastel-*` (contraste acima de 4,5:1).

| Fundo | Texto | Uso sugerido |
|---|---|---|
| `pastel-butter` `#FBEBCB` | `on-pastel-butter` `#5E3706` | Atenção suave, Compras, aniversário |
| `pastel-sky` `#DCE8F2` | `on-pastel-sky` `#183B56` | Agenda, informação |
| `pastel-sage` `#E2EDD6` | `on-pastel-sage` `#22381C` | Tarefas, feito |
| `pastel-peach` `#F6DFD6` | `on-pastel-peach` `#5C2212` | Documentos, escola |
| `pastel-lavender` `#F6DDE6` | `on-pastel-lavender` `#5A2036` | Saúde, lembretes |

### Pessoas

Cada pessoa escolhe uma cor no perfil. O avatar tem fundo pastel, **inicial escura** `on-pastel-*` e um anel fino na cor cheia `member-*`. A cor também marca a pessoa nos eventos e filtros, **sempre com a inicial ou o nome junto**.

| Token (`person.color`) | Nome na tela | Fundo (pastel) | Inicial | Anel e ponto (`member-*`) |
|---|---|---|---|---|
| `person.1` | Âmbar | `pastel-butter` | `on-pastel-butter` | `member-ochre` `#B38036` |
| `person.2` | Azul | `pastel-sky` | `on-pastel-sky` | `member-river` `#4E7491` |
| `person.3` | Verde | `pastel-sage` | `on-pastel-sage` | `member-sage` `#4B6D43` |
| `person.4` | Rosa | `pastel-lavender` | `on-pastel-lavender` | `member-plum` `#9B5B72` |
| `person.5` | Pêssego | `pastel-peach` | `on-pastel-peach` | `member-apricot` `#D98A4E` |

O anel é **decorativo**: quem identifica a pessoa é a inicial (ou o nome) sobre o pastel, com mais de 8:1. Por isso o anel de `member-apricot` e `member-ochre` (abaixo de 3:1) é aceito.

`member-pine` (`#6B4226`) existe no pacote mas não é uma cor de pessoa: é a cor da marca. Mais de 5 pessoas: as cores repetem em ordem. O campo `person.color` guarda o nome do token, não o valor.

### Modo escuro

Liga pela **Aparência** de Ajustes (`../modulos/ajustes.md`), na web e no app: Claro, Escuro ou igual ao aparelho. Os valores escuros estão nas tabelas acima; `success` e `warning`, que o pacote não trazia, usam os de `tertiary` e `secondary` escuros. Pastéis e cores das pessoas são iguais nos dois modos. O favicon e o ícone do app não mudam. A página de impressão é sempre preta sobre branco.

## Letras

Nunito para títulos e números grandes, Figtree para todo o resto, Source Code Pro para código (endereço do servidor, chave). Empacotadas no app e na web (ADR 0039); nada vem do Google.

| Papel | Família | Tamanho / linha | Peso | Espaçamento |
|---|---|---|---|---|
| `display-lg` | Nunito | 40 / 48 | 800 | -0,5 |
| `headline-lg` | Nunito | 30 / 36 | 800 | -0,25 |
| `headline-md` | Nunito | 22 / 28 | 800 | -0,2 |
| `headline-sm` | Nunito | 18 / 24 | 800 | 0 |
| `title-md` | Nunito | 16 / 22 | 700 | 0 |
| `body-lg` | Figtree | 16 / 24 | 400 | 0 |
| `body-md` | Figtree | 14 / 20 | 400 | 0 |
| `body-sm` | Figtree | 13 / 18 | 400 | 0 |
| `label-lg` | Figtree | 14 / 20 | 600 | 0,1 |
| `label-md` | Figtree | 12 / 16 | 600 | 0,2 |
| `label-sm` | Figtree | 11 / 14 | 600 | 0,3 |
| `mono-sm` | Source Code Pro | 12 / 16 | 400 | 0 |

- No app: tamanhos em `sp` (respeitam a letra do Android); `display-lg` vira 32/38 e `headline-lg` 26/32 no celular (`display-lg-mobile`, `headline-lg-mobile` do pacote).
- Na web, a classe é `text-<papel>` (ex.: `text-body-md`); família `font-display` (Nunito), `font-body` (Figtree), `font-mono`.
- Frases em *sentence case*. Nada em caixa alta, nada em itálico para dar ênfase. Números com `tabular-nums` quando alinhados em coluna.

## Espaços

Grade de 4 px. Valores do pacote: `gutter-xs` 4, `gutter-sm` 8, `gutter-md` 16, `gutter-lg` 24, `gutter-xl` 32, `section` 40, `page-margin` 32. Além desses, a web usa a escala normal de 4 px do Tailwind (`px-3.5` = 14 é aceito, como nas telas do Stitch).

- Cartão: 20 px (compacto) ou 24 px de padding. Página: 32 px nas laterais. Entre cartões: 24 px.
- Linhas de lista e de tabela: 56 px (48 quando for muito densa).

## Cantos

| Token | Valor | Uso |
|---|---|---|
| `sm` | 8 | Dicas, botões pequenos dentro de linha |
| `md` (padrão) | 12 | Linhas de lista e de tabela, itens da barra lateral |
| `lg` | 16 | Campos, containers secundários |
| `xl` | 20 | Cartões e painéis principais |
| `full` | 9999 | Botões, etiquetas, chips, avatares |

### Cantos concêntricos

Uma peça arredondada **encostada no canto** de outra curva em volta do mesmo centro: **raio de dentro = raio de fora − espaço** entre as duas. Vale para toda tela nova, no app e na web.

- O espaço é o padding até o canto; se for diferente em cima e ao lado, vale o menor.
- O raio de dentro sai sempre da tabela: mínimo `sm` (8); um resultado entre dois valores vai para o de baixo.
- Se o espaço é igual ou maior que o raio de fora, os cantos não se encontram: a peça fica com o canto normal dela (campo num cartão continua `lg`).
- Pílulas e círculos (`full`) ficam como estão.
- Conteúdo sem espaço até a borda (tabela, faixa) é recortado pelo cartão (`overflow-hidden` na web, a `Surface` no app).

## Sombras e bordas

- Cartão: borda de 1 px `outline-variant` a 60% e sombra `shadow-sm` (`0 1px 2px` a 5%). Diálogo e menu: uma sombra mais funda, sempre quente e suave (`0 8px 24px` a 12% de `shadow`).
- Nunca sombra pesada, brilho ou borda escura em cartão. A borda de **campo** é a única forte: `outline`, 1,5 px.

## Movimento

- Controles respondem em 120 ms (`ease-out`). Painéis e avisos entram em 220 ms (`cubic-bezier(0.2, 0, 0, 1)`) e saem em 150 ms (`cubic-bezier(0.3, 0, 1, 1)`).
- Só `transform`, `opacity` e cor. Com "reduzir movimento" ligado, sem animação.

## Acessibilidade

- **Alvo de toque ou clique de 44 px** (o ícone sozinho também). Só o botão de texto dentro de uma linha pode ter 36 px. No app, 48 px.
- Contraste: texto 4,5:1; bordas, ícones e foco 3:1. Os textos escuros sobre pastel (pessoas e etiquetas) passam de 8:1, e a borda `outline` sobre `surface-bright` dá cerca de 3,8:1. O anel de pessoa e o `accent` são decorativos e não carregam informação sozinhos. Testes na web e no app conferem os pares dos dois modos.
- Foco do teclado sempre visível: `ring-2 ring-primary ring-offset-2`. Mesmo com contraste forçado do Windows, o contorno aparece.
- A estrela de favorito cheia usa `secondary` (6:1 sobre o cartão), não `accent`.
- Informação nunca só por cor. Ícone sempre com rótulo ou dica (`aria-label` na web).
- A família inteira usa: letra a partir de 14 px, e 16 px no texto corrido.

## Ícones

**Material Symbols Outlined**, nos dois lugares: fonte variável empacotada (ADR 0039), com o eixo de preenchimento (`FILL`) para a estrela cheia e as caixas marcadas. Tamanho padrão 20 px na web (24 nos botões de ícone, 48 nos estados vazios) e 24 dp no app. Cor do texto ao redor, nunca cor própria, exceto o estado.

Nomes usados (o ícone é guardado como dado nas listas, por isso a tabela é única, e a primeira coluna é o que o banco guarda):

| Dado ou uso | Símbolo |
|---|---|
| `cart` (lista) | `shopping_cart` |
| `pill` | `medication` |
| `gift` | `redeem` |
| `suitcase` | `luggage` |
| `home` | `home` |
| `list` | `list` |
| Listas (navegação) | `checklist` |
| Família | `group` |
| Hoje, Agenda, Tarefas | `today`, `calendar_month`, `task_alt` |
| Documentos, Saúde, Ajustes, Mais (app) | `description`, `favorite`, `settings`, `more_horiz` |
| Mais (barra de baixo do app) | `menu` |
| Arrastar (app) | `drag_indicator` |
| Imprimir, Mais opções | `print`, `more_horiz` |
| Estrela | `star` (com `FILL` quando é favorito) |
| Aniversário | `cake` |
| Editar, Apagar, Fechar | `edit`, `delete`, `close` |
| Marca | `cottage` |
| Sair, Voltar, Adicionar | `logout`, `arrow_back`, `add` |
| Aviso, Sem conexão, Pronto | `warning`, `cloud_off`, `check` |
| Celular | `smartphone` |
| Servidor, endereço da casa | `dns` |
| Foto, Pessoa, Senha | `photo_camera`, `person`, `lock` |
| Mostrar, Esconder | `visibility`, `visibility_off` |

No app, cada símbolo vira um **vetor** (`res/drawable/ms_<símbolo>.xml`, 24 dp) gerado da mesma fonte por `android/tools/fontes.py`, em duas versões quando preciso (`FILL` 0 e 1, como `ms_star_fill`). Não há fonte de ícones em tempo de execução e `material-icons-extended` é proibido.

Na web, o glifo é desenhado por `::before` com o nome em `data-icon`, e o `<span>` leva `aria-hidden="true"`: o nome do símbolo nunca vai para o texto da página, nem para a leitura de tela, nem para a cópia. Um ícone novo entra na tabela quando a primeira tela precisa dele.

## No app (Compose)

Código em `android/app/src/main/kotlin/lar/app/ui/theme/`. Os testes JVM leem as tabelas deste arquivo e comparam com o código, então uma cor, letra ou canto muda aqui e no tema juntos.

- **Cores:** `lightColorScheme` e `darkColorScheme` do Material 3 com todos os papéis das tabelas; `LarTheme(dark)` escolhe, e por padrão segue a configuração do app. Os que não têm token seguem este mapa: `surfaceTint` = `surface` (os papéis `*Fixed*` não são usados); `surfaceContainer*` como nas tabelas. O que o Material não conhece (pastéis, `member-*`, `success`, `warning`, `accent`) vive em `LarTheme.colors`, e `LarTheme.colors.person(token)` devolve fundo, inicial e anel da pessoa (`person.1` a `person.5`; token desconhecido cai em `person.1`).
- **Letras:** `Typography` com Nunito 700/800, Figtree 400/600/700 e Source Code Pro 400, em `sp`. Mapa: `displayLarge` = `display-lg` (32/38 no celular), `displayMedium` e `displaySmall` = `display-lg` também, `headlineLarge` = `headline-lg` (26/32), `headlineMedium` = `headline-md`, `headlineSmall` = `headline-sm`, `titleLarge` = `headline-sm`, `titleMedium` = `title-md`, `titleSmall` = `label-lg`, `body*` e `label*` pelo mesmo nome; `mono-sm` em `LarTheme.mono`.
- **Cantos:** `extraSmall` = `small` = 8, `medium` = 12, `large` = 16, `extraLarge` = 20; `full` em `CircleShape`.
- **Espaços:** `LarTheme.spacing` (4, 8, 16, 24, 32, 40) em dp.
- **Escuro:** a escolha da Aparência vai para o Android (`UiModeManager.setApplicationNightMode`), então a tela de abertura (`values-night`), o tema e os ícones das barras do sistema seguem juntos.

## Grade da web

- Barra lateral fixa de 256 px (`surface-container-low`). Conteúdo fluido com no máximo **1180 px** e 32 px de margem. Abaixo de 900 px a barra vira gaveta e as colunas empilham (a web é para computador, mas não quebra em janela menor).
- Páginas de duas colunas: lista à esquerda (4 de 12) e conteúdo à direita (8 de 12).
- Tabelas: cabeçalho em `label-md`, linhas de 56 px, linha escolhida com `surface-container` e barra de 3 px `primary` à esquerda.

## Marca

A placa da casa: o símbolo `cottage` em branco sobre `primary-container`, canto `lg`, 40 px. O nome "Nosso Lar" em Nunito 800. O favicon e o ícone do app usam a mesma placa. No Android o ícone de abrir o app é a casa branca sobre `primary-container`, na zona segura de 66 dp, e a versão monocromática (Android 13+) usa só a casa; o formato final vem da máscara do sistema. O lugar de cada uma está em `componentes.md` (`BrandMark`).
