# Lembretes e alarmes

Como um lembrete nasce, em quais celulares toca, como o "Tomei" ou o "Feito" chega aos outros e o que acontece sem rede.

Decisões por trás: ADR 0008, 0009, 0010, 0026. Modelo em `03-modelo-de-dados.md` (`reminder`, `reminder_ack`).

## Regras de base

1. **O alarme é sempre local.** Cada celular agenda os alarmes dos lembretes em que o seu usuário é avisado. Toca sem rede, sem VPN e sem servidor.
2. **O push só acorda.** O ntfy avisa que algo mudou (um lembrete novo, um "Tomei" de outra pessoa). Nunca carrega o conteúdo. Nenhum aviso depende só dele.
3. **Sem canais de fora.** Sem e-mail, SMS, WhatsApp nem push do Google.
4. **Melhor tocar a mais.** Na dúvida (sem rede, sem saber se alguém já deu o remédio), o alarme toca.

## De onde vem um lembrete

| Origem (`origin`) | Quem cria | Exemplo |
|---|---|---|
| `manual` | A pessoa, na tela Lembretes | "Pagar a escola dia 5" |
| `event` | O app, quando o evento tem "avisar antes" | 30 min antes da reunião de pais |
| `task` | O app, quando a tarefa tem prazo e "avisar" | Às 18:00 do dia de levar o lixo |
| `expiry` | A **API**, quando muda uma validade | "O RG de Clara vence em 30 dias" |
| `medication` | O app, a partir dos horários de um remédio (F2) | Antibiótico de Davi às 08:00, 14:00, 20:00 |

Lembretes `event`, `task` e `medication` são criados junto com o item de origem (no app ou na web) e sincronizam como qualquer dado. Eles não guardam hora: o horário sai do item na hora de calcular (`03-modelo-de-dados.md`), então um "Só este" cancelado não toca, o movido toca na hora nova e a ocorrência de tarefa já feita ou pulada não toca. Apagar o item apaga o lembrete.

Lembretes `expiry` são só da API, porque dependem de uma regra comum a todos (ADR 0010):

- Quando um documento (na F2, também receita e vacina) ganha validade, a API cria o lembrete dele: um por item, sem dono (`created_by` nulo), com `origin = expiry` e o item em `linked_kind` e `linked_id`.
- **Vacina** (ADR 0042): um aviso por dose de vacina pendente de hoje em diante, `linked_kind = vaccination`. Toca **uma vez**, às 09:00 da data prevista, sem "N dias antes" e sem repetição. Avisados: o usuário adulto da pessoa; senão os responsáveis; sem ninguém, não há aviso. Registrada a aplicação, o aviso é apagado. Quem foi tirado dos avisados continua de fora até os responsáveis mudarem.
- Como os outros de origem, ele não guarda hora. O celular e o site calculam: às 09:00, N dias antes de `expires_on`, e de novo às 09:00 do próprio dia. A conta é em datas, no fuso do lembrete. Mudar a validade ou a antecedência muda o toque na hora, mesmo sem rede.
- N vem do documento (`notice_days`) ou, se vazio, do tipo: 60 dias para passaporte e CNH, 30 para os outros.
- Avisados, na criação, pessoa por pessoa: o usuário dela, se for adulto com acesso; senão os usuários dos responsáveis; se não houver nenhum, quem gravou o documento. Num documento de várias pessoas, vai a união deles, sem repetir (ADR 0010, estendido na F1.6c). `subject_person_id` é a primeira pessoa do documento. Depois eles podem ser mudados no lembrete, e só se refazem se mudar a lista de pessoas ou a primeira. Apagar uma pessoa de um documento dividido refaz o aviso para as que sobraram.
- Sem validade, ou validade apagada: o lembrete fica sem toque nenhum. `active` continua sendo só a pausa de quem usa.
- No lembrete de validade, os clientes mudam só os avisados e a pausa. Criar e apagar é só da API: apagar o documento apaga o lembrete.
- Documento salvo já dentro do prazo do aviso não toca na hora (vale a regra das 2 h abaixo): ele aparece em "Vencendo", e o aviso toca no dia do vencimento.
- Documento criado sem rede só ganha o lembrete no primeiro sync.

## Quem é avisado

- Todo lembrete tem uma pessoa **sobre quem** (`subject_person_id`, opcional) e uma lista de **avisados** (`recipient_user_ids`, pelo menos um).
- Padrão ao criar:

