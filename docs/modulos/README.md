# Módulos

Uma spec por módulo. Aqui estão os da **fase 1** e a de **saúde (F2)**, escrita antes por pedido do Warley (09/12/2026). Os de medições e alimentação (F3) e o `09-health-connect.md` só são escritos quando a fase anterior estiver em uso (ADR 0030).

| Módulo | Arquivo | Fase |
|---|---|---|
| Família e pessoas | `familia-e-pessoas.md` | F0 e F1 |
| Documentos | `documentos.md` | F1 |
| Agenda | `agenda.md` | F1 |
| Listas | `listas.md` | F1 |
| Tarefas | `tarefas.md` | F1 |
| Lembretes | `lembretes.md` | F1 (doses na F2) |
| Hoje | `hoje.md` | F1 |
| Ajustes | `ajustes.md` | F1 |
| Busca em tudo | `busca.md` | F1 |
| Saúde | `saude.md` | F2 |

## Como cada spec está organizada

1. Cabeçalho: fase, decisões (ADRs), entidades, linhas da matriz de permissões e links das telas.
2. **Objetivo:** para que o módulo existe, em poucas linhas.
3. **Histórias:** "como … quero … para …".
4. **Regras:** o comportamento, campo a campo quando importa.
5. **Telas:** o que cada tela do app e da web mostra e faz.
6. **Estados vazios e de erro:** a frase exata de cada um, no tom de `../design/telas.md`.
7. **Critérios de aceite:** dado / quando / então, sobre a família de exemplo (`../familia-de-exemplo.md`). Cada um vira teste.
8. **Fora desta fase:** o que não construir agora.

As specs de módulo não repetem o que está nos documentos gerais: sync em `../05-sync.md`, segurança em `../06-seguranca.md`, alarmes em `../07-lembretes.md`, visual em `../design/`. Se um módulo precisar de uma regra diferente da geral, a regra vira ADR.
