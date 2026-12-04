# 0004. Servidor em Node e TypeScript com Postgres

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q4).

## Contexto

O servidor precisa ser mantido por anos por uma pessoa e conversar bem com a web.

## Decisão

API em Node com TypeScript. Banco Postgres. O framework e o contrato da API estão no ADR 0025.

## Consequências

A web, também em TypeScript, compartilha os tipos gerados do contrato. O app Android não compartilha código (ADR 0016).
