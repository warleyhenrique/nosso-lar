# 0012. Conflito: a última alteração por campo vence

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q12).

## Contexto

Duas pessoas podem editar o mesmo item offline.

## Decisão

- Cada campo tem sua versão. No sync, vence a alteração com a versão mais nova daquele campo.
- Quem decide a ordem é o servidor (número do registro de mudanças), não o relógio do celular.
- Registros só de acréscimo (medições, doses, histórico de acesso) não entram nessa regra.

## Consequências

Se um muda o título e outro marca como feito, as duas mudanças ficam. Detalhes em `05-sync.md`.
