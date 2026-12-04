# 0007. O que a criança vê e faz

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q7). Pedidos de compra: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (P9).

## Contexto

Uma criança com login não deve ver documentos. Visibilidade item a item foi recusada por ser complexa.

## Decisão

- Regras fixas por papel, sem visibilidade por item.
- A criança vê a agenda da família, a lista de compras e as próprias tarefas. Não vê documentos, outras listas nem a saúde (exceto os próprios lembretes de remédio).
- A criança pode marcar as próprias tarefas como feitas.
- A criança pode pôr item na lista de compras, que aparece como "pedido por [nome]". Não edita nem apaga item de outros.
- A criança só entra pelo app (ADR 0017).

## Consequências

- Os documentos de uma pessoa criança continuam existindo, visíveis só para adultos.
- Evento de saúde de adulto aparece para a criança como os outros adultos o veem (ADR 0019).
