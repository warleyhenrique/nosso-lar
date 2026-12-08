# 0006. Documentos offline: dados sempre, arquivo sob demanda

- **Status:** substituída por 0040
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q6).

## Contexto

Baixar todos os arquivos encheria o celular; não baixar nenhum deixa o RG inacessível num balcão sem sinal.

## Decisão

- Os dados dos documentos (tipo, número, validade) estão sempre no celular.
- O arquivo é baixado quando aberto, ou fica baixado se marcado "manter offline".
- Há um limite de espaço para arquivos mantidos offline por celular (ADR 0018).

## Consequências

Cada arquivo tem, no celular, um estado: não baixado, baixado, manter offline.
