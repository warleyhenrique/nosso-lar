---
name: "Nosso Lar — Warm Chestnut & Soft Pastel"
description: "A calm, warm, domestic design system for a private Brazilian household manager."
---

## Overview

Nosso Lar is a private home-server family manager built for everyday life in a single Brazilian household. The visual language blends warm domestic minimalism with soft pastel accents: warm linen and ivory surfaces (`#FBF8F3` / `#FFFDF9`), roasted chestnut for primary actions (`#6B4226`), warm amber highlights (`#E9A23B`), and friendly rounded **Nunito** headings paired with crisp **Figtree** body copy. Every surface feels calm, tactile, and welcoming—never corporate or clinical—with generous breathing room, plush rounded corners, and clear visual hierarchy.

## Colors

The palette pairs a warm linen ground (`#FBF8F3`) and ivory cards (`#FFFDF9`) with a roasted chestnut primary (`#6B4226`), warm amber accent (`#E9A23B`), and sand borders (`#E2D8C8`). Soft pastel container tokens (`pastel-butter`, `pastel-sky`, `pastel-sage`, `pastel-peach`, `pastel-lavender`) distinguish family members, tags, and shopping chips while maintaining accessible dark-ink contrast. Semantic status tokens (`success`, `warning`, `error`) are reserved for system states such as active devices, expiring documents, and validation errors.

