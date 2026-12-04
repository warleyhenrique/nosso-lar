# 0022. Servidor dedicado com Docker Compose

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (P3). Composição: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T1).

## Contexto

Há dois mini PCs Beelink T4 Pro em casa. Um roda o Home Assistant; o outro está livre.

## Decisão

- O sistema roda no segundo Beelink T4 Pro, dedicado a ele. O Home Assistant continua no outro.
- Tudo sobe com Docker Compose: proxy HTTPS, API, web, Postgres, ntfy, WireGuard e o job de backup.
- Arquivos num volume próprio. Aviso no Hoje do admin com o disco em 80%.

## Consequências

- Conferir memória e disco do mini PC na F0, antes de fechar os limites.
- Detalhes em `04-arquitetura.md` e `08-operacao.md`.
