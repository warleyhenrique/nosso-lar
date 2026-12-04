# 0023. VPN sempre ligada, só para o tráfego de casa, com certificado público

- **Status:** substituída por 0033
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (P4: sempre ligada, sem atrapalhar o resto do celular). Forma técnica: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (T2).

## Contexto

A VPN precisa estar ligada para sync e avisos, mas não pode deixar o celular lento nem cortar a internet quando cair.

## Decisão

- Túnel dividido: a VPN só leva a rede de casa. Navegação e outros apps saem direto.
- Sem a opção do Android que bloqueia a internet quando a VPN cai.
- O celular não usa o DNS de casa. Um domínio próprio tem um nome que aponta para o IP interno do servidor, com certificado Let's Encrypt validado por DNS. Assim não é preciso instalar certificado em cada celular.
- Só a porta do WireGuard fica aberta no roteador.
- Se a internet de casa estiver atrás de CGNAT, entra um túnel alternativo (Headscale ou parecido). Confirmar na F0.

## Consequências

Custa um domínio por ano. O nome interno aparece no DNS público, mas aponta para um IP privado.
