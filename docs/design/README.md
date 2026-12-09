# Design

A identidade visual do app e da web, escrita para virar código: o tema do Compose no Android e as variáveis do Tailwind na web.

Nome: **Nosso Lar** (ADR 0032). A referência visual é o pacote do Google Stitch (ADR 0039), guardado em `stitch/`.

## Onde está cada coisa

| Arquivo | O que tem |
|---|---|
| `tokens.md` | Cores, pessoas, letras, espaços, cantos, sombras, movimento, acessibilidade, ícones, grade da web |
| `componentes.md` | As peças que se repetem (botão, campo, cartão, tabela, etiquetas, avatar, linhas, avisos, navegação) e as escolhas únicas |
| `telas.md` | As telas do Stitch, com fase e módulo, o que não passa da spec e o tom de voz |
| `stitch/` | O pacote original: `design-system.md` e uma tela em HTML por arquivo. Referência de disposição, **não código para copiar** |
| `prompt-stitch.md` | O prompt que gerou o pacote. Histórico |

## Ordem de prioridade

1. Os ADRs e o glossário (nomes, termos, regras de acesso).
2. `tokens.md` e `componentes.md`, que mandam sobre o pacote.
3. As telas de `stitch/`, para disposição e hierarquia.

Se o pacote do Stitch e `tokens.md` discordarem, vale `tokens.md`.

## A ideia, em quatro linhas

1. **Quente e calma.** Linho, castanha e pastéis suaves. Casa com a luz acesa, não sistema de empresa.
2. **Um jeito só.** Todo botão, campo, cartão e linha segue o mesmo sistema. Duas peças que fazem o mesmo trabalho têm a mesma cara.
3. **Para a família toda.** Letra redonda, alvos de 44 px, nada que dependa só de cor.
4. **A mesma casa, com mais mesa.** A web usa as mesmas cores, letras, ícones e tom do app. Muda o espaço: barra lateral, duas colunas, tabelas.

## Como usar ao implementar

- **Web:** Tailwind v4 compilado no build, com o tema em `web/src/styles/theme.css` (só as cores, letras, cantos e espaços de `tokens.md`). Ao converter uma tela do `stitch/`, `light-X` vira `X`, sem `dark:`, sem `style=`, sem cor ou valor fora do tema, e os ícones são Material Symbols Outlined. A regra completa está no `CLAUDE.md`.
- **App:** tema do Compose em `android/app/src/main/kotlin/lar/app/ui/theme/`, com testes JVM que leem as tabelas de `tokens.md` (seção "No app"). Fontes `.ttf` em `res/font`, ícones como vetores `ms_*.xml`, licenças em `android/app/assets/licenses/`.
- **App:** `MaterialTheme` com os papéis de `tokens.md` e as mesmas fontes e ícones, empacotados.
- **Nada carregado de fora.** Tailwind, fontes e ícones entram no build e são servidos pela própria API (CSP de `../06-seguranca.md`).
- **As telas são referência, não pixel a pixel.** Os textos seguem o glossário e `telas.md`, e os nomes dos testes e do seed vêm da família de exemplo (`../familia-de-exemplo.md`).
- **Modo escuro:** ligado pela Aparência de Ajustes (`../modulos/ajustes.md`); os valores estão em `tokens.md`.
- **Textos da interface em pt-BR**, no tom de `telas.md`. Código em inglês (`../../CLAUDE.md`).
