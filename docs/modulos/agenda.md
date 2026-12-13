# Agenda

- **Fase:** F1, em duas fatias: **F1.4a** (eventos, repetição com exceções, etiquetas) e **F1.4b** (aniversários, Semana na web, próximos eventos na tela Pessoa)
- **Decisões:** ADR 0005, 0009, 0013, 0019 (mascaramento, a partir da F2), 0045 (Novo evento em folha)
- **Modelo:** `event`, `event_exception`, `tag`, aniversário calculado (`../03-modelo-de-dados.md`)
- **Permissões:** linhas "Agenda: eventos" e "Etiquetas" de `../02-permissoes.md`
- **Telas:** web [Agenda](../design/stitch/agenda.html). A Agenda do app e a Semana derivam dela, da web e do kit do app; o Warley confere pelas imagens do CI. A tela do Stitch é referência de disposição: valem os termos e regras daqui (a semana começa na segunda; é "evento", não "compromisso"; não há etiqueta "Família"; "avisar antes" é da F1.5)

## Objetivo

Uma agenda da família, onde cada evento diz de quem é, com repetição simples e aniversários automáticos. Escola entra aqui como etiqueta, não como módulo.

## Histórias

1. Como adulto, quero ver o dia, a semana e o mês da família, com a cor de cada pessoa.
2. Como adulto, quero cadastrar a natação da Clara toda quarta e sexta, até dezembro.
3. Como adulto, quero cancelar só a aula de um dia, sem mexer nas outras.
4. Como adulto, quero ser avisado 30 minutos antes da reunião de pais, e que o outro também seja.
5. Como adulto, quero ver os aniversários da família sem cadastrar nada.
6. Como adulto, quero filtrar só o que é da escola ou só o que é de uma pessoa.
7. Como adulto, na web, quero ver a semana da família numa grade.

## Regras

### Evento

- Campos: título, dia todo ou com horário, início e fim, local, notas, participantes (pessoas), grupos, etiquetas, repetição, avisar antes (F1.5).
- Limites de tela: título 120 caracteres, local 200, notas 4000.
- **Participantes vazio = a família toda.** Escolher um grupo põe as pessoas dele como participantes (uma cópia: mudar o grupo depois não muda o evento) e guarda o grupo.
- Apagar uma pessoa a tira dos participantes. Se ela era a única, o evento é apagado: sem ninguém, ele viraria da família toda. Apagar um grupo o tira do evento e as pessoas ficam.
- Horário: guardado como instante com o fuso (padrão `America/Sao_Paulo`). Dia todo guarda só datas, com fim inclusivo.
- Fim padrão ao criar: 1 h depois do início. Fim antes do início é recusado.
- Na F1 o fuso do evento é sempre `America/Sao_Paulo`; não há seletor.
- Etiquetas: carga inicial "escola", "saúde", "casa", "trabalho" (ver "Etiquetas"). Na F1, "saúde" é uma etiqueta comum; a regra de mascaramento começa com os eventos de saúde da F2 (`health_person_id`).

### Etiquetas

Valem para eventos e tarefas. Admin e membro criam, renomeiam, mudam a cor e apagam; a criança só vê.

- Nome em minúsculas, de 1 a 30 caracteres, único sem contar acento nem caixa ("saude" e "saúde" são a mesma).
- Cor: um dos cinco tons pastel de `../design/tokens.md`.
- "escola" e "saúde" não se renomeiam nem se apagam; a cor pode mudar. "casa" e "trabalho" são livres.
- Apagar uma etiqueta a tira de todos os eventos e tarefas. Os itens ficam.
- Onde: "Etiquetas", aberto a partir do seletor e do filtro, na Agenda e nas Tarefas. Também dá para criar direto no seletor. Na Agenda do app, o filtro por etiqueta vem recolhido: "Etiquetas" o abre, e ali fica o "Gerenciar".

### Repetição (ADR 0009)

