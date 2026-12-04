# 0015. Backup fora do app, criptografado, no B2 e num HD

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (Q15; Backblaze B2 em 04/12). Ferramenta e retenção: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T9, C9).

## Contexto

Documentos e saúde num único disco doméstico é arriscado. O backup não deve ser uma função do app.

## Decisão

- Um script no servidor faz backup diário às 03:00 com restic: dump do Postgres e a pasta de arquivos.
- Destinos: Backblaze B2 (os primeiros 10 GB são grátis, segundo o B2) e um HD em casa. O backup é criptografado antes de sair.
- Retenção: 30 diários e 12 mensais. Um teste de restauração documentado por trimestre.
- O script grava um arquivo de situação; a API só o lê para mostrar o último backup e o disco ao admin. O app nunca faz backup.
- Aviso no Hoje do admin se o backup falhar ou passar de 10 GB no B2.

## Consequências

- A senha do repositório restic fica fora do servidor também (papel guardado em casa), senão um disco perdido leva junto o backup.
- Procedimento em `08-operacao.md`.