| Caso | Avisados padrão |
|---|---|
| Lembrete manual | Quem criou |
| Evento | Quem criou e os participantes com usuário. Sem participantes (a família toda), só quem criou |
| Tarefa de uma pessoa | Quem criou e quem faz. Se quem faz não tem usuário, os responsáveis |
| Tarefa de um grupo | Quem criou e os usuários do grupo; por quem não tem usuário, os responsáveis |
| Remédio de criança | Os responsáveis (e a criança, quando tiver login, na F4) |
| Remédio de adulto | O próprio |
| Validade | O próprio adulto, ou os responsáveis da criança |

- Os avisados podem ser mudados no lembrete. Só entra quem pode ver o item de origem (`02-permissoes.md`). A API recusa um avisado sem permissão. Se o item mudar depois (a tarefa passa para outra pessoa), o celular e o site ignoram o lembrete cujo item não têm.
- Lembrete de saúde de um adulto não pode ter outro adulto como avisado (ADR 0019), até existir o compartilhamento entre adultos.

## Como o celular agenda

- O app mantém uma tabela local de alarmes agendados: lembrete, instante da ocorrência e hora em que toca. Sem a permissão de notificação, o que venceu continua por tocar e aparece quando ela for dada, dentro das 2 h.
- Agenda com `AlarmManager.setExactAndAllowWhileIdle`, com a permissão `USE_EXACT_ALARM` (o app é de lembretes e alarmes, o que a regra do Android permite).
- Um alarme por instante: o que vence junto toca junto.
- Mantém agendadas as ocorrências das próximas **48 h**. Um trabalho do WorkManager a cada 6 h (e todo sync que muda lembretes) completa a janela.
- No `BOOT_COMPLETED`, na troca de fuso e na troca de hora do sistema, reagenda tudo.
- O fuso padrão é `America/Sao_Paulo`. O lembrete manual repetido toca na hora local do celular: "às 08:00" toca às 08:00 do lugar, inclusive em viagem. O manual de uma vez e os de evento e tarefa tocam no instante certo, em qualquer lugar. A chave da ocorrência (`occurrence_at`) é sempre calculada no fuso do lembrete, para o "Feito" de um valer no outro.
- Celular desligado na hora: ao voltar, toca uma vez se passaram menos de 2 h; depois disso, só aparece na lista.
- Depois de reiniciar, nada toca até o primeiro desbloqueio do celular, porque o banco só abre depois dele.
- Desconectar o celular apaga as notificações, e o que estava agendado deixa de tocar.
- Aniversários (`modulos/agenda.md`): o celular calcula, sem lembrete gravado; a notificação não tem ações.
- Repetição: mesmo formato do evento (ADR 0009), calculada no celular.

### O que toca

| Tipo | Canal da notificação | Som | Tela cheia |
|---|---|---|---|
| Dose de remédio | "Remédios" (prioridade alta) | Alarme, até tocar "Tomei" ou "Adiar" | Sim, com o celular travado |
| Outros lembretes | "Lembretes" (prioridade padrão) | Som curto, uma vez | Não |
| Aviso de validade | "Avisos" (prioridade baixa) | Sem som | Não |

O canal "Lembretes" existe desde a F1.5, "Avisos" desde a F1.6 e "Remédios" vem na F2. As três categorias ficam como canais separados no Android, para que a pessoa possa ajustar no sistema. O app avisa em Ajustes se o canal "Remédios" estiver mudo ou se a permissão de notificação estiver negada.

### Ações na notificação

| Ação | Onde | O que grava |
|---|---|---|
| **Tomei** | Dose | Um `dose` `taken` com a hora real (`at`) e `reminder_ack` `done` |
| **Feito** | Lembrete comum | `reminder_ack` `done` (e conclui a tarefa, se a origem for tarefa) |
| **Adiar 10 min** | Dose e lembrete comum | Nada sincroniza. Só agenda de novo neste celular |
| **Dispensar** | Lembrete comum | `reminder_ack` `dismissed`, só para este usuário |

"Tomei" e "Feito" funcionam com o app travado (`06-seguranca.md`). Gravam no Room e pedem um sync.

## Dose de remédio (F2)

O caso que mais importa: criança doente, dois responsáveis, remédio de 6 em 6 horas.

