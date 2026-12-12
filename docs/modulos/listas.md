# Listas

- **Fase:** F1
- **Decisões:** ADR 0007, 0011, 0038, 0045
- **Modelo:** `list`, `list_item`, `list_favorite` (`../03-modelo-de-dados.md`)
- **Permissões:** linhas "Listas de compras", "Outras listas" e "Favoritos" de `../02-permissoes.md`
- **Telas:** web [Listas](../design/stitch/listas.html); app [Listas](../design/stitch/listas_app.html), com os mesmos tokens (A2)

## Objetivo

Listas simples para marcar, compartilhadas pela casa: mercado, farmácia, presentes, viagem. Rápidas de usar no corredor do mercado, mesmo sem sinal.

Lista não é tarefa (ADR 0011): o que tem responsável e prazo é tarefa (`tarefas.md`).

## Histórias

1. Como adulto, quero pôr itens na lista do mercado em segundos.
2. Como adulto no mercado, quero marcar o que peguei e ver o que falta, mesmo sem sinal.
3. Como adulto, quero que o que a casa sempre compra volte à lista com um toque.
4. Como adulto, quero ter outras listas (presentes, viagem) separadas da de compras.
5. Como criança (F4), quero pedir um iogurte na lista de compras.
6. Como adulto, quero imprimir a lista para quem vai ao mercado sem o app.

## Regras

### Listas

- Tipo: **compras** (`shopping`) ou **outra** (`other`). O tipo decide o que a criança vê (só compras) e se a lista tem favoritos.
- Carga inicial: uma lista "Mercado" do tipo compras.
- Nome (até 60 caracteres), ícone e ordem manual. Ícones: `cart` (compras), `pill` (farmácia), `gift` (presentes), `suitcase` (viagem), `home` (casa) e `list` (o padrão).
- O tipo é escolhido ao criar e não muda depois.
- Arquivar tira da tela sem apagar (as arquivadas ficam na seção "Arquivadas"); apagar pede confirmação e apaga os itens e os favoritos.

### Itens

- Só texto (até 120 caracteres). Não há campo de quantidade (ADR 0045): quem quiser escreve no texto ("Leite 2", "Arroz 5 kg"). Item novo entra no fim dos abertos. Um item não muda de lista.
- Adicionar: campo único preso embaixo da tela, Enter adiciona e mantém o campo aberto para o próximo.
- Item igual a um que já está aberto na lista (mesmo texto, sem diferenciar maiúsculas e acentos): o app avisa "Leite já está na lista" e não cria outro. Espaços nas pontas ou repetidos também não diferenciam.
- Marcar: o item vai para "Pegos", riscado, com quem marcou. Desmarcar volta. Quem marcou e quando são gravados pela casa, na hora em que a mudança chega a ela.
- "Limpar pegos" apaga os itens marcados (com "Desfazer" por 4 s). O app e a web só apagam depois dos 4 s; se forem fechados antes, os itens continuam em "Pegos".
- Ordem: os abertos por ordem manual (arrastar), os pegos por hora de marcação.
- Conflito: marcar é um campo comum, última mudança vence (`../05-sync.md`).

### Favoritos ("sempre compramos")

- Só em listas de compras. Cada lista tem os seus.
- Um item vira favorito pela estrela (na web) ou pelo toque longo (no app), e o mesmo gesto tira.
- Depois de marcado 3 vezes num celular, o app sugere: "Leite já foi 3 vezes. Pôr em sempre compramos?". Só vira com o sim. A pergunta é feita só na terceira marcação: com "Agora não", não volta. Cada celular conta as próprias marcações, sem sincronizar; a web não sugere.
- Ao marcar um item, soma 1 no uso do favorito de mesmo texto (quem soma é a casa, ADR 0038). Marcar o que já estava marcado não soma; desmarcar não diminui; um item que já chega marcado à casa conta como uma marcação.
- A seção "Sempre compramos" mostra os favoritos sem item aberto de mesmo texto (o que já foi pego volta a aparecer), por uso. Um toque põe na lista. Na web, cada um também pode ser removido ali.

### Pedido de criança (F4, regra pronta desde a F1)

- A criança adiciona item em lista de compras; ele aparece com "pedido por Clara" e o avatar dela.
- Ela edita (só o texto) e apaga só os próprios pedidos, mesmo os já pegos; não marca nem mexe nos itens dos outros (ADR 0007, P9). O pedido entra no fim da lista.
- Ela pode tocar num favorito, e isso vira um pedido; não cria nem tira favorito.
- Adultos tratam o pedido como item comum.
- Se a pessoa que pediu for apagada, o item fica, sem o "pedido por".

### Imprimir (F1, web)

