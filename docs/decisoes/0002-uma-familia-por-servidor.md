# 0002. Uma família por servidor

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q2).

## Contexto

Suportar várias famílias exigiria um identificador de família em toda tabela e isolamento na API.

## Decisão

O servidor atende uma família só. Não existe entidade nem coluna de família.

## Consequências

Se um dia outra família quiser usar, ela instala o próprio servidor, ou faz-se uma migração.
