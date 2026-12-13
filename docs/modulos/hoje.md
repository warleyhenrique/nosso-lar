# Hoje

- **Fase:** F1 (cartões da casa); cartões de saúde na F2 e de alimentação na F3
- **Decisões:** ADR 0030 (Hoje feito de cartões), 0045 (frase de situação, "A seguir" e grade de módulos), 0015 e 0022 (avisos do admin), 0029 (versão nova do app)
- **Permissões:** linha "Hoje" de `../02-permissoes.md`. Cada cartão mostra só o que o usuário pode ver.
- **Telas:** web [Hoje](../design/stitch/hoje.html). O app é derivado da web e do kit; a versão da criança é pedida ao Stitch na F4

## Objetivo

A primeira tela do app e da web: o dia de quem está usando e da casa, sem pressa. Responde "o que tenho hoje e o que precisa de mim?". Não tem dados próprios; junta os outros módulos.

## Histórias

1. Como adulto, quero abrir o app de manhã e ver os compromissos, tarefas e lembretes de hoje da família.
2. Como adulto, quero ver primeiro o que está atrasado ou precisa de mim.
3. Como admin, quero saber se o backup falhou ou o disco está enchendo, sem ir procurar.
4. Como adulto, quero marcar uma tarefa como feita direto do Hoje.
5. Como criança (F4), quero ver só o meu dia, com letra grande.

## Regras

### Cartões

O Hoje é uma coluna de cartões (`../design/componentes.md`). Cada cartão só aparece quando seu módulo existe na fase. Avisos, Administração e Próximas tarefas só aparecem quando têm algo para mostrar; Agenda de hoje, Tarefas de hoje, Lembretes de hoje, Compras e Próximos dias aparecem sempre.

| Ordem | Cartão | Conteúdo | Fase | Quem vê |
|---|---|---|---|---|
| 1 | Avisos | O que precisa de ação: notificações desligadas ou alarme exato negado (app), versão nova do app, documentos vencendo, avisos de saúde (F2) e tarefas atrasadas | F1 | Todos (cada um os seus) |
| 2 | Administração | Backup falhou, B2 acima de 10 GB, HD sem cópia há 7 dias, disco em 80%, teste de restauração atrasado (`../08-operacao.md`) | F1 | Só admin |
| 3 | Agenda de hoje | Eventos de hoje da família, por hora, com os pontos das pessoas. Aniversários do dia no topo. No app, a marca "Agora" vem antes do próximo evento com horário | F1 | Todos |
| 4 | Tarefas de hoje | Tarefas com prazo hoje, agrupadas por pessoa, com caixa de marcar | F1 | Todos |
| 5 | Próximas tarefas | Só quando Tarefas de hoje não tem nenhuma aberta: as de prazo de amanhã até daqui a 7 dias, sem repetição, com caixa de marcar | F1 | Todos |
| 6 | Remédios de hoje | Doses de hoje das pessoas cuja saúde eu vejo, com "Tomei" e "Não tomou"; só quando há dose | F2 | Quem vê a saúde |
| 7 | Lembretes de hoje | O que ainda vai tocar hoje para mim, nos dois filtros | F1 | Todos |
| 8 | Compras | Uma linha por lista de compras com itens para pegar ("Mercado: 4 itens"), com atalho | F1 | Todos |
| 9 | Próximos dias | Eventos e aniversários de amanhã até daqui a 7 dias, com a placa do dia | F1 | Todos |
| 10 | Alimentação | Calorias do dia contra a meta | F3 | O próprio |

- Cada cartão mostra no máximo 3 linhas e "Ver tudo", que abre o módulo. Em Tarefas de hoje as 3 linhas são do cartão todo, ordenadas por quem faz, cada uma com o avatar. O cartão Administração mostra todos os seus avisos e não tem "Ver tudo".
- Próximas tarefas deixa de fora as que repetem: marcar a de hoje faria surgir a de amanhã. Marcar uma dali adianta a tarefa, com o mesmo "Desfazer".
- Em Próximos dias, o aniversário vem primeiro no dia. O que dura vários dias aparece uma vez ("até sáb, 12/06"), e o que já está na Agenda de hoje não se repete.
- Cartão sempre à vista e sem linhas mostra uma frase e, menos para a criança, um botão de criar; não tem "Ver tudo".

