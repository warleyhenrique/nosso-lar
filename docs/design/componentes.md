# Componentes

As peças que se repetem nas telas, no app (Compose) e na web (React). Tokens em `tokens.md`; referência de disposição em `stitch/` (ADR 0039).

**Regra:** na web, cada peça é um componente em `web/src/ui/`, reexportado por `web/src/components.tsx`. As telas só passam classes de **disposição** (grade, margem, colspan). Cor, canto, altura e letra vêm das variantes. Se uma tela precisa de um jeito novo, ele vira variante do componente, nunca uma classe solta. O Stitch às vezes mostra a mesma peça de jeitos diferentes; a tabela abaixo diz qual vale.

## Orientações da Apple que ainda valem

Do Human Interface Guidelines (Buttons, Toolbars, Text fields, Lists and tables):

- Um botão destacado por tela (no máximo dois). Para destacar a escolha, muda o estilo, nunca o tamanho.
- Ações no alto de um cartão são símbolos simples com dica; o que sobra vai em "Mais opções".
- Todo botão tem estado de pressionado. O que apaga é vermelho, e nunca o principal.
- Campos: rótulo sempre visível, mesma largura e espaço entre campos empilhados.
- Linhas de lista: texto curto, grupos separados por cabeçalho e espaço, e a linha escolhida marcada de forma fixa.

Para conferir as peças juntas contra o Stitch, rode `pnpm --filter @lar/web dev` e abra `/__catalogo` (existe só no modo de desenvolvimento; `web/src/ui/catalog.tsx`).

## Escolhas únicas

| Elemento | Valor único |
|---|---|
| Altura do botão | 44 px (app: 48). 36 px só dentro de linha de lista ou tabela |
| Letra do botão | `label-lg` |
| Foco | `ring-2 ring-primary ring-offset-2` |
| Botão de ícone | 36 px à vista e área de toque de 44 px; sem borda. O "Mais opções" do cabeçalho do cartão tem borda |
| Borda do campo | `outline`, 1,5 px; foco `primary` |
| Padding do cartão | `p-5` (compacto) ou `p-6` |
| Placa de ícone | 40 px com canto `lg`, ou 48 px com canto `xl` |
| Texto de botão | Verbo que diz o resultado: "Entrar", "Salvar pessoa", "Limpar pegos". Nunca "OK" ou "Confirmar" sozinhos |

## Componentes

### Botão — `LarButton`

| Variante | Fundo | Texto | Uso |
|---|---|---|---|
| `primary` | `primary` (mouse: `primary-container`) | `on-primary` (mouse: `on-primary-container`) | A ação principal. **Um por tela** |
| `secondary` | `secondary-container` | `on-secondary-container` | Ações ordinárias ("Imprimir", "Editar pessoa") |
| `ghost` | transparente | `primary` | Ação de texto ("Cancelar", "Mudar") |
| `danger` | `error-container` | `on-error-container` | O que apaga ou tira acesso |
| `plain` | transparente (mouse: a cor do texto a 10%) | a cor do texto em volta | Ação dentro de um `Notice` |

- Pílula. `size`: `md` (44 px) ou `sm` (36 px, só dentro de linha). Ícone opcional à esquerda, 8 px do texto, ao tamanho de 20.
- Estados: normal, mouse, pressionado (escurece), foco, desligado (50%, sem mouse), carregando (texto "Salvando…").
- Compose: `Button`, `FilledTonalButton`, `TextButton` com as cores acima.
- No app, o `primary` de formulário e de folha fica embaixo, na largura toda, com 52 dp de altura (ADR 0045).

### Botão de ícone — `IconButton`

Props: `icon`, `label` (vira `aria-label` e dica), `filled`, `pressed`, `tone` (`default`, `highlight` para a estrela cheia, na cor `secondary`, e `danger`). A dica aparece com mouse e com foco do teclado. No app, `IconButton` com `contentDescription`.

### Chip de ação e filtro — `ChipButton`, `FilterChips`

Chip de ação (os favoritos "Sempre compramos"): pílula `pastel-butter`, ícone `add` e texto. `FilterChips`: grupo de chips com `aria-pressed` (Todos, Casa, Avós, Novo grupo; depois o filtro de pessoas). Escolhido: `primary` com `on-primary`; não escolhido: `surface-container` com `on-surface`.

`Segmented`: duas ou três escolhas numa pílula `surface-container`, a escolhida em `surface-bright` com texto `primary` (a Aparência de Ajustes).

### Campos — `LarTextField`, `LarSelect`, `LarCheckbox`, `ColorPicker`

