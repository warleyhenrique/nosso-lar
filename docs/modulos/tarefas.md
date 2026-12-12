# Tarefas

- **Fase:** F1
- **Decisões:** ADR 0005, 0009, 0011, 0013
- **Modelo:** `task`, `task_completion` (`../03-modelo-de-dados.md`)
- **Permissões:** linha "Tarefas" de `../02-permissoes.md`
- **Telas:** web [Tarefas](../design/stitch/tarefas.html). A do app é pedida ao Stitch; se não chegar a tempo, é derivada da web e das Listas
- **Fatias:** F1.3a (tarefas, sem repetição) e F1.3b (repetição). "Avisar" é um lembrete e vem na F1.5, com os critérios 4 e 5

## Objetivo

Saber o que precisa ser feito em casa, por quem e até quando, inclusive o que se repete (lixo, mochila, comida do cachorro). Tarefa não mora em lista (C7): agrupa-se por pessoa e por etiqueta.

## Histórias

1. Como adulto, quero criar uma tarefa com quem faz e prazo, para não esquecer quem faz o quê.
2. Como adulto, quero tarefas que se repetem ("levar o lixo toda quinta") sem criar uma por semana.
3. Como adulto, quero ver as tarefas de hoje e as atrasadas de cada pessoa.
4. Como adulto, quero dar uma tarefa para "os filhos", e basta um fazer.
5. Como adulto, quero ver as tarefas da escola juntas.
6. Como criança (F4), quero ver as minhas tarefas e marcar como feitas.

## Regras

### Tarefa

- Campos: título (obrigatório), notas, quem faz (uma pessoa **ou** um grupo, ou ninguém), prazo (data e hora opcional), etiquetas, repetição, avisar (F1.5).
- Etiquetas: as quatro de fábrica (escola, saúde, casa, trabalho) e as que os adultos criam (F1.4a, regras em `agenda.md`, "Etiquetas").
- Sem prazo: fica em "Sem data", aparece na lista mas não no Hoje.
- Quem faz pode ser qualquer pessoa, inclusive sem login (Davi) ou de fora da casa.
- Atrasada: não feita, com a data antes de hoje, ou hoje com a hora já passada. "Hoje" é a data em `America/Sao_Paulo`.
- Apagar a pessoa apaga as tarefas dela; apagar o grupo as deixa sem dono.

### Repetição (ADR 0009, C8)