| Cartão sem linhas | Frase | Botão |
|---|---|---|
| Agenda de hoje | "Nada para hoje. Aproveite a tarde." (muda com a hora: manhã, tarde, noite) | "Novo evento" |
| Tarefas de hoje | "Nenhuma tarefa para hoje." ou, com algo feito hoje e nada esperando, "Tudo feito por hoje." | "Nova tarefa" |
| Lembretes de hoje | "Nenhum lembrete para hoje." | "Novo lembrete" |
| Compras | "Nada para comprar." | "Item de compras" |
| Próximos dias | "Semana livre por enquanto." | não tem |

- A saudação no topo muda com a hora: "Bom dia, Ana" (das 05:00 às 11:59), "Boa tarde, Ana" (das 12:00 às 17:59) e "Boa noite, Ana" (das 18:00 às 04:59), com a data ("Quinta, 10 de junho"). O dia e a hora são os do fuso da casa.
- Embaixo da saudação, a frase de situação com o que ainda falta hoje (eventos que não passaram e tarefas abertas com prazo hoje, no filtro escolhido, e os lembretes que ainda vão tocar para mim): "4 coisas pra hoje.", "1 coisa pra hoje." ou "Nada pra hoje." (ADR 0045). O evento que está acontecendo ainda conta; o de dia todo conta o dia inteiro. Aniversários e tarefas atrasadas não contam: têm o cartão e o aviso deles. Enquanto os dados chegam no primeiro sync, a frase não aparece.
- No app, o próximo item de hoje que ainda vai acontecer (evento com horário ou lembrete) aparece em destaque antes dos cartões, num cartão "A seguir" na cor pastel do módulo, com a hora ("A seguir, às 20:00"), o título e de quem é. O evento é `pastel-sky` e o lembrete, `pastel-lavender`; como o cartão já é pastel, o ícone vai solto. "De quem é": os participantes, senão os grupos, senão "Família toda"; no lembrete, a pessoa dele, quando tem. No empate de hora, o evento vem primeiro. Tocar abre o mesmo que a linha dele no cartão. Sem nada mais hoje, o cartão não aparece.
- Filtro "Só eu / Família" no topo (padrão Família). A escolha fica guardada no aparelho (no navegador, na web). "Só eu" mostra só o que é meu:
  - eventos em que sou participante, direto ou por grupo, e os da família toda (sem participantes, `agenda.md`); o aniversário, só se for o meu;
  - tarefas em que sou **quem faz**, direto ou por grupo;
  - lembretes em que sou avisado.
  Ser responsável por uma criança não põe o que é dela no "Só eu". Compras não muda com o filtro. Próximos dias e Próximas tarefas seguem as mesmas regras.

### Avisos: cada um os seus

- Notificações desligadas e alarme exato negado são do próprio celular, com os textos e os botões de `lembretes.md`. Aparecem como faixas acima dos cartões, mesmo num dia vazio.
- Tarefas atrasadas seguem o filtro: com "Família", todas as que eu vejo; com "Só eu", as minhas. Aqui entram as de dias anteriores; a de hoje com a hora já passada fica em "Tarefas de hoje", marcada "Atrasada", para não aparecer duas vezes.
- Primeiro os documentos, depois as tarefas. Passando de 3 linhas, "Ver tudo" abre o módulo da primeira que ficou de fora.
- Documentos vencendo são os do cartão "Vencendo" de Documentos (dentro do aviso ou vencidos) **em que sou avisado no lembrete de validade**. O próprio documento aparece como "Sua CNH vence em 40 dias"; o de outra pessoa, como "RG de Clara vence em 20 dias" (como na notificação); o de várias pessoas, "Contrato de Ana e Bruno vence em 20 dias" ("Sua" só quando é só meu). O vencido diz "venceu". Lembrete pausado não tira o documento do cartão.

### Avisos de saúde (F2.5)

- Vacina atrasada (uma linha por vacina de cada pessoa, a dose pendente mais antiga já vencida) e exame "Pedido" há mais de 30 dias, depois dos documentos e antes das tarefas atrasadas. Ignoram "Só eu".
- Cada linha tem "Criar tarefa"; com uma tarefa aberta daquele aviso, "Ver tarefa". A tarefa abre preenchida, com quem cria como "Quem faz". O título só diz o que é ("Dar a dose de [vacina] de [pessoa]", "Agendar [exame] de [pessoa]", com a etiqueta "saúde") quando a pessoa é menor de 18 anos e todo adulto ativo vê a saúde dela; senão é "Marcar consulta", sem etiqueta. Para um adulto o título é sempre neutro.
- Tocar na linha abre o item em Saúde.

