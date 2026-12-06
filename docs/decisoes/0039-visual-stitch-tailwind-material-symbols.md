# 0039. Visual do Google Stitch, com Tailwind e Material Symbols dentro de casa

- **Status:** aceita
- **Data:** 06/12/2026
- **Origem:** Warley. Ele recusou o visual feito a partir dos quadros ("muita coisa quebrada, sem padrão") e mandou seguir o pacote gerado no Google Stitch (`design/stitch/`).

## Contexto

As telas da F1.2c foram feitas a partir de dois quadros e de documentos de tokens. O resultado ficou irregular: botões, campos e linhas variavam de tela para tela. O Warley gerou no Stitch um sistema visual novo (cores pastel, Nunito, Figtree, Source Code Pro, cantos macios) e nove telas de referência, e pediu que a parte visual toda seja refeita a partir dele.

O Stitch entrega HTML com o Tailwind pelo CDN, fontes do Google Fonts e ícones Material Symbols também do Google. Isso bate com duas regras do projeto: "nada sai de casa" (`CLAUDE.md`) e a CSP do servidor (`style-src 'self'`, `font-src 'self'`).

## Decisão

- **O Stitch é a referência visual.** Cores, letras, cantos, espaços, movimento e tom de voz vêm de `design/stitch/design-system.md`. As telas HTML são a referência de disposição. Os quadros antigos e os valores antigos de `design/` deixam de valer.
- **O que não vem do Stitch:** papéis de acesso (ARIA), nomes de campos, textos que o glossário fixa e o comportamento das specs. Onde o texto do Stitch bate com o glossário, vale o glossário (ex.: "Celular pareado", não "Aparelho"; "Adicionar", não "Incluir"; "Apagar", não "Remover").
- **Tailwind v4, compilado no build.** Nunca pelo CDN. O tema (`@theme`) lista só as cores, fontes, tamanhos de letra, cantos e espaços do sistema, e apaga a paleta padrão do Tailwind: uma cor fora do sistema nem compila.
- **Fontes e ícones dentro de casa.** Nunito, Figtree, Source Code Pro e Material Symbols Outlined vêm de pacotes `@fontsource` empacotados no build e servidos pela própria API. Nada é pedido ao Google, em nenhum momento.
- **Componentes React da base** (botão, campo, cartão, tabela, etiquetas, avatar, item de lista, diálogo) em `web/src/ui/`. As telas só passam classes de disposição (grade, margem). Cor, canto, altura e letra saem das variantes do componente.
- **Nomes das classes.** `light-X` do Stitch vira `X` (`bg-light-surface` → `bg-surface`). As variáveis de CSS trocam no modo escuro; as telas nunca usam `dark:` nem `light-`.
- **Escolha única onde o Stitch varia.** Botão de 44 px (36 px só em linha de lista ou tabela), texto de botão `label-lg`, foco `ring-2 ring-primary ring-offset-2`, borda de campo em `outline` (3:1), cartão com `p-5` (compacto) ou `p-6`.
- **Cores das pessoas.** Continuam cinco (`person.1` a `person.5`, contrato inalterado), agora em pastel com a inicial escura: `person.1` manteiga/ocre, `person.2` céu/rio, `person.3` sálvia/pinheiro, `person.4` lavanda/ameixa, `person.5` pêssego/damasco. O "Cinza" vira "Pêssego".
- **Telas de fases futuras** (Hoje, Agenda, Tarefas, Ajustes, Documentos, Saúde) ficam guardadas como referência e aparecem na navegação como "em breve", sem link e sem foco. Nada de fase futura é construído antes da sua fatia.
- **Modo escuro:** os tokens escuros ficam definidos, mas a interface só liga o escuro na F1.8.
- **Marca e nomes técnicos (atualiza o ADR 0032).** O nome "Nosso Lar" e o prefixo `Lar` nos componentes (`LarButton`...) continuam. Mudam: as variáveis `--lar-*` da web saem e entram as do Tailwind (`--color-<papel>`); a marca passa a ser o símbolo `cottage` em branco sobre `primary-container` (favicon, `BrandMark` e ícone do app), no lugar da casa com a luz âmbar. `LarTheme` fica como nome do tema do Compose.
- **Android:** o app adota os mesmos tokens (papéis do Material 3 com os mesmos valores) nas fatias A1 a A5.

## Consequências

- Substitui as partes de `docs/design/` baseadas nos quadros e o que a F1.2c dizia sobre ícones SVG próprios e CSS escrito à mão. A F1.2c fecha como substituída na web e é trocada pela F1.2d (`roadmap.md`).
- Entram dependências novas (Tailwind e fontes), com versão exata e conferência de origem antes de instalar.
- A fonte de ícones é grande (alguns MB): aceitável na rede de casa, e medida na F1.2d.
- O app Android fica visualmente atrás da web até o A5.
- Os testes não podem depender de classe CSS: usam papéis e rótulos.
