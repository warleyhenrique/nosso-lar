# 0026. Push próprio com ntfy, dentro da VPN

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T5).

## Contexto

O "tomei" de uma dose e as mudanças de outros precisam chegar logo aos celulares, sem Firebase.

## Decisão

- Um servidor ntfy roda no Compose, só dentro da VPN, e o app o usa pelo padrão UnifiedPush.
- Push só acorda o app para sincronizar ou parar um alarme; nunca carrega dado sensível.
- Nenhum aviso depende só do push: os alarmes são sempre locais (ADR 0008).

## Consequências

Sem VPN, o push não chega; o sync seguinte resolve.