### Remédios de hoje (F2.5)

- Doses de hoje em ordem de hora, a partir da primeira em aberto ou esquecida (sem nenhuma, as três últimas). Remédio "se precisar" não entra. Ignora "Só eu".
- A esquecida aparece em destaque ("Dose das 15:00 esquecida"). "Tomei" e "Não tomou" aparecem a partir de 30 minutos antes.
- No app, o cartão não pede a trava de 15 minutos (como o "Tomei" da notificação); abrir o remédio pede. Com dose, aviso de saúde ou compromisso de saúde à vista, a captura de tela fica bloqueada. Depois de uma marca, os botões do cartão esperam um instante (a próxima dose sobe para o mesmo lugar).
- Na web, com a trava vencida, o cartão e os avisos de saúde somem e o resto do Hoje fica.

### Cartão Administração

Os avisos e os limites são os de `../08-operacao.md` ("Acompanhar"). Quem decide quais valem é a API (`GET /server/status`, só admin); o app e o site só escrevem o texto.

| Aviso | Texto |
|---|---|
| Arquivo de situação ausente ou ilegível | "Não encontrei a situação do backup. Confira o serviço de backup no servidor." |
| Backup falhou | "O backup de hoje falhou" |
| Sem execução há mais de 36 h | "O backup não roda desde 08/06" |
| B2 acima de 10 GB | "O backup no B2 passou de 10 GB" |
| HD sem cópia há 7 dias | "O HD do backup está sem cópia há 9 dias" |
| HD que nunca recebeu cópia | "O HD do backup ainda não recebeu nenhuma cópia" |
| Disco em 80% ou mais | "Disco do servidor em 82%" |
| Teste de restauração há mais de 100 dias, ou nunca feito | "O teste de restauração está atrasado" |

O uso do disco é o medido no último backup. No app, sem conexão, o cartão mostra a última situação recebida, com a hora ("Situação de hoje, 07:40").

### Módulos (ADR 0045)

- Depois dos cartões, no app, a grade "Módulos", três por linha: Saúde, Documentos, Lembretes, Família e Ajustes, cada um com o ícone no quadrado pastel do módulo (`../design/tokens.md`) e uma contagem curta ("1 consulta", "12 guardados", "3 hoje", "4 pessoas"). Agenda, Listas e Tarefas não entram, porque estão na barra de baixo.
- Só aparecem os módulos que existem na fase e que o usuário pode ver; a contagem de Saúde segue a regra de quem vê a saúde (`../02-permissoes.md`). Tocar abre o módulo.
- O ADR 0045 põe Busca na grade, mas a Busca só existe na web (Ctrl K), então ela fica fora da grade do app. A criança vê Lembretes, Família e Ajustes, como no "Mais".
- Família e Ajustes não têm cor de módulo: o quadrado é o `primary` a 10%.
- As contagens: Saúde, as consultas que ainda vão acontecer ("1 consulta", "Nada marcado"); Documentos, os guardados ("12 guardados", "Nenhum"); Lembretes, os que ainda tocam hoje para o usuário ("3 hoje", "Nada hoje"); Família, quem mora na casa ("4 pessoas", "1 pessoa", "Ninguém"). Ajustes não conta nada.

### Ações no Hoje

- Marcar tarefa como feita (com "Desfazer" por 4 s). A marca é gravada na hora; "Desfazer" desmarca.
- Tocar em qualquer linha abre o item. O aniversário abre a Agenda no dia, e o lembrete avulso, a tela Lembretes. "Ver tudo" de Próximos dias abre a Agenda.
- (+) abre a folha "Adicionar" (`../design/componentes.md`): Evento, Tarefa, Lembrete, Item de compras e Documento. Cada opção abre o formulário novo do módulo.

### Hoje da criança (F4)

- Saudação com o nome ("Oi, Clara!"), cartões "Minha agenda", "Minhas tarefas" e "Lista de compras".
- Letra maior, ícone sempre junto, nada de atrasos em vermelho: "Falta só uma tarefa".

### Atualizar