- Mesmas opções da agenda, contadas a partir do prazo: Não repete, Todo dia, Toda semana (com os dias), Todo mês (mesmo dia), Todo ano e Personalizar (a cada N, até uma data ou N vezes). As contas estão em `../03-modelo-de-dados.md`.
- Escolher uma repetição com o prazo vazio preenche o prazo com hoje.
- Na tarefa com repetição, o campo "Prazo" (formulário e detalhe) mostra a ocorrência aberta, ou o prazo guardado se não houver. O prazo guardado só muda se a pessoa mexer no campo, ou pelas regras de mudar, pôr e tirar a repetição, abaixo.
- O formulário não aceita repetição sem nenhuma data (como uma data final antes do prazo).
- Cada ocorrência é concluída à parte (`task_completion` com a data). A tela mostra a ocorrência aberta.
- **Ocorrência aberta:** a primeira ocorrência, desde o prazo, sem conclusão (feita ou pulada). Marcar uma data adiante não esconde as anteriores, e desmarcar uma do meio a reabre.
- O prazo, o atraso e os agrupamentos usam a data da ocorrência aberta; a hora do prazo vale para cada ocorrência.
- Ocorrência atrasada continua aparecendo como atrasada até ser concluída ou pulada. Várias atrasadas saem uma de cada vez, da mais antiga para a mais nova.
- **"Pular esta"** grava uma conclusão marcada como pulada. É de adulto, só em tarefa com repetição, e fica no detalhe, em destaque quando a ocorrência está atrasada. Desfazer um pulo é como desmarcar: no mesmo dia.
- **Mudar a repetição** vale da próxima ocorrência em diante; as conclusões passadas ficam. Na mesma mudança o prazo passa para a primeira ocorrência da regra nova (contada a partir do prazo que está no formulário), de hoje em diante, a não ser que a pessoa tenha mudado o prazo. No mensal e no anual, o salto vai para uma data com o mesmo dia do mês, para o dia 31 não virar 28 para sempre. Com número de vezes, a contagem recomeça no prazo novo. Uma ocorrência que estava atrasada some sem ter sido feita nem pulada. Regra nova sem nenhuma data de hoje em diante não é aceita pelo formulário.
- **Pôr repetição** numa tarefa que já existe conta como mudar a repetição, com o mesmo salto do prazo. Se ela estava feita, reabre: a casa limpa quem fez e quando.
- **Tirar a repetição** deixa como prazo a ocorrência que estava aberta (sem nenhuma, o prazo fica como está), a não ser que a pessoa tenha mudado o prazo. As conclusões passadas continuam em "Feitas".
- Tarefa com repetição não é marcada como feita nela mesma, só por ocorrência: a casa recusa. Por isso um app anterior à F1.3b não marca essas tarefas (`../08-operacao.md`).
- Tarefa com repetição sem ocorrência aberta (acabou a data final ou o número de vezes) sai dos blocos abertos. O que se vê dela são as conclusões em "Feitas", e por elas se abre a tarefa.
- Texto na linha, junto do ícone de repetição: "Todo dia", "Toda semana", "Seg a sex", os dias quando são vários ("Seg, qua e sex"), "Todo mês", "Todo ano" e, com intervalo, "A cada 2 semanas" (ou dias, meses, anos). No detalhe vão também os dias da semana e o fim ("até 18/12/2027", "10 vezes").

### Concluir

- Marcar como feita grava quem e quando. Tarefa sem repetição fica em "Feitas" (recolhida) por 7 dias e depois só aparece no filtro "Feitas".
- Na tarefa com repetição, "Feitas" tem uma entrada por conclusão, com o título, a data da ocorrência e "feito por X" ou "pulada por X", com os mesmos 7 dias; depois, só no filtro "Feitas". Os 7 dias e o "mesmo dia" contam de quando foi marcada, no fuso da casa, e não da data da ocorrência. É por ali que se desmarca. O detalhe da tarefa mostra a última ("Última: hoje, feito por Ana").
- Tarefa de grupo: uma pessoa do grupo marcando conclui para todos (`../02-permissoes.md`). A tela mostra quem fez.
- Desmarcar é possível no mesmo dia (a API confere); na tarefa com repetição, apaga a conclusão.
- Concluir uma tarefa pelo lembrete ("Feito" na notificação) é o mesmo que marcar.

### Avisar

- Da F1.5 em diante. Com prazo, a tarefa pode avisar: no prazo (na hora, ou às 09:00 se não tiver hora) ou 1 dia antes. Cria lembrete de origem `task` (`../07-lembretes.md`).
- Avisados padrão: quem criou e quem faz (ou os usuários do grupo), se tiverem login. Quem faz sem login (criança antes da F4): avisa os responsáveis por essa pessoa.

### Agrupar e filtrar

- Agrupamentos: **Por pessoa** (padrão), **Por etiqueta**, **Por data** (Atrasadas, Hoje, Amanhã, Esta semana, Depois, Sem data).
- Filtro de etiqueta, como na agenda. O app passa a filtrar tarefas por etiqueta (C7).
- Por pessoa: quem mora aqui, depois quem é de fora (só com tarefa), depois os grupos e "Sem dono". Quem mora aqui aparece mesmo sem tarefa, menos para a criança e com filtro ligado.
- Por data: "Esta semana" vai até domingo.
- Por etiqueta: com duas etiquetas, a tarefa aparece nas duas; sem nenhuma, em "Sem etiqueta".
- Dentro de cada bloco: pelo prazo (sem data por último), depois pelo título.

### Criança (F4)

- Vê só as tarefas dela ou de um grupo dela; marca como feita. Desmarca só o que ela mesma marcou, no mesmo dia, e não pula. Não cria, não edita e não apaga.

