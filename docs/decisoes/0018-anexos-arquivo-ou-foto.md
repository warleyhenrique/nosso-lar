# 0018. Anexos: escolher arquivo ou tirar foto

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (Q18). Tipos e limites: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T8).

## Contexto

Scanner com recorte e OCR seria um acréscimo grande no Android.

## Decisão

- O arquivo entra escolhendo um arquivo ou tirando foto. Sem scanner nem OCR.
- Aceita PDF, JPG e PNG até 20 MB. Fotos grandes são reduzidas no celular antes do envio.
- Arquivos são guardados por hash, com miniatura gerada no servidor.
- Uma versão anterior de cada arquivo de documento é guardada (C10).

## Consequências

Limite de espaço para manter offline: `05-sync.md`.