- Rótulo em cima (`label-lg`), campo de 44 px, canto `lg`, fundo `surface-bright`, borda `outline` de 1,5 px. Foco: borda e anel `primary`, uma só borda (nunca duas).
- Dica abaixo em `body-sm`; erro abaixo em `error` com ícone e texto, ligado ao campo por `aria-describedby`.
- Ícone à esquerda opcional (`person`, `lock`). Senha: botão "Mostrar" / "Esconder" dentro do campo.
- `LarSelect`: mesmo corpo, com seta. `LarCheckbox`: caixa de 20 px com `outline`, marcada `primary`. `ColorPicker`: cinco círculos de pessoa, escolha única (`radiogroup`), com o nome da cor em `aria-label`.
- Compose: `OutlinedTextField` com as mesmas cores.

### Cartão — `LarCard`

Props: `as` (`section` ou `article`), `padding` (`md` ou `lg`), `aria-label`. Fundo `surface-bright`, canto `xl`, borda `outline-variant` a 60%, sombra `shadow-sm`. Cartão clicável (`interactive`) sobe a borda para `outline` no mouse.

### Etiquetas — `Badge`, `StatusBadge`, `LarChip`

- `Badge`: contador ou papel (`count`, `role`: "Admin", "Membro", "em breve"), pílula pequena `label-sm`.
- `StatusBadge`: ponto de cor mais o texto ("Ativo" com `success`). Nunca só a cor.
- `LarChip`: etiqueta de informação com par pastel (módulo, escola, saúde).

### Avatar — `PersonAvatar`

Círculo de 32, 40 ou 56 px (e 96 no perfil), fundo pastel da pessoa, inicial escura em Nunito 800, anel de 2 px na cor `member-*`. Com foto: a foto recortada e o mesmo anel. Props: `name`, `color`, `photo`, `size`, `decorative` (esconde do leitor de tela quando o nome já está ao lado).

### Item de lista — `ListRow`, `ListPickerItem`

- `ListRow` (item da lista de compras): 56 px, caixa de marcar, texto (riscado e apagado quando pego), "pedido por" em `body-sm`, estrela e botões de editar e apagar à direita (aparecem no mouse e no foco).
- `ListPickerItem` (a escolha da lista): placa de ícone, nome, "6 para pegar" e, escolhido, fundo `primary-container` suave e barra de 3 px `primary`.

### Tabela — `Table`, `TableGroup`, `TableRow`, `DescriptionList`

- `Table`: cabeçalho `label-md` em `on-surface-variant`, linhas de 56 px, separadas por `outline-variant`. `TableRow` com `selected` e `onSelect`: linha inteira clicável e acessível pelo teclado (`role="row"` com o nome da pessoa).
- `TableGroup`: um bloco da `Table` com `grouped`, com o nome numa linha própria em `label-lg` (os blocos das Tarefas).
- `MarkButton`: a caixa de marcar sozinha, na célula de uma tabela, com o nome só para o leitor de tela.
- `TagChip`: a etiqueta de uma tarefa, um `LarChip` na cor pastel que a casa manda.
- `DescriptionList`: pares termo e detalhe (Parentesco, Cor, Como entra), 14/20.

### Avisos — `Notice`, `Snackbar`, `EmptyState`, `ConfirmDialog`

- `Notice`: faixa com ícone, texto e ação opcional; tons `info`, `warning`, `error`, `success`. Erro de campo e de tela têm `role="alert"`.
- `Snackbar`: `inverse-surface`, 4 s, com "Desfazer". Apagar item, "Limpar pegos" e desfazer seguem a spec de Listas.
- `EmptyState`: ícone de 48 px em `on-surface-variant`, frase que diz o que falta e o próximo passo.
- `ConfirmDialog`: sobre `scrim`, cartão `xl`, ícone opcional, título, texto, "Cancelar" (ghost) e a ação. Foco preso e `Esc` fecha. Só para o que não tem "Desfazer" (apagar pessoa, descartar mudanças).
- **Descartar mudanças (app):** nos formulários de tarefa, evento, documento e lembrete e nas janelas de item, lista, etiqueta, tipo de documento e restrições alimentares, "Cancelar", o voltar do celular e, nas janelas, o toque fora fecham direto quando nada mudou. Com mudança, aparece "Descartar as mudanças?", com "Continuar editando" e "Descartar" (vermelho). Se outra pessoa apaga o que está sendo editado, fecha sem perguntar. O que se cria de dentro do formulário (etiqueta, tipo de documento) já está salvo e não volta atrás.
- Critério: dado um formulário aberto e alterado, quando a pessoa volta, então o app pergunta antes de fechar; sem alteração, fecha direto.
- Nas janelas do app (detalhe de evento, tarefa e lembrete; editar etiqueta, tipo de documento e lista), o que apaga fica na linha dos botões, à esquerda; fechar e a ação principal, à direita.

### Navegação — `Shell`, `NavItem`, `PageHeader`

