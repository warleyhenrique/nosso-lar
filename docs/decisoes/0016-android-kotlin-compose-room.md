# 0016. App Android em Kotlin, Compose e Room, Android 14 ou mais novo

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (Q16). Versão mínima: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T13).

## Contexto

O app precisa ser nativo (não PWA), com banco local, alarmes, câmera e, depois, Health Connect.

## Decisão

- Kotlin, Jetpack Compose, Room (SQLite criptografado com SQLCipher, ADR 0028).
- Versão mínima: Android 14, que já traz o Health Connect.
- O cliente da API é gerado a partir do contrato OpenAPI (ADR 0025).

## Consequências

Celular mais antigo que o Android 14 não instala. Sem iOS.
