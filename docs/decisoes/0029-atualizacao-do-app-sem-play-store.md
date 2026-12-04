# 0029. Atualizar o app sem a Play Store

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (P12).

## Contexto

O app não vai para a Play Store; os celulares da família precisam receber versões novas.

## Decisão

- O servidor guarda o APK assinado da versão atual.
- O app consulta a versão no sync e avisa quando há uma nova, com botão para baixar e instalar.
- A chave de assinatura fica guardada fora do repositório, com cópia no backup.

## Consequências

Perder a chave obriga a desinstalar e reinstalar o app em todos os celulares.
