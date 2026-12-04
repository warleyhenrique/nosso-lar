# 0001. Usuários e papéis

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q1). Fase do login de criança: 04/12/2026.

## Contexto

A família quer que adultos e crianças usem o sistema, mas uma criança não pode ver documentos nem a saúde dos outros.

## Decisão

- Adultos e crianças podem ter login. Cada usuário tem um papel fixo: `admin`, `member` ou `child`.
- Pessoa e usuário são coisas diferentes: toda pessoa pode existir sem login.
- Pode haver mais de um admin.
- O login de criança só é construído na fase 4 (ADR 0030). Até lá, filhos são pessoas sem login. A filha tem 4 anos em 12/2026.

## Consequências

- O modelo de dados já nasce com o papel `child`, para a fase 4 não exigir migração de permissões.
- As regras de cada papel ficam em `02-permissoes.md`, com um teste por linha.