- Na web, "Imprimir" na lista abre uma versão em preto e branco, em uma coluna, com caixas para marcar, só os itens abertos, agrupados na ordem da lista. Usa a impressão do navegador. A página é `/listas/<id>/imprimir`: abre numa aba nova, já com a caixa de impressão, e tem os botões "Imprimir" e "Voltar", que não saem no papel. O "pedido por" não vai para o papel.

## Telas

### App — Lista de compras

- No alto, o ícone da lista no quadrado `pastel-butter`, o nome da lista aberta e, embaixo, a contagem "4 para pegar, 2 pegos." (só quando há itens), seguida de uma barra de progresso fina em `accent` com a parte já pega (ADR 0045). A barra é decorativa: a contagem diz o mesmo em texto. Os adultos têm os botões "Nova lista" e "Editar lista"; a criança não.
- Abas em pílula com o ícone de cada lista, sem emoji; "Arquivadas" é a última. A aba Listas da navegação abre na última usada.
- "Adicionar à lista" preso embaixo, logo acima da barra de navegação (e do teclado, quando aberto), com o botão redondo "Adicionar"; Enter também adiciona.
- Itens abertos num cartão: caixa de marcar, nome, uma linha com quem marcou e "pedido por" (com o avatar, no pedido de criança), a estrela cheia no favorito e a alça de arrastar. A estrela só mostra; não se toca.
- "Sempre compramos" (chips com +), depois "Pegos · N", recolhido, com "Limpar pegos" ao lado para os adultos.
- Toque longo no item: editar, favoritar, apagar.
- Fechar a janela do item ou da lista com mudança pergunta antes (`../design/componentes.md`, "Descartar mudanças").
- Embaixo, a barra com Hoje, Agenda, Listas, Tarefas e Mais; Hoje, Agenda e Tarefas aparecem "em breve".

### Web — Listas

- Listas à esquerda, com "Sempre compramos" logo abaixo delas; à direita, os itens da selecionada (como no Stitch). Em janela estreita tudo empilha, as listas primeiro.
- No alto da lista aberta, quantos itens faltam pegar e quantos já foram pegos.
- No alto da lista, o ícone de imprimir (com a dica "Imprimir") e o menu "Mais opções" (editar, subir, descer, arquivar, apagar).
- Cada item mostra a estrela (favorito) sempre; editar e apagar aparecem com o mouse ou o foco. Depois da estrela, um aviso de 4 s com "Desfazer". Tirar só apaga o favorito quando o aviso fecha, para o "Desfazer" manter o uso contado. Apagar um item ("×") também: ele some na hora, o aviso oferece "Desfazer" e só depois dos 4 s é apagado; fechar a tela antes mantém o item. Cada lista mostra o ícone de linha dela, sem emoji.
- Se todos os favoritos já estão na lista, a seção diz "Tudo o que vocês sempre compram já está na lista."
- Teclado: Enter adiciona, setas navegam, espaço marca.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Lista vazia | "Lista vazia. O que está faltando em casa?" + campo de adicionar |
| Tudo pego | "Pegou tudo." + "Limpar pegos" |
| Sem favoritos | Seção não aparece |
| Sem conexão | Faixa neutra "Sem conexão com a casa. 2 mudanças esperando a VPN."; tudo funciona |
| Item vazio | Enter sem texto não faz nada |

## Critérios de aceite

1. **Dado** Bruno sem sinal no mercado, **quando** marca leite e pão, **então** os itens vão para "Pegos" na hora e, quando a VPN volta, aparecem marcados no celular da Ana.
2. **Dado** "leite" aberto na lista Mercado, **quando** Ana adiciona "Leite", **então** o app avisa que já está e não cria outro item.
3. **Dado** os favoritos de Mercado (leite, pão, ovos, café) e leite e pão já na lista, **quando** Ana abre a lista, **então** "Sempre compramos" mostra ovos e café.
4. **Dado** Ana marca e Bruno desmarca o mesmo item offline, **quando** os dois sincronizam, **então** os dois celulares mostram o estado de quem chegou por último ao servidor.
5. **Dado** um usuário `child` (teste), **quando** pede as listas, **então** recebe só Mercado e Farmácia; ao adicionar "iogurte", o item tem `requested_by_person_id` da Clara; ao tentar marcar "leite", a API recusa.
6. **Dado** a lista Mercado, **quando** Ana usa "Imprimir" na web, **então** a página de impressão mostra só os itens abertos, com caixas.
7. **Dado** 3 itens pegos, **quando** Bruno toca "Limpar pegos" e depois "Desfazer", **então** os itens voltam.

## Fora desta fase

- Preço, total, mercado ou corredor por item.
- Lista ligada a receita ou a refeição (talvez na F3).
- Baixar a lista como planilha.
- Login de criança em si (F4); a regra do pedido já fica pronta e testada.
