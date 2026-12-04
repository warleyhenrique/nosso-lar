# Design

A identidade visual do app e da web, escrita para virar código: o tema do Compose no Android e as variáveis CSS na web.

Nome: **Nosso Lar** (ADR 0032). Os quadros ainda mostram o nome provisório "Lar": ao implementar, a assinatura e os textos usam "Nosso Lar". Cores, letras e componentes ficam como estão.

## Onde está cada coisa

| Arquivo | O que tem |
|---|---|
| `tokens.md` | Cores, letras, espaços, cantos, sombras, movimento, acessibilidade, grade da web |
| `componentes.md` | Botões, campos, chips, avatares, itens de lista, avisos, navegação e os componentes só da web |
| `telas.md` | Lista das telas desenhadas, com link para cada uma, a fase e o módulo, e o tom de voz |

## Fontes

Os quadros desenhados são a referência visual. Estes arquivos tiram deles os números e as regras.

- Quadro do app Android: <https://claude.ai/artifact/6DsvoBdmTtsfsshqZNxSci>
- Quadro da web: <https://claude.ai/artifact/61jeyiYNaCoVoHBwz4XpYq>

Cada tela tem link direto em `telas.md`, no formato `<quadro>#artboard-<Nome>`.

## A ideia, em quatro linhas

1. **Madeira e luz quente.** Nogueira, linho e um ponto de luz âmbar. Casa à noite com a luz acesa, não sistema de empresa.
2. **Calma, uma coisa por vez.** Fundo claro e quente, sem sombras pesadas, sem cor sobrando. A cor só diz de quem é ou de que módulo é.
3. **Para a família toda.** Letra redonda e grande, alvos de 48 px. A criança entende o próprio Hoje e a avó lê sem óculos.
4. **A mesma casa, com mais mesa.** A web usa as mesmas cores, letras, ícones e tom. Muda o espaço: barra lateral, duas colunas, tabelas, atalhos.

## Como usar ao implementar

- **Os números deste diretório mandam.** Se um quadro e um arquivo daqui discordarem, vale o arquivo, e o quadro é corrigido depois.
- **As telas são referência, não pixel a pixel.** Os textos com colchetes (`[Filho 1]`, `[Cônjuge]`) são lugares para nomes. Nos testes e no seed, use a família de exemplo (`../familia-de-exemplo.md`).
- **Ícones:** os do quadro são de referência. No Android, Material Symbols Rounded, peso 400, preenchimento 0. Na web, a mesma família como fonte variável.
- **Fontes:** Nunito e Figtree, do Google Fonts, empacotadas no app e servidas pela própria API na web (nada carregado de fora, por causa da CSP de `../06-seguranca.md`).
- **Modo escuro** desde a F1, seguindo o sistema, com opção em Ajustes (Claro, Escuro, Seguir o celular).
- **Textos da interface em pt-BR**, no tom de `telas.md`. Código em inglês (`../../CLAUDE.md`).
