# 0025. API Fastify, web React, contrato OpenAPI

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T10).

## Contexto

App e web precisam falar com a mesma API sem divergir.

## Decisão

- API em Node com Fastify e TypeScript.
- Web em React com TypeScript, no mesmo repositório.
- Contrato da API em OpenAPI. Os tipos da web e o cliente Kotlin do app são gerados a partir dele.

## Consequências

Mudar a API começa pelo contrato.
