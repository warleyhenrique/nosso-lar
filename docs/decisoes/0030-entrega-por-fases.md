# 0030. Entrega por fases e tela Hoje por cartões

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (revisão de 04/12, C11, P5, P11).

## Contexto

Sete módulos, saúde e alimentação em duas bases de código: o risco real é não terminar.

## Decisão

- F0 esqueleto, F1 organização da casa, F2 saúde, F3 medições e alimentação, F4 acesso das crianças.
- A F4 pode vir antes da F3 se a filha precisar.
- A tela Hoje é feita de cartões por módulo; cada cartão só aparece quando seu módulo existe.
- Specs de saúde (fases 2 e 3) e do Health Connect só são escritas quando a fase anterior estiver em uso.
- Pets ficam fora; cuidar do pet é tarefa comum.

## Consequências

Funções extras vistas nas telas da web entram no roadmap com fase (C10).
