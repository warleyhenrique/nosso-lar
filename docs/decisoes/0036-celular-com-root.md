# 0036. Celular com root é aceito, sem detecção

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Warley em 04/12/2026 (o celular dele tem root; aceitou a recomendação).

## Contexto

Com root, um app com essa permissão lê os arquivos de outros apps e usa as chaves deles no Keystore.

## Decisão

O app não detecta nem bloqueia root. Detectar é fácil de burlar e só atrapalharia o dono do celular.

## Consequências

Num celular com root, um app que receba essa permissão alcança o token e os dados do Nosso Lar. Defesa: dar root só a apps conhecidos e desconectar o celular pela web se houver suspeita.
