# 0038. O uso dos favoritos é contado pela casa

- **Status:** aceita
- **Data:** 05/12/2026
- **Origem:** Proposta aceita por Warley em 05/12/2026 (plano da F1.2).

## Contexto

Cada marcação de um item soma 1 no uso do favorito de mesmo texto. Com a regra geral de conflito (ADR 0012), dois celulares sem rede que somassem cada um por conta própria mandariam o mesmo número, e uma das marcações se perderia.

## Decisão

- Quem soma `use_count` é a API, ao aceitar uma mudança que leva `checked` de falso para verdadeiro.
- Nenhum cliente grava `use_count`.
- A soma entra no registro de mudanças como qualquer outra.

## Consequências

Sem rede, o número só muda depois do sync. A ordem de "Sempre compramos" pode demorar esse tempo para se ajustar.