- Opções na tela: Não repete, Todo dia, Toda semana (escolher os dias), Todo mês (mesmo dia), Todo ano, Personalizar (a cada N, até uma data ou N vezes).
- Dia 31 em mês curto cai no último dia do mês.
- Ocorrências são calculadas só no cliente (web e app, com os casos comuns de `contract/fixtures/recurrence.json`), nunca gravadas uma a uma. A casa só valida a regra.
- Editar uma ocorrência pergunta: **Só este**, **Este e os próximos**, **Todos**.
  - **Só este:** grava uma exceção para a data. Muda título, horário (no dia todo, as datas), local e notas, ou cancela. Participantes, grupos, etiquetas, repetição e a troca entre dia todo e com horário só nas outras duas opções. Apagar o local ou as notas "só neste" não existe: o vazio volta ao da série.
  - **Este e os próximos:** encerra a série no dia anterior (`until`) e cria um evento novo a partir desta data. Se a série tinha número de vezes, a nova recebe as vezes que faltam. As exceções desta data em diante passam para a série nova (se a pessoa mudou a data, elas se perdem, porque as datas deixam de bater). Na primeira ocorrência, vale como "Todos". Numa repetição mensal ou anual, não se divide no fim de um mês curto (a série nova perderia o dia 31 ou o 29/02): a tela diz "No fim de um mês curto não dá para escolher “Este e os próximos”."
  - **Todos:** muda a série. Exceções já gravadas continuam.
  - Mudando a **data** (em "Todos" ou "Este e os próximos") de uma série semanal com dias marcados, o dia da semana daquela ocorrência troca pelo novo: levar a quarta de "quarta e sexta" para quinta dá "quinta e sexta".
  - Se a série tinha número de vezes e a pessoa muda a regra sem mexer no número, a série nova fica com as vezes que faltam. Escolhendo "Não repete" em "Este e os próximos", a série nova é um evento só, sem exceções.
- Apagar uma ocorrência pergunta o mesmo. "Só este" grava uma exceção cancelada.
- Há no máximo uma exceção por evento e data. Se dois celulares sem rede mudarem a mesma data, vale a primeira que chegar à casa; a outra é recusada, com aviso no celular.
- Uma exceção cuja data deixou de ser ocorrência é ignorada. A cancelada conta no "N vezes".

### Aniversários (F1.4b)

- Calculados do nascimento de cada pessoa (inclusive as de fora), só no cliente. Evento de dia todo "Aniversário de Clara · 10 anos" (apelido ou primeiro nome, sem artigo: o cadastro não diz o gênero), com a cor da pessoa e um ícone de bolo.
- O primeiro aparece quando a pessoa faz 1 ano ("1 ano"). No ano em que ela nasceu, ou antes, não há aniversário. Quem nasceu em 29/02 faz em 28/02 nos anos que não têm o dia.
- Sem data de nascimento, nada aparece. Apagada a pessoa, os aniversários dela somem.
- Filtro de pessoa: só o dela. Filtro de etiqueta: os aniversários somem.
- Não podem ser editados nem apagados pela agenda; mudam com a data de nascimento. Tocar abre um detalhe só de leitura: "Calculado do nascimento. Para mudar, edite Clara em Família."
- Aparecem primeiro no dia, e a agenda sem nenhum evento gravado também os mostra.
- Lembrete de aniversário (F1.5): na F1, um interruptor em Ajustes "Avisar aniversários" (padrão ligado, 1 dia antes às 09:00, para os adultos).

### Avisar antes (F1.5)

- Opções: na hora, 10 min, 30 min, 1 h, 1 dia, 2 dias antes, ou nenhum. Evento de dia todo: no dia às 08:00 ou 1 dia antes às 18:00.
- Cria um lembrete de origem `event` (`../07-lembretes.md`). Avisados padrão: quem criou e os participantes com usuário. A tela mostra "Toca no seu celular e no de Bruno" e deixa mudar.

### Criança (F4)

- Vê a agenda toda (ADR 0007). Cria, edita e apaga só os eventos que ela criou.

## Telas

### App — Agenda

- Seletor Dia · Semana · Mês. Abre em Semana, no dia de hoje.
- Cada evento com o ponto na cor de cada participante (até 3 pontos e "+2"), hora, título, etiqueta.
- Filtro de pessoas e de etiqueta (chips). O filtro fica guardado no celular.
- (+) abre Novo evento com a data selecionada.

### App — Novo evento

- Abre numa folha que sobe sobre a Agenda (ADR 0045), com a alça no alto e o botão de fechar à direita. "Editar evento" usa a mesma folha.
- No alto, o ícone da Agenda no quadrado `pastel-sky` e o título em destaque (`headline-md`, com o exemplo "Ex.: natação da Clara" enquanto vazio). Embaixo, as etiquetas em chips.
- Cartão "Quando": dia todo (interruptor), data e hora, repetição e "Avisar antes" (com quem é avisado, F1.5), uma linha de 48 dp por campo, cada uma com o ícone no quadrado pastel e o valor à direita.
- "Quem": os avatares para tocar, com "Todos" primeiro; o escolhido ganha o anel mais grosso e a marca de escolhido.
- "Local e notas (opcional)" numa linha só, que abre os dois campos. Se o evento já tem local ou notas, abre aberta.
- Um só botão principal: "Salvar", embaixo, na largura toda.
- Fechar o formulário com mudança pergunta antes (`../design/componentes.md`, "Descartar mudanças"): no fechar, no voltar, ao puxar a folha para baixo e ao tocar fora dela.

