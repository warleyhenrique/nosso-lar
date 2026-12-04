# 0011. Listas são para marcar; tarefas não moram em lista

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q11). Separação entre lista e tarefa, favoritos: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (C7, C8).

## Contexto

O app desenhou tarefas dentro de listas; a web, tarefas por pessoa e etiqueta. Era preciso um modelo só.

## Decisão

- Várias listas simples, cada uma com itens para marcar e desmarcar (compras, farmácia, presentes, viagem).
- Cada lista guarda seus favoritos ("sempre compramos"), que voltam à lista com um toque.
- Tarefa é outra coisa: título, responsável e prazo opcionais, etiqueta, repetição. Não mora em lista. Agrupa-se por pessoa e por etiqueta.

## Consequências

O app passa a filtrar tarefas por etiqueta, como a web. Sem subtarefas.