```yaml
colors:
  accent: "#E9A23B"
  success: "#2E6F4E"
  on-success: "#FFFDF9"
  success-container: "#E2EDD6"
  on-success-container: "#22381C"
  warning: "#8A5410"
  on-warning: "#FFFDF9"
  warning-container: "#FBEBCB"
  on-warning-container: "#5E3706"
  member-pine: "#6B4226"
  member-apricot: "#D98A4E"
  member-sage: "#4B6D43"
  member-plum: "#9B5B72"
  member-ochre: "#B38036"
  member-river: "#4E7491"
  pastel-sage: "#E2EDD6"
  on-pastel-sage: "#22381C"
  pastel-peach: "#F6DFD6"
  on-pastel-peach: "#5C2212"
  pastel-sky: "#DCE8F2"
  on-pastel-sky: "#183B56"
  pastel-lavender: "#F6DDE6"
  on-pastel-lavender: "#5A2036"
  pastel-butter: "#FBEBCB"
  on-pastel-butter: "#5E3706"
  light:
    primary: "#6B4226"
    on-primary: "#FFFDF9"
    primary-container: "#845433"
    on-primary-container: "#FFFDF9"
    secondary: "#8A5410"
    on-secondary: "#FFFDF9"
    secondary-container: "#FBEBCB"
    on-secondary-container: "#5E3706"
    tertiary: "#4E6A45"
    on-tertiary: "#FFFDF9"
    tertiary-container: "#E2EDD6"
    on-tertiary-container: "#22381C"
    error: "#B42318"
    on-error: "#FFFDF9"
    error-container: "#FDE8E6"
    on-error-container: "#7A160E"
    background: "#FBF8F3"
    on-background: "#2A241D"
    surface: "#FBF8F3"
    surface-dim: "#EDE5D8"
    surface-bright: "#FFFDF9"
    surface-container-lowest: "#FFFDF9"
    surface-container-low: "#F5F0E6"
    surface-container: "#EFE8DC"
    surface-container-high: "#E8DFD1"
    surface-container-highest: "#E2D8C8"
    on-surface: "#2A241D"
    surface-variant: "#EFE8DC"
    on-surface-variant: "#6A5F52"
    outline: "#8C7F70"
    outline-variant: "#E2D8C8"
    inverse-surface: "#2A241D"
    inverse-on-surface: "#FBF8F3"
    inverse-primary: "#E6B89C"
    shadow: "#2A241D"
    scrim: "#000000"
  dark:
    primary: "#E6B89C"
    on-primary: "#3D210E"
    primary-container: "#54331C"
    on-primary-container: "#FBE8DA"
    secondary: "#F2C57C"
    on-secondary: "#422700"
    secondary-container: "#5E3905"
    on-secondary-container: "#FBEBCB"
    tertiary: "#B4CFA9"
    on-tertiary: "#1E3317"
    tertiary-container: "#324B29"
    on-tertiary-container: "#E2EDD6"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#181411"
    on-background: "#EFE8DC"
    surface: "#181411"
    surface-dim: "#14100E"
    surface-bright: "#38302A"
    surface-container-lowest: "#120F0C"
    surface-container-low: "#1F1A16"
    surface-container: "#26201B"
    surface-container-high: "#302923"
    surface-container-highest: "#3B332C"
    on-surface: "#EFE8DC"
    surface-variant: "#473D35"
    on-surface-variant: "#C9BEB0"
    outline: "#968A7C"
    outline-variant: "#473D35"
    inverse-surface: "#EFE8DC"
    inverse-on-surface: "#2A241D"
    inverse-primary: "#6B4226"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

**Nunito** brings a warm, friendly, domestic character to greetings, section titles, and key numbers. **Figtree** handles all interface copy, navigation, tables, and form controls with high legibility. **Source Code Pro** is used for technical identifiers such as device tokens or server addresses.

```yaml
typography:
  display-lg:
    fontFamily: "Nunito"
    fontSize: 40px
    fontWeight: 800
    lineHeight: 48px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Nunito"
    fontSize: 32px
    fontWeight: 800
    lineHeight: 38px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Nunito"
    fontSize: 30px
    fontWeight: 800
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Nunito"
    fontSize: 26px
    fontWeight: 800
    lineHeight: 32px
    letterSpacing: 0px
  headline-md:
    fontFamily: "Nunito"
    fontSize: 22px
    fontWeight: 800
    lineHeight: 28px
    letterSpacing: -0.2px
  headline-sm:
    fontFamily: "Nunito"
    fontSize: 18px
    fontWeight: 800
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Nunito"
    fontSize: 16px
    fontWeight: 700
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Figtree"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Figtree"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Figtree"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Figtree"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Figtree"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Figtree"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The desktop web app uses a persistent 256px left navigation sidebar (`surface-container-low`) paired with a spacious fluid main workspace (`surface`, max content width 1180px) and comfortable 32px page padding. On narrower viewports, multi-column grids collapse to a single column and the sidebar collapses into a toggleable drawer. Every spacing value follows a strict 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 32px
```

## Elevation & Depth

Surfaces layer gently from the pale birch canvas (`surface`) up to elevated white cards (`surface-container-lowest`) with soft, warm-tinted ambient shadows (`0 2px 12px rgba(16, 70, 67, 0.04)`) and subtle 1px hairline borders (`outline-variant` at low opacity). Never use heavy drop shadows, neon glows, or harsh dark borders.

## Shapes

The Cozy Cushion shape language uses plush, welcoming corners: 20px (`xl`) on primary cards and panels, 16px (`lg`) on secondary containers and inputs, 12px (`md`) on list rows and table cells, and full pills (`9999px`) on primary action buttons and status badges.

```yaml
rounded:
  sm: 8px
  DEFAULT: 12px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Motion is gentle, responsive, and never decorative. Interactive controls respond in 120ms, while detail panels and toast messages ease in over 220ms. Respect `prefers-reduced-motion` and animate only `transform`, `opacity`, and color properties.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

All interface text is written in warm, natural **Brazilian Portuguese (pt-BR)** suited to a family home—never corporate, robotic, or overly formal.

- **Tone of voice:** Warm, clear, and neighborly. Examples: `"Tudo certo por aqui"`, `"Adicionar à lista"`, `"Conectar aparelho"`. Avoid corporate jargon like `"Autenticar usuário"` or `"Submeter formulário"`.
- **Capitalisation:** Sentence case across all headings, buttons, navigation items, table headers, and badges (e.g., `"Nova pessoa"`, `"Limpar pegos"`, `"Em breve"`).
- **Button and action labels:** Use concise verb phrases in Portuguese naming the outcome (`"Entrar"`, `"Salvar pessoa"`, `"Limpar pegos"`, `"Desconectar"`, `"Desfazer"`).
- **Empty, loading, and error states:** State what happened plainly and offer a helpful next step (e.g., `"Usuário ou senha incorretos. Confira os dados e tente novamente."`).
- **No emoji:** Never use emoji anywhere in the UI; use Material Symbols Outlined icons uniformly.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