- `Shell` (web): barra lateral de 256 px, marca no alto, itens, e no pé o avatar com nome, papel e "Sair", mais o estado da conexão ("Conectado à casa", `role="status"`). Conteúdo ao lado, 1180 px no máximo.
- `NavItem`: ícone e rótulo, 44 px, canto `md`. Atual: `primary` com `on-primary`. `soon`: texto apagado e `Badge` "em breve", `aria-disabled`, sem link e sem foco.
- Itens da barra, em ordem: Hoje, Agenda, Listas, Tarefas, Família, Documentos, Saúde, Ajustes. Item sem tela aparece como "em breve".
- `PageHeader`: título `headline-lg`, uma frase de apoio, "Voltar para ..." quando for subpágina, e ações à direita. Pode ter ainda a frase de situação (`situation`), em `title-md` e `on-surface`, como o "4 coisas pra hoje." do Hoje (ADR 0045).
- App: `BottomBar` com os mesmos itens principais e `AddSheet` (folha que sobe, com uma linha de ícone e nome por opção) para adicionar. Formulário de criar no app (Novo evento) também abre como folha de formulário (`FormSheet`): alça, título em destaque, campos em linhas com ícone e o botão principal embaixo (ADR 0045). A barra é `surface-bright`; o item escolhido tem a pílula `pastel-butter` com o ícone em `on-pastel-butter` e o rótulo em `primary`. Na web, o mesmo "Adicionar" é um botão no alto do Hoje que abre as opções.

### Marca — `BrandMark`, `IconTile`

`BrandMark`: a placa da casa (`tokens.md`, Marca). `IconTile`: placa de 40 ou 48 px com o ícone, `tone` `primary` (fundo `primary` a 10%) ou `neutral`, ou `module` (fundo e ícone no par pastel do módulo, ADR 0045). `ModuleTile`: cartão pequeno da grade "Módulos" do Hoje, com o `IconTile` do módulo, o nome em `label-lg` e a contagem em `label-md`. `ProgressBar`: barra fina de 6 dp em `surface-container` com a parte feita em `accent`, sempre ao lado de um texto que diga o mesmo (contagem das Listas). `DayTile`: placa de 44 px com canto `lg` em `surface-container-low`, o dia da semana em `label-sm` e o número em `title-md` (Próximos dias do Hoje); o leitor de tela ouve "sex, 11/06".

## No app (Compose)

No app, o `LarCard` não tem espaço por dentro, para a divisória e o toque irem até a borda; `ListRow`, títulos e textos recuam md (16) dela, com md entre o ícone e o texto. A linha com caixa de marcar começa em xs, porque o alvo de 48 dp dá o recuo. Um Ghost na beira do conteúdo usa `ghostEdge`, e o rótulo alinha com o texto. Fora de cartão (diálogo, formulário), a linha não recua.

Cada peça é um arquivo em `android/app/src/main/kotlin/lar/app/ui/kit/`, com o nome da tabela: `LarButton`, `LarIconButton` (o `IconButton`), `ListTab` (a escolha da lista, em pílula), `ChipButton`, `LarCard`, `ListRow`, `LarCheckbox`, `Notice`, `LarSnackbar`, `EmptyState`, `LarDialog` e `ConfirmDialog`, `LarTextField`, `BottomBar`, `PersonAvatar`, `ColorPicker`, `LarFilterChip` (filtro e escolha de papel), `Badge`, `DayTile`, `DescriptionItem`, `BrandMark` e `EntryFrame` (a moldura das telas de entrada: marca e cartão no meio). A `EntryFrame` mostra o nome da casa embaixo da marca em "quem usa" e na senha; nas outras telas, "Servidor da casa". O `LarTextField` tem ícone à esquerda, campo secreto e erro; no campo secreto, "Mostrar" / "Esconder" é opcional (a senha tem, o PIN não). As telas só passam disposição. O que apaga é `Danger`.

## Só da web (fases futuras)

Área de envio (`DropZone`), visualizador de PDF (`PdfViewer`, F1.6), atalhos de teclado e o filtro de pessoas (`PersonFilter`, F1.7). Nascem quando a fatia do módulo chegar, feitos com as mesmas peças acima.

## Busca em tudo (`CommandPalette`)

Janela modal (`<dialog>` com `showModal`), aberta com Ctrl K ou Cmd K e pelo botão "Buscar" da barra, que mostra a dica do atalho. Campo com ícone de lupa (`role="combobox"`, `aria-controls`, `aria-activedescendant`); resultados em `role="listbox"`, agrupados por módulo (`role="group"` com o nome do módulo), cada linha com ícone, título e detalhe, e 44 px de altura. A linha ativa leva o fundo `primary-container` e a barra `primary`. Setas sobem e descem, Enter abre (só na lista que já é do termo digitado), Esc fecha e o foco volta de onde veio. Um `role="status"` anuncia a contagem ou o vazio. Regras em `../modulos/busca.md`.
