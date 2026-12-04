# 0003. Acesso de fora de casa só pela VPN

- **Status:** aceita
- **Data:** 30/11/2026
- **Origem:** Decidido por Warley (Q3).

## Contexto

A ideia inicial (visao.md v0.1) expunha o servidor por HTTPS com IP fixo. Os dados incluem documentos e, depois, saúde.

## Decisão

- O servidor não aceita conexão da internet, exceto a porta do WireGuard.
- Fora de casa, app e web só chegam ao servidor pela VPN WireGuard.
- Como a VPN fica ligada e o que passa por ela: ADR 0023.

## Consequências

- O servidor fica invisível na internet; o risco de ataque cai muito.
- O celular precisa da VPN para sincronizar fora de casa. Sem VPN, o app segue funcionando offline.
- Avisos que dependem do servidor (push) só chegam com a VPN ligada; por isso o alarme é sempre local (ADR 0008).
