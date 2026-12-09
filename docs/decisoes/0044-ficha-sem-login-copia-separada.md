# 0044. Ficha de emergência sem login: cópia separada no celular

- **Status:** aceita
- **Data:** 09/12/2026
- **Origem:** Recomendação do Claude, aprovada por Warley em 09/12/2026 (ponto em aberto da F2.1 em `modulos/saude.md`).

## Contexto

A ficha de emergência de uma criança com "Ficha sem login" ligado tem de abrir na tela de PIN, sem PIN e sem conexão. O banco local é SQLCipher (ADR 0028) e o app só o abre depois do desbloqueio; a tela de PIN não deveria carregar o banco da saúde inteira só para mostrar a ficha.

## Decisão

- O app guarda uma **cópia só da ficha**, apenas das crianças com a opção ligada, num arquivo à parte, cifrado com AES-GCM e chave própria no Keystore (sem exigir PIN nem digital, como as outras chaves, ADR 0031).
- A cópia traz só os campos da ficha: nome, foto, idade (data de nascimento), tipo sanguíneo, alergias, condições, remédios em uso, plano de saúde (nome e número) e contatos de emergência. Nunca restrições alimentares, exames, consultas, documentos nem anotações.
- A tela de PIN lê só esse arquivo. O banco da saúde continua fechado até o PIN.
- A cópia é refeita a cada sync que muda a ficha. Desligar a opção, a pessoa deixar de ser visível ao celular (`revoke`), sair da conta ou o app ser desconectado **apaga a cópia**.
- Cada abertura sem login é registrada no celular e sobe no próximo sync (`access_log`, `kind = emergency_card`).

## Consequências

- Quem tem o celular em mãos vê a ficha das crianças marcadas, sem PIN. É o que a Ana e o Bruno pediram, só para criança e desligado por padrão.
- O resto da saúde segue atrás do PIN e do SQLCipher (ADR 0031, ADR 0028).
- Detalhes em `06-seguranca.md` e `modulos/saude.md`. Não substitui nenhum ADR.