- No app, o Hoje se atualiza a cada sync, a cada minuto (o que atrasou, o que já tocou) e à meia-noite (troca de dia). Na web, ao abrir, ao voltar para a aba, a cada minuto na conta do relógio e à meia-noite.
- No app, puxar para baixo faz um sync.

## Web — Hoje

- É a tela que abre em `/`. Duas colunas em telas largas: à esquerda Avisos, Agenda, Tarefas de hoje, Próximas tarefas e Remédios de hoje; à direita Administração (admin), Lembretes, Compras e Próximos dias.
- Mesmos cartões e regras.
- Os ícones das linhas dos cartões ganham o quadrado pastel do módulo (Saúde, Documentos, Lembretes e Compras), como na grade do app (ADR 0045).

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nada para hoje | Os cartões sempre à vista, cada um com a sua frase e o seu botão |
| Sem conexão | Faixa neutra no topo, Hoje funciona com os dados locais |
| Primeiro uso, sync ainda trazendo os dados | "Trazendo os dados da casa" com barra de progresso, sem nenhum cartão |
| Arquivo de situação do backup ausente (admin) | No cartão Administração: "Não encontrei a situação do backup. Confira o serviço de backup no servidor." |
| Filtro "Só eu" sem nada meu | Os mesmos cartões com as frases, com o filtro à vista |
| Itens de uma lista não vieram (web) | Compras mostra o que veio; sem nenhuma linha, o cartão some em vez de dizer "Nada para comprar.", e o aviso de erro fica no topo |

## Critérios de aceite

1. **Dado** hoje quinta 10/06/2027, **quando** Bruno abre o Hoje, **então** vê "Levar o lixo reciclável" em Tarefas de hoje e "Tirar a roupa da máquina 20:00" em Lembretes de hoje.
2. **Dado** a CNH da Ana vencendo em 40 dias, **quando** Ana abre o Hoje, **então** o cartão Avisos mostra "Sua CNH vence em 40 dias" com "Ver"; para Bruno não aparece.
3. **Dado** o arquivo de situação do backup com `ok: false`, **quando** Ana (admin) abre o Hoje, **então** vê o cartão Administração com "O backup de hoje falhou"; Bruno (member) não vê o cartão.
4. **Dado** disco de dados em 82%, **quando** Ana abre o Hoje, **então** o cartão Administração mostra "Disco do servidor em 82%".
5. **Dado** Bruno marca o lixo como feito pelo Hoje, **quando** toca "Desfazer" em 4 s, **então** a tarefa volta a aberta.
6. **Dado** a F1 (sem saúde), **quando** qualquer adulto abre o Hoje, **então** não existe cartão de remédios nem de alimentação.
7. **Dado** o filtro "Só eu" de Ana, **quando** abre o Hoje em 11/06/2027, **então** vê "Assinar a agenda escolar" e não vê o evento da natação da Clara.
8. **Dado** um APK mais novo publicado no servidor, **quando** o celular de Ana sincroniza, **então** o cartão Avisos mostra "Tem uma versão nova do app" com "Atualizar". (ADR 0029.)
9. **Dado** hoje quinta 10/06/2027 e nada de Ana para hoje, **quando** ela abre o Hoje em "Só eu", **então** vê Agenda de hoje, Tarefas de hoje, Lembretes de hoje e Compras (com a frase quando não houver linhas), "Assinar a agenda escolar" em Próximas tarefas ("amanhã") e Próximos dias.
10. **Dado** o filtro "Família", **quando** há eventos amanhã e daqui a 8 dias, **então** Próximos dias mostra o de amanhã e não o de daqui a 8.
11. **Dado** o aniversário de Clara em 21/07, **quando** Ana abre o Hoje em 15/07 em "Família", **então** ele é a primeira linha daquele dia em Próximos dias e abre a Agenda em 21/07; em "Só eu", não aparece.
12. **Dado** Bruno em "Só eu", **quando** marca "Levar o lixo reciclável", **então** Tarefas de hoje diz "Tudo feito por hoje." e a próxima ocorrência não aparece em Próximas tarefas.
13. **Dado** um usuário `child`, **quando** abre o Hoje sem nada para hoje, **então** vê as frases e nenhum botão de criar.

## Fora desta fase

- Cartão de alimentação (F3).
- Personalizar a ordem ou esconder cartões.