### Web — Agenda e Semana

- Agenda com um seletor **Mês | Semana**, de segunda a domingo, com o detalhe ao lado.
- Semana: grade de 7 dias × linhas, com aniversários, eventos e tarefas do dia. Linhas, nesta ordem: quem mora aqui (sempre); quem é de fora, só se tiver algo; os grupos, só com tarefa do grupo; "Família toda", para eventos sem participantes; "Sem dono", para tarefas sem quem faça. As duas últimas só aparecem se tiverem algo.
- Evento com participantes aparece na linha de cada um; o grupo guardado no evento não cria linha. Evento de vários dias aparece em cada dia.
- Na célula: aniversários, eventos de dia todo, eventos pela hora e tarefas (pela hora, as sem hora por último, depois pelo título).
- Tarefa com repetição mostra cada ocorrência da semana, com a marca de feita ou pulada. A feita sem repetição aparece no dia do prazo, com a marca. Sem prazo, não aparece.
- Filtro de pessoa: a linha dela, "Família toda" e os grupos de que ela faz parte. Filtro de etiqueta: vale para eventos e tarefas e esconde os aniversários. Com qualquer filtro, linha sem nada some.
- Tocar num evento abre o detalhe; numa tarefa, um resumo só de leitura com "Abrir em Tarefas". Arrastar tarefa para um dia e uma pessoa é da fase seguinte (`../roadmap.md`); na F1 a Semana só mostra e abre, e o número do dia no alto cria um evento nele.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Dia sem eventos | "Nada marcado. Aproveite." + "Novo evento" |
| Semana sem nada (eventos, aniversários e, na grade da web, tarefas) | "Semana livre por enquanto." |
| Nenhum evento gravado e ninguém com nascimento (na grade da web, também nenhuma tarefa na semana) | "Comece pelo que se repete: aulas, consultas, reuniões." + "Novo evento" |
| Filtro sem resultado | "Nada de escola nesta semana." (o nome do filtro, sem artigo; com pessoa e etiqueta, "Nada de Clara e escola nesta semana.") + "Tirar filtro" |
| Fim antes do início | No campo: "O fim precisa ser depois do início." |
| Editar evento de outro (criança, F4) | Botões de editar não aparecem; a API recusa com `403` |

## Critérios de aceite

1. **Dado** Ana cria "Natação da Clara" quarta e sexta 17:00–18:00 até 18/12/2027, **quando** abre a semana de 07/06/2027, **então** vê o evento em 09/06 e 11/06 com a cor da Clara.
2. **Dado** essa série, **quando** Bruno cancela "só este" em 11/06, **então** 11/06 some para todos e 16/06 continua.
3. **Dado** essa série, **quando** Ana muda "este e os próximos" a partir de 18/06 para 17:30, **então** até 16/06 fica 17:00 e de 18/06 em diante 17:30, em dois eventos.
4. *(F1.5)* **Dado** "Reunião de pais" 15/06/2027 19:00 com Ana e Bruno e aviso de 30 min, **quando** salva, **então** existe um lembrete para 18:30 avisando Ana e Bruno.
5. **Dado** Clara nasceu em 21/07/2017, **quando** se abre julho de 2027, **então** aparece "Aniversário de Clara · 10 anos" em 21/07, sem evento gravado.
6. **Dado** uma pessoa nascida em 29/02/2016, **quando** se abre fevereiro de 2027, **então** o aniversário aparece em 28/02.
7. **Dado** o filtro "escola", **quando** Ana abre a semana de 14/06/2027, **então** vê a reunião de pais e a prova de matemática, e não a natação.
8. **Dado** Bruno offline cria um evento e Ana, também offline, muda o local de outro, **quando** os dois sincronizam, **então** as duas mudanças aparecem nos dois celulares.
9. **Dado** um celular com o fuso de Lisboa, **quando** abre a reunião de 19:00 de São Paulo, **então** vê o horário convertido e a indicação do fuso original.

## Fora desta fase

- Eventos de saúde com mascaramento (F2, `../02-permissoes.md`).
- Aviso de choque de horário, arrastar eventos e tarefas na Semana, imprimir a semana (backlog, `../roadmap.md`).
- Importar ou exportar calendário (Google, iCal), convidar gente de fora.
- Repetições complexas ("toda segunda terça do mês").
