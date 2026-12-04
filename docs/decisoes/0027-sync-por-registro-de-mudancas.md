# 0027. Sync por registro de mudanças com cursor

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T4).

## Contexto

O app é offline primeiro e precisa trocar mudanças com o servidor de forma simples e testável.

## Decisão

- Ids gerados no celular (UUIDv7).
- O servidor numera cada mudança aceita num registro de mudanças. O celular pede "tudo depois do cursor N".
- Conflito por campo (ADR 0012), com versão dada pelo servidor.
- Registros só de acréscimo não entram na regra de conflito.
- Arquivos sincronizam à parte, sob demanda (ADR 0006).
- Sync seletivo: cada celular só recebe o que o usuário pode ver.

## Consequências

Protocolo completo e cenários de teste em `05-sync.md`.
