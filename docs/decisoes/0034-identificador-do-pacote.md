# 0034. Identificador do pacote Android

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley. Completa a 0032, que deixou o valor para a F0.4.

## Contexto

O Android reconhece o app pelo identificador do pacote. Trocar depois obriga a desinstalar e parear de novo.

## Decisão

- Identificador do pacote (`applicationId`): `br.app.quintaldigital.nossolar`, o domínio `quintaldigital.app.br` invertido.
- Os pacotes do código Kotlin usam o prefixo curto `lar` (`lar.app`, `lar.api`), como manda a 0032.

## Consequências

O identificador não muda, mesmo que o domínio mude.
