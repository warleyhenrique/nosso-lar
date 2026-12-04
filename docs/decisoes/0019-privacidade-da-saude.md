# 0019. Saúde: dono e responsáveis

- **Status:** aceita
- **Data:** 04/12/2026
- **Origem:** Decidido por Warley (decisão 2 de 04/12). Agenda e ficha de emergência: Proposta aceita em 04/12/2026 (recomendação do doc de pendências, vale até Warley dizer o contrário) (C1, C2, P10).

## Contexto

Saúde é o dado mais sensível. Permissão só por papel deixaria qualquer adulto ver tudo.

## Decisão

- Cada perfil de saúde tem um dono (o próprio adulto) ou responsáveis (no caso de criança ou pessoa dependente).
- O adulto vê tudo o que é dele; os responsáveis veem tudo da criança. Outro adulto da casa não vê nada da saúde de um adulto.
- Qualquer adulto abre a ficha de emergência de todos. Ela nunca mostra exames.
- Compromisso de saúde de um adulto aparece para os outros na agenda como "Compromisso · [nome]", sem título nem etiqueta. O de uma criança aparece completo para os responsáveis e para a própria criança.
- A ficha de emergência pode abrir sem login no celular, por pessoa, ligada só para crianças. Mostra só os campos da ficha.
- A regra vive na API e no sync seletivo, com teste para cada caso. Compartilhar entre adultos fica para depois.

## Consequências

- Limite honesto: quem administra o servidor tem acesso técnico ao banco.
- Detalhes em `02-permissoes.md` e `06-seguranca.md`.
