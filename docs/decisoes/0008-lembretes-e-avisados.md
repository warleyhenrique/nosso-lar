# 0008. Lembretes: alarme local em cada avisado

- **Status:** aceita
- **Data:** 30/11/2026, revisada em 04/12/2026
- **Origem:** Decidido por Warley (Q8 e revisão de 04/12). Generalização para todo lembrete: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (C3, C4).
- **Revisa:** Q8 de 30/11 (alarme só do próprio usuário).

## Contexto

A Q8 decidiu alarme local só para o próprio usuário. Em 04/12, o remédio da criança passou a tocar também no responsável. As telas já mostram, em qualquer lembrete, quem é avisado.

## Decisão

- Todo lembrete tem uma pessoa "sobre quem" e uma lista de avisados (usuários).
- O alarme é sempre local: cada celular agenda os alarmes dos lembretes em que o seu usuário é avisado. Funciona sem rede.
- Remédio de criança: avisados padrão são os responsáveis (e a criança, quando tiver login).
- Dose: na hora, toca em todos os avisados. Sem "tomei" em 30 minutos, toca de novo para todos.
- O "tomei" chega aos outros celulares pelo push próprio (ADR 0026) ou no próximo sync.
- Sem e-mail, SMS nem push do Google.

## Consequências

- Sem rede, o reforço toca mesmo que alguém já tenha dado o remédio. Melhor tocar a mais.
- Detalhes em `07-lembretes.md`.
