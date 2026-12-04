# 0033. Uma VPN só, com alcance por celular

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley em 04/12/2026.
- **Substitui:** 0023

## Contexto

A família já usa uma VPN WireGuard que roda no Home Assistant, e o Android só mantém uma VPN ligada por vez. O ADR 0023 não previa isso: a VPN do Nosso Lar sempre ligada disputaria com a do Home Assistant. A VPN atual leva a rede de casa inteira, usa o DNS do roteador e ocupa a porta 51820/UDP.

## Decisão

Do ADR 0023, continua valendo:

- A VPN fica sempre ligada, em túnel dividido: navegação e outros apps saem direto.
- Sem a opção do Android que bloqueia a internet quando a VPN cai.
- O celular não usa o DNS de casa. Um domínio próprio tem um nome que aponta para o IP interno do servidor, com certificado Let's Encrypt validado por DNS.
- Só a porta do WireGuard fica aberta no roteador.
- Se a internet de casa estiver atrás de CGNAT, entra um túnel alternativo (Headscale ou parecido). Confirmar na F0.

Muda:

- Há uma VPN só, no servidor do Nosso Lar, com um acesso próprio para cada celular.
- O alcance depende do celular. O celular do Warley chega à rede de casa inteira. Os demais chegam só ao servidor do Nosso Lar e ao Home Assistant.
- O limite é imposto por regra de firewall no servidor. A lista de IPs permitidos no celular não basta, porque pode ser editada no próprio aparelho.
- O Home Assistant é acessado pelo IP, não por nome.
- A configuração e as chaves da VPN ficam **fora do disco criptografado**, para a VPN voltar sozinha depois de uma queda de luz.
- A VPN do Home Assistant continua ligada até a nova ser testada. Depois, ela é desligada e a regra dela sai do roteador.

## Consequências

- Se o servidor do Nosso Lar parar, perde-se também o acesso de fora ao Home Assistant.
- Quem roubar a máquina leva as chaves da VPN. É preciso gerar chaves novas e um QR para cada celular. O banco e os arquivos continuam criptografados (ADR 0028).
- A porta externa não pode ser a 51820 enquanto a VPN antiga existir.
- Custa um domínio por ano. O nome interno aparece no DNS público, mas aponta para um IP privado.
