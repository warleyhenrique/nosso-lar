# 0009. Repetição simples para eventos e tarefas

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q9). Repetição em tarefas: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (C8).

## Contexto

Aula semanal sem repetição viraria 52 eventos. Repetição completa (RRULE) é a parte mais difícil de acertar.

## Decisão

- Eventos e tarefas podem repetir: diária, semanal (com dias da semana), mensal (mesmo dia do mês) ou anual, a cada N, com fim opcional (data ou número de vezes).
- Uma ocorrência pode ser mudada ou cancelada só naquela data (exceção).
- Aniversários são calculados da data de nascimento, sem gravar evento.

## Consequências

- Sem RRULE completo, sem importar ou exportar iCalendar.
- Datas e fuso: `03-modelo-de-dados.md`.
