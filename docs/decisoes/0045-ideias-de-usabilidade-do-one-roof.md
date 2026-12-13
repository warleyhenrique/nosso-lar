# 0045. Ideias de usabilidade do One Roof, no visual do Nosso Lar

- **Status:** aceita
- **Data:** 12/12/2026
- **Origem:** Warley, 12/12/2026. Ele achou o One Roof (outro app de organização da família) mais fácil e mais bonito de usar, pediu uma comparação e mockups de três telas (Hoje, Listas e Novo evento) e ajustou os mockups: módulos em grade abaixo da lista do dia e listas sem quantidade.

## Contexto

O visual do Nosso Lar vem do Stitch (ADR 0039) e continua: paleta, fontes, ícones, barra de baixo, cantos e acessibilidade de `../design/tokens.md`. O One Roof resolve melhor algumas coisas de uso: frase curta dizendo como as coisas estão, criar em folha que sobe, botão principal grande no fim, cor fixa por módulo e listas mais rápidas no corredor do mercado.

Não se copia nada do One Roof: nem nome, nem marca, nem ícones, nem arte. Entram só os padrões de uso. Também não entram o assistente, o clima, o mapa e o que depende de serviço de fora (CLAUDE.md, "Nada sai de casa").

## Decisão

1. **Frase de situação.** O título de uma tela vem com uma frase curta embaixo que conta como as coisas estão: "4 coisas pra hoje." no Hoje, "4 para pegar, 1 pego." nas Listas.
2. **Botão principal no fim.** Em formulário e folha do app, o botão principal ("Salvar") fica embaixo, na largura toda, em `primary`.
3. **Criar em folha.** No app, Novo evento abre numa folha que sobe sobre a tela, com o título em destaque no alto, chips de etiqueta, dia todo, data e hora, repetição e "Avisar antes" em linhas com ícone num cartão ("Quando"), os avatares para tocar ("Quem") e "Local e notas (opcional)" numa linha só. Nova tarefa e Novo lembrete seguem o mesmo desenho quando forem refeitos.
4. **Cor por módulo.** Cada módulo tem a sua cor pastel fixa, a de `../design/tokens.md` (Compras `butter`, Agenda `sky`, Tarefas `sage`, Documentos `peach`, Saúde e Lembretes `lavender`), usada no quadradinho do ícone do módulo em todo lugar.
5. **Hoje.** Embaixo da saudação, a frase com quantas coisas há para hoje. O próximo item que ainda vai acontecer hoje aparece em destaque, num cartão "A seguir" na cor do módulo. Depois dos cartões, uma grade "Módulos" com Saúde, Documentos, Lembretes, Família, Busca e Ajustes, cada um com uma contagem curta. Agenda, Listas e Tarefas não entram, porque já estão na barra de baixo.
6. **Listas.** Barra de progresso fina embaixo da contagem; campo de adicionar preso embaixo, logo acima da barra de baixo (e do teclado); "Pegos · 1" recolhido com "Limpar pegos" ao lado.
7. **Listas sem quantidade (confirmar na revisão).** O item tem só o texto. Sai o campo "Qtd." e a linha de quantidade; quem quiser escreve no próprio texto ("Leite 2"). O favorito também perde a quantidade. Isso muda a regra de `../modulos/listas.md` e o que `../design/telas.md` recusava do Stitch ("Campo único"). Para não sumir nada do que já foi salvo, a mudança no banco junta a quantidade guardada ao fim do texto ("Leite" e "2" viram "Leite 2") e só depois deixa de usar a coluna `quantity`.

## Fora desta decisão

Ficam para depois, sem decisão: o perfil da pessoa com "complete os dados" (tipo sanguíneo e alergias são saúde, ADR 0019), os avisos rápidos para a família ("Tô indo", "Vou me atrasar") e o modo painel num tablet da casa.

## Consequências

- Mudam `../modulos/hoje.md`, `../modulos/listas.md`, `../modulos/agenda.md`, `../design/telas.md`, `../design/componentes.md`, `../02-permissoes.md` e `../03-modelo-de-dados.md`.
- Nada muda na paleta, nas fontes, nos ícones nem na barra de baixo (ADR 0039).
- O código entra numa fatia própria, que o Warley põe no roadmap. A parte das listas mexe no banco (juntar a quantidade ao texto) e é feita por migração que não apaga dado. Com o sim do Warley em 13/12/2026, dois favoritos que ficariam com o mesmo texto ("Leite" com "2" e "Leite 2") viram um só, com o uso somado; o de antes fica no backup da migração, e o script de volta separa os dois de novo.
- Os mockups estão no canvas "Nosso Lar: mockups com ideias do One Roof", no claude.ai.
- Não substitui nenhum ADR.