1. Na hora da dose, o alarme toca em **todos os avisados**.
2. O primeiro que tocar "Tomei" grava a dose (e a marca `done` daquela ocorrência). O celular dele sincroniza na hora.
3. A API recebe, numera e manda push aos celulares dos outros avisados.
4. Os outros celulares acordam, puxam a mudança, veem o `done` para aquela ocorrência e **cancelam o alarme e a notificação**. A notificação vira "Tomado às 08:12 · Ana" por 1 h e some.
5. Se ninguém tocar "Tomei" em **30 minutos** (`followup_minutes`), toca de novo em todos, com o texto "[nome] ainda não tomou o remédio das 08:00".
6. Depois do reforço, a dose fica como **esquecida** no Hoje e na tela do remédio (estado de erro, ícone e texto), até alguém marcar "Tomei" (com a hora real) ou "Não tomou".

Sem rede, o passo 4 não acontece: o reforço toca mesmo que alguém já tenha dado o remédio. É o comportamento esperado ("melhor tocar a mais"). A tela do reforço mostra "Sem conexão: talvez alguém já tenha dado. Confira antes." quando o último sync falhou ou o último bom tem mais de 15 minutos.

O reforço é um segundo toque da mesma ocorrência: a chave (`occurrence_at`) é a mesma, e um "Tomei" ou "Não tomou" fecha os dois. Uma ocorrência está fechada se há marca `done` **ou** dose `taken` ou `skipped` naquela chave.

A casa grava `missed` 30 minutos depois do horário sem registro, uma vez só, e avisa por push quem vê a saúde da pessoa.

Dois "Tomei" para a mesma dose: os dois `dose` ficam registrados. A tela mostra o primeiro, e o histórico mostra os dois, para que se perceba se o remédio foi dado duas vezes.

## Febre: medir a cada X minutos (F2.6)

Alarme com `origin = fever`, no canal "Remédios", para os mesmos avisados das doses. Diferente da dose, o horário não é fixo: o próximo toque é `última medição + intervalo` do episódio.

1. Ao abrir o episódio e a cada medição registrada, cada celular agenda o próximo alarme a partir da última medição que conhece.
2. Quando um avisado registra uma medição, o push acorda os outros celulares, que cancelam o alarme atual e reagendam.
3. Sem registro, toca de novo a cada 10 minutos, até alguém registrar, adiar ou encerrar. "Adiar 10 min" é local.
4. Encerrar o episódio cancela os alarmes em todos os celulares.

"Registrar" abre a medição e pede o PIN. Sem rede, pode tocar a mais, com o aviso de talvez já ter sido medido. Detalhes em `modulos/saude.md`.

"Se precisar" (`as_needed`): remédio sem horário fixo não gera toque (o lembrete dele existe, sem ocorrências). Registrar uma dose mostra quando foi a última e o intervalo mínimo, se houver.

## O que chega aos outros celulares

| Acontecimento | Push | O que o outro celular faz |
|---|---|---|
| Lembrete criado ou mudado para mim | Sim | Sync, agenda o alarme |
| Fui tirado dos avisados | Sim | Sync, cancela os alarmes |
| Alguém marcou `done` | Sim | Sync, cancela alarme e notificação daquela ocorrência |
| Alguém dispensou | Não | Nada; dispensar é pessoal |

Se o push não chega (VPN desligada, ntfy fora), o sync periódico de 15 min ou a próxima abertura do app corrigem.

## Tela Lembretes

- Lista do que vai tocar, por dia: hoje, amanhã, próximos 7 dias. Cada linha com hora, título, sobre quem e quem é avisado.
- Filtro "só os meus" e "todos que posso ver".
- Criar lembrete manual: título, sobre quem, quando (uma vez ou repetido), avisados.
- Lembretes de origem (`event`, `task`, `expiry`, `medication`) mostram de onde vieram e se editam no item de origem.

## Casos de teste

1. Alarme de dose toca com o celular em modo avião e travado.
2. Celular reiniciado: os alarmes das próximas 48 h voltam.
3. Ana toca "Tomei"; o alarme de Bruno para em até 10 s com os dois na VPN.
4. Ninguém toca "Tomei": reforço aos 30 min nos dois celulares.
5. Bruno sem rede: o reforço toca nele mesmo depois do "Tomei" da Ana.
6. Mudar o horário do evento muda o lembrete de "30 min antes".
7. Mudar a validade do RG de Clara muda a data do aviso de validade, que avisa os responsáveis.
8. Viagem para outro fuso: o lembrete das 08:00 toca às 08:00 locais.
9. Canal "Remédios" mudo no Android: aviso em Ajustes.
10. Notificação de remédio de adulto na tela de bloqueio não mostra o nome do remédio.
