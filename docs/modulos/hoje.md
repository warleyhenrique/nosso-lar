# Hoje

- **Fase:** F1 (cartões da casa); cartões de saúde na F2 e de alimentação na F3
- **Decisões:** ADR 0030 (Hoje feito de cartões), 0015 e 0022 (avisos do admin), 0029 (versão nova do app)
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

O Hoje é uma coluna de cartões (`../design/componentes.md`). Cada cartão só aparece quando seu módulo existe na fase e quando tem algo para mostrar; cartão vazio não aparece.

| Ordem | Cartão | Conteúdo | Fase | Quem vê |
|---|---|---|---|---|
| 1 | Avisos | O que precisa de ação: notificações desligadas ou alarme exato negado (app), tarefas atrasadas, documentos vencendo e, a partir da F1.8, versão nova do app | F1 | Todos (cada um os seus) |
| 2 | Administração | Backup falhou, B2 acima de 10 GB, HD sem cópia há 7 dias, disco em 80%, teste de restauração atrasado (`../08-operacao.md`) | F1 | Só admin |
| 3 | Agenda de hoje | Eventos de hoje da família, por hora, com os pontos das pessoas. Aniversários do dia no topo | F1 | Todos |
| 4 | Tarefas de hoje | Tarefas com prazo hoje, agrupadas por pessoa, com caixa de marcar | F1 | Todos |
| 5 | Lembretes de hoje | O que ainda vai tocar hoje para mim, nos dois filtros | F1 | Todos |
| 6 | Compras | Uma linha por lista de compras com itens para pegar ("Mercado: 4 itens"), com atalho | F1 | Todos |
| 7 | Remédios de hoje | Doses de hoje de quem eu cuido, com "Tomei" | F2 | Avisados |
| 8 | Alimentação | Calorias do dia contra a meta | F3 | O próprio |

- Cada cartão mostra no máximo 3 linhas e "Ver tudo", que abre o módulo. Em Tarefas de hoje as 3 linhas são do cartão todo, ordenadas por quem faz, cada uma com o avatar. O cartão Administração mostra todos os seus avisos e não tem "Ver tudo".
- A saudação no topo muda com a hora: "Bom dia, Ana" (das 05:00 às 11:59), "Boa tarde, Ana" (das 12:00 às 17:59) e "Boa noite, Ana" (das 18:00 às 04:59), com a data ("Quinta, 10 de junho"). O dia e a hora são os do fuso da casa.
- Filtro "Só eu / Família" no topo (padrão Família). A escolha fica guardada no aparelho (no navegador, na web). "Só eu" mostra só o que é meu:
  - eventos em que sou participante, direto ou por grupo, e os da família toda (sem participantes, `agenda.md`); o aniversário, só se for o meu;
  - tarefas em que sou **quem faz**, direto ou por grupo;
  - lembretes em que sou avisado.
  Ser responsável por uma criança não põe o que é dela no "Só eu". Compras não muda com o filtro.

### Avisos: cada um os seus

- Notificações desligadas e alarme exato negado são do próprio celular, com os textos e os botões de `lembretes.md`. Aparecem como faixas acima dos cartões, mesmo num dia vazio.
- Tarefas atrasadas seguem o filtro: com "Família", todas as que eu vejo; com "Só eu", as minhas. Aqui entram as de dias anteriores; a de hoje com a hora já passada fica em "Tarefas de hoje", marcada "Atrasada", para não aparecer duas vezes.
- Primeiro os documentos, depois as tarefas. Passando de 3 linhas, "Ver tudo" abre o módulo da primeira que ficou de fora.
- Documentos vencendo são os do cartão "Vencendo" de Documentos (dentro do aviso ou vencidos) **em que sou avisado no lembrete de validade**. O próprio documento aparece como "Sua CNH vence em 40 dias"; o de outra pessoa, como "RG de Clara vence em 20 dias" (como na notificação). O vencido diz "venceu". Lembrete pausado não tira o documento do cartão.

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

### Ações no Hoje

- Marcar tarefa como feita (com "Desfazer" por 4 s). A marca é gravada na hora; "Desfazer" desmarca.
- Tocar em qualquer linha abre o item. O aniversário abre a Agenda no dia, e o lembrete avulso, a tela Lembretes.
- (+) abre a folha "Adicionar" (`../design/componentes.md`): Evento, Tarefa, Lembrete, Item de compras e Documento. Cada opção abre o formulário novo do módulo.

### Hoje da criança (F4)

- Saudação com o nome ("Oi, Clara!"), cartões "Minha agenda", "Minhas tarefas" e "Lista de compras".
- Letra maior, ícone sempre junto, nada de atrasos em vermelho: "Falta só uma tarefa".

### Atualizar

- No app, o Hoje se atualiza a cada sync, a cada minuto (o que atrasou, o que já tocou) e à meia-noite (troca de dia). Na web, ao abrir, ao voltar para a aba, a cada minuto na conta do relógio e à meia-noite.
- No app, puxar para baixo faz um sync.

## Web — Hoje

- É a tela que abre em `/`. Duas colunas em telas largas: à esquerda Avisos, Agenda e Tarefas; à direita Lembretes, Compras e, para admin, Administração.
- Mesmos cartões e regras.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhum cartão com conteúdo | "Nada para hoje. Aproveite a tarde. O que entrar na agenda aparece aqui." + "Novo evento" (a frase muda com a hora: manhã, tarde, noite) |
| Sem conexão | Faixa neutra no topo, Hoje funciona com os dados locais |
| Primeiro uso, sync ainda trazendo os dados | "Trazendo os dados da casa" com barra de progresso |
| Arquivo de situação do backup ausente (admin) | No cartão Administração: "Não encontrei a situação do backup. Confira o serviço de backup no servidor." |
| Filtro "Só eu" sem nada meu | O mesmo "Nada para hoje", com o filtro à vista |

## Critérios de aceite

1. **Dado** hoje quinta 10/06/2027, **quando** Bruno abre o Hoje, **então** vê "Levar o lixo reciclável" em Tarefas de hoje e "Tirar a roupa da máquina 20:00" em Lembretes de hoje.
2. **Dado** a CNH da Ana vencendo em 40 dias, **quando** Ana abre o Hoje, **então** o cartão Avisos mostra "Sua CNH vence em 40 dias" com "Ver"; para Bruno não aparece.
3. **Dado** o arquivo de situação do backup com `ok: false`, **quando** Ana (admin) abre o Hoje, **então** vê o cartão Administração com "O backup de hoje falhou"; Bruno (member) não vê o cartão.
4. **Dado** disco de dados em 82%, **quando** Ana abre o Hoje, **então** o cartão Administração mostra "Disco do servidor em 82%".
5. **Dado** Bruno marca o lixo como feito pelo Hoje, **quando** toca "Desfazer" em 4 s, **então** a tarefa volta a aberta.
6. **Dado** a F1 (sem saúde), **quando** qualquer adulto abre o Hoje, **então** não existe cartão de remédios nem de alimentação.
7. **Dado** o filtro "Só eu" de Ana, **quando** abre o Hoje em 11/06/2027, **então** vê "Assinar a agenda escolar" e não vê o evento da natação da Clara.
8. **Dado** um APK mais novo publicado no servidor, **quando** o celular de Ana sincroniza, **então** o cartão Avisos mostra "Tem uma versão nova do app" com "Atualizar". (Verificado na F1.8, junto com a atualização pelo servidor, ADR 0029.)

## Fora desta fase

- Cartões de remédios (F2) e alimentação (F3).
- Personalizar a ordem ou esconder cartões.
