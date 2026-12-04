# Tarefas

- **Fase:** F1
- **Decisões:** ADR 0005, 0009, 0011, 0013
- **Modelo:** `task`, `task_completion` (`../03-modelo-de-dados.md`)
- **Permissões:** linha "Tarefas" de `../02-permissoes.md`
- **Telas:** app [Tarefas](https://claude.ai/artifact/6DsvoBdmTtsfsshqZNxSci#artboard-Tarefas); web [Tarefas](https://claude.ai/artifact/61jeyiYNaCoVoHBwz4XpYq#artboard-Tarefas), [Semana](https://claude.ai/artifact/61jeyiYNaCoVoHBwz4XpYq#artboard-Semana)

## Objetivo

Saber o que precisa ser feito em casa, por quem e até quando, inclusive o que se repete (lixo, mochila, comida do cachorro). Tarefa não mora em lista (C7): agrupa-se por pessoa e por etiqueta.

## Histórias

1. Como adulto, quero criar uma tarefa com responsável e prazo, para não esquecer quem faz o quê.
2. Como adulto, quero tarefas que se repetem ("levar o lixo toda quinta") sem criar uma por semana.
3. Como adulto, quero ver as tarefas de hoje e as atrasadas de cada pessoa.
4. Como adulto, quero dar uma tarefa para "os filhos", e basta um fazer.
5. Como adulto, quero ver as tarefas da escola juntas.
6. Como criança (F4), quero ver as minhas tarefas e marcar como feitas.

## Regras

### Tarefa

- Campos: título (obrigatório), notas, responsável (uma pessoa **ou** um grupo, ou ninguém), prazo (data e hora opcional), etiquetas, repetição, avisar.
- Sem prazo: fica em "Sem data", aparece na lista mas não no Hoje.
- Responsável pode ser qualquer pessoa, inclusive sem login (Davi) ou de fora da casa.

### Repetição (ADR 0009, C8)

- Mesmas opções da agenda, contadas a partir do prazo.
- Cada ocorrência é concluída à parte (`task_completion` com a data). A tela mostra a próxima ocorrência aberta.
- Ocorrência atrasada continua aparecendo como atrasada até ser concluída ou "pulada". "Pular esta" grava uma conclusão marcada como pulada, para não acumular.
- Mudar a repetição vale da próxima ocorrência em diante; as conclusões passadas ficam.

### Concluir

- Marcar como feita grava quem e quando. Tarefa sem repetição fica em "Feitas" (recolhida) por 7 dias e depois só aparece no filtro "Feitas".
- Tarefa de grupo: uma pessoa do grupo marcando conclui para todos (`../02-permissoes.md`). A tela mostra quem fez.
- Desmarcar é possível no mesmo dia; apaga a conclusão.
- Concluir uma tarefa pelo lembrete ("Feito" na notificação) é o mesmo que marcar.

### Avisar

- Com prazo, a tarefa pode avisar: no prazo (na hora, ou às 09:00 se não tiver hora) ou 1 dia antes. Cria lembrete de origem `task` (`../07-lembretes.md`).
- Avisados padrão: quem criou e o responsável (ou os usuários do grupo), se tiverem login. Responsável sem login (criança antes da F4): avisa os responsáveis dele.

### Agrupar e filtrar

- Agrupamentos: **Por pessoa** (padrão), **Por etiqueta**, **Por data** (Atrasadas, Hoje, Amanhã, Esta semana, Depois, Sem data).
- Filtro de etiqueta, como na agenda. O app passa a filtrar tarefas por etiqueta (C7).

### Criança (F4)

- Vê só as tarefas dela ou de um grupo dela; marca como feita. Não cria tarefa.

## Telas

### App — Tarefas

- Seletor de agrupamento no topo, chips de etiqueta.
- Linha: caixa de marcar, título, responsável (avatar), prazo (vermelho com ícone se atrasada), ícone de repetição.
- (+) "Nova tarefa": título primeiro, o resto opcional embaixo.

### Web — Tarefas e Semana

- Tarefas: tabela agrupada com as mesmas colunas e o detalhe ao lado.
- Semana: tarefas aparecem no dia do prazo, na linha do responsável; as sem responsável em "Sem dono". Arrastar para outro dia ou pessoa fica para depois (`../roadmap.md`).

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhuma tarefa | "Nenhuma tarefa. Comece pelo que se repete: lixo, contas, mochila." + "Nova tarefa" |
| Tudo feito hoje | "Tudo feito por hoje." |
| Pessoa sem tarefas | "Nada com o Bruno." |
| Pessoa e grupo ao mesmo tempo | O seletor de responsável aceita um só; trocar substitui |

## Critérios de aceite

1. **Dado** "Levar o lixo reciclável" para Bruno, toda quinta, **quando** hoje é quinta 10/06/2027, **então** aparece em Hoje para Bruno e, ao marcar, a de 17/06 vira a próxima.
2. **Dado** essa tarefa não marcada em 10/06, **quando** chega 11/06, **então** aparece como atrasada; "Pular esta" a tira sem marcar como feita.
3. **Dado** "Dar comida ao cachorro" para o grupo "filhos", **quando** Ana marca como feita em nome deles hoje, **então** a ocorrência de hoje fica feita para o grupo, com "feito por Ana".
4. **Dado** "Assinar a agenda escolar" para Ana, prazo 11/06/2027, aviso no prazo, **quando** salva, **então** existe lembrete para 11/06/2027 09:00 avisando Ana.
5. **Dado** "Arrumar a mochila" para Clara (sem login antes da F4) com aviso, **quando** salva, **então** os avisados padrão são Ana e Bruno.
6. **Dado** agrupamento "Por etiqueta", **quando** Ana abre Tarefas, **então** vê "escola" com assinar a agenda e arrumar a mochila.
7. **Dado** Bruno marca e Ana muda o título da mesma tarefa offline, **quando** os dois sincronizam, **então** a tarefa fica feita e com o título novo.
8. **Dado** um usuário `child` (teste) da Clara, **quando** pede tarefas, **então** recebe só "Arrumar a mochila" e "Dar comida ao cachorro", e a API recusa criar tarefa.

## Fora desta fase

- Arrastar tarefas na Semana, criar tarefa a partir de um aviso (backlog, `../roadmap.md`).
- Subtarefas, pontos ou recompensas para crianças, tempo estimado.
- Pets como entidade (ADR 0030): o cuidado com o pet é tarefa comum.
