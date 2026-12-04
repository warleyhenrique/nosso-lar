# 0031. Sessão da web, PIN do app e senha esquecida

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (P8, C6, C12).

## Contexto

Os quadros desenharam regras de sessão que os requisitos não tinham. Não há e-mail para recuperar senha.

## Decisão

- Web: a sessão fecha após 15 minutos parada; "lembrar por 30 dias" é opcional; a saúde pede a senha de novo.
- App: PIN ou digital para abrir o app todo. A saúde pede de novo após 15 minutos parada.
- Senha esquecida: o admin redefine a dos outros em Família. Se o admin esquecer a dele, um comando no servidor resolve.

## Consequências

Detalhes em `06-seguranca.md`.