## Telas

### App — Tarefas

- Seletor de agrupamento no topo, chips de etiqueta.
- Linha: caixa de marcar, título, quem faz (avatar), prazo (vermelho com ícone se atrasada), ícone e texto da repetição.
- Detalhe: linha "Repetição" e, para adulto, "Pular esta".
- (+) "Nova tarefa": título primeiro, o resto opcional embaixo.
- Fechar o formulário com mudança pergunta antes (`../design/componentes.md`, "Descartar mudanças").

### Web — Tarefas e Semana

- Tarefas: tabela agrupada com as mesmas colunas e o detalhe ao lado. As etiquetas ficam embaixo do título, e o grupo aparece com um ícone de família. O detalhe só mostra; para mudar há "Editar". A exceção é "Pular esta", que fica nele também na web.
- Subtítulo: "Combinados e rotinas da casa, com quem faz e prazo."
- Semana (grade da Agenda, `agenda.md`): tarefas aparecem no dia do prazo, na linha de quem faz (pessoa ou grupo); as sem ninguém em "Sem dono". A com repetição mostra cada ocorrência da semana, feita, pulada ou aberta. Arrastar para outro dia ou pessoa fica para depois (`../roadmap.md`).

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhuma tarefa | "Nenhuma tarefa. Comece pelo que se repete: lixo, contas, mochila." + "Nova tarefa" |
| Tudo feito hoje | "Tudo feito por hoje." |
| Nenhuma aberta para mostrar | "Nenhuma tarefa aberta." (com filtro de etiqueta: "Nenhuma tarefa aberta com essa etiqueta.") |
| Pessoa sem tarefas | "Nada com Bruno." (sem artigo: o cadastro não diz o gênero) |
| Pessoa e grupo ao mesmo tempo | O seletor "Quem faz" aceita um só; trocar substitui |

## Critérios de aceite

1. **Dado** "Levar o lixo reciclável" para Bruno, toda quinta, **quando** hoje é quinta 10/06/2027, **então** aparece em Hoje para Bruno e, ao marcar, a de 17/06 vira a próxima.
2. **Dado** essa tarefa não marcada em 10/06, **quando** chega 11/06, **então** aparece como atrasada; "Pular esta" a tira sem marcar como feita.
3. **Dado** "Dar comida ao cachorro" para o grupo "filhos", **quando** Ana marca como feita em nome deles hoje, **então** a ocorrência de hoje fica feita para o grupo, com "feito por Ana".
4. *(F1.5)* **Dado** "Assinar a agenda escolar" para Ana, prazo 11/06/2027, aviso no prazo, **quando** salva, **então** existe lembrete para 11/06/2027 09:00 avisando Ana.
5. *(F1.5)* **Dado** "Arrumar a mochila" para Clara (sem login antes da F4) com aviso, **quando** salva, **então** os avisados padrão são Ana e Bruno.
6. **Dado** agrupamento "Por etiqueta", **quando** Ana abre Tarefas, **então** vê "escola" com assinar a agenda e arrumar a mochila.
7. **Dado** Bruno marca e Ana muda o título da mesma tarefa offline, **quando** os dois sincronizam, **então** a tarefa fica feita e com o título novo.
8. **Dado** um usuário `child` (teste) da Clara, **quando** pede tarefas, **então** recebe só "Arrumar a mochila" e "Dar comida ao cachorro", e a API recusa criar tarefa.

No critério 1, "aparece em Hoje" é o bloco "Hoje" do agrupamento Por data; a tela Hoje é da F1.7.

## Fora desta fase

- Arrastar tarefas na Semana (backlog, `../roadmap.md`). Criar tarefa a partir de um aviso de saúde é da F2.5 (`saude.md`).
- Mudar só uma ocorrência de uma tarefa (a exceção do ADR 0009 é da agenda, F1.4); na tarefa há só "Pular esta".
- Subtarefas, pontos ou recompensas para crianças, tempo estimado.
- Pets como entidade (ADR 0030): o cuidado com o pet é tarefa comum.
