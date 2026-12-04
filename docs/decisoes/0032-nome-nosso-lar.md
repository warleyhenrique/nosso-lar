# 0032. Nome do app: Nosso Lar

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (P7).

## Contexto

Os quadros de design usavam "Lar" como nome provisório. O nome precisava estar decidido antes de criar o projeto Android, porque o identificador do pacote é difícil de trocar depois.

## Decisão

- O app e a web se chamam **Nosso Lar**.
- O repositório se chama `nosso-lar`.
- A assinatura da marca é o símbolo da casa com o nome "Nosso Lar" em Nunito 800. Abaixo de 24 px, só o ícone do app.
- Identificadores técnicos usam o prefixo curto `lar` (usuário do servidor, pastas, variáveis `LAR_*`, `LarTheme`, `--lar-*`), para não mudar a cada ajuste de marca.
- O identificador do pacote Android é definido na F0.4, a partir do domínio próprio, no formato `<dominio invertido>.nossolar` (por exemplo, `br.com.<dominio>.nossolar`).

## Consequências

- Os quadros de design continuam mostrando "Lar". Telas novas e o símbolo final (F0) usam "Nosso Lar".
- Textos da interface que citam o app usam "Nosso Lar" ("As notificações do Nosso Lar estão desligadas").
