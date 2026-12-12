# Modelo de dados

Status: v1.0 (04/12/2026). Base: glossário, ADRs 0002, 0009, 0011, 0012, 0014, 0018, 0019, 0027, 0040.

Entidades, campos e relações. Nomes de tabela e coluna em inglês, como no glossário. As entidades da fase 2 e 3 estão no fim, em menos detalhe: são revistas quando a fase anterior estiver em uso.

## Convenções

### Colunas comuns a toda entidade sincronizada

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | UUID v7 | Gerado por quem cria (celular ou API). Nunca muda |
| `created_at` | instante UTC | Quando foi criado |
| `created_by` | id de usuário | Quem criou. Nulo só na pessoa do primeiro admin, criada antes de existir usuário |
| `updated_at` | instante UTC | Última alteração aceita pelo servidor. Só informativo |
| `deleted_at` | instante UTC, nulo | Exclusão lógica. Ao apagar, o servidor limpa os outros campos e apaga os arquivos (ADR 0028) |
| `deleted_by` | id de usuário, nulo | Quem apagou (`06-seguranca.md`) |
| `versions` | mapa campo → número | Só no servidor e no banco local: o número do registro de mudanças que gravou cada campo por último (ADR 0012) |

### Tipos

| Tipo | Como guardar |
|---|---|
| Instante | `timestamptz` no Postgres, epoch em milissegundos UTC no Room |
| Data sem hora (nascimento, validade, evento de dia todo) | `date` / texto `AAAA-MM-DD`. Nunca converter para instante |
| Fuso | Toda regra de horário usa `America/Sao_Paulo`, guardado no evento ou lembrete que repete. A repetição é calculada com a base oficial de fusos (tzdb) |
| Lista de ids | Array de UUID. Conta como um campo só para conflito |
| Texto livre | `text`, sem limite no banco; limite de tela definido em cada módulo |

### Tipos de registro

| Tipo | Entidades | Sync |
|---|---|---|
| Editável | quase todas | Conflito por campo |
| Só acréscimo | `dose`, `task_completion`, `reminder_ack`, `measurement` | Nunca editado; só criado (e apagado por quem pode) |
| Só servidor | `change_log`, `web_session`, `device_token`, `blob`, `access_log` | Não vai para o celular |
| Calculado | aniversário, ocorrências de repetição, aviso de validade | Não é gravado; calculado no cliente e na API (as ocorrências de repetição e os aniversários, só no cliente) |

## Diagrama (fase 0 e 1)

```
person ─┬─< group (member_person_ids)
        ├── user ──< device
        ├─< user (guardian_user_ids)
        ├─< document >── document_type
        │       └─< attachment >── blob
        ├─< event (participants) ──< event_exception
        ├─< task (assignee) ──< task_completion
        └─< reminder (subject) ──< reminder_ack
list ──< list_item
     └─< list_favorite
tag  (usado por event.tag_ids e task.tag_ids)
```

## Família e acesso

### `person`

| Campo | Tipo | Obrig. | Notas |
|---|---|---|---|
| `name` | texto | sim | Nome completo |
| `nickname` | texto | não | Como a família chama. Usado nas telas quando existe |
| `birth_date` | data | não | Gera o aniversário |
| `kinship` | texto | não | Livre: "mãe", "avó materna", "padrinho" |
| `photo_sha256` | texto | não | Foto de perfil (ADR 0037): o hash do blob. Quadrada, até 512 px, sem metadados |
| `phone` | texto | não | Telefone (ADR 0014) |
| `lives_here` | booleano | sim | Mora na casa. Padrão: sim |
| `color` | texto | não | Nome do token da cor da pessoa (`person.1` a `person.5`, `design/tokens.md`) |
| `notes` | texto | não | |
| `guardian_user_ids` | ids de usuário | não | Responsáveis: usuários adultos ativos que respondem pela pessoa, nunca ela mesma. Só o admin grava. Usados nos avisados padrão de lembretes (fase 1) e na regra da saúde (fase 2). A criança não recebe |

Limites de tela: nome 120 caracteres, apelido e parentesco 60, telefone 40, notas 4000. A API recusa como `invalid` texto com o caractere nulo e nascimento com ano que não comece em 1 ou 2.

### `group`

`name` (até 60 caracteres, não precisa ser único), `color` (`person.1` a `person.5`) e `member_person_ids`. Uma pessoa pode estar em vários grupos. Grupo não dá permissão (ADR 0013). A lista conta como um campo só no conflito: se dois celulares sem rede mudarem os membros, vale a última. Apagar uma pessoa a tira de todos os grupos.

### `user` (só servidor, com cópia parcial no celular)

| Campo | Tipo | Notas |
|---|---|---|
| `person_id` | id, único | Todo usuário é uma pessoa |
| `login` | texto, único | Nome de usuário, minúsculas |
| `password_hash` | texto | Argon2id. Nunca sai do servidor |
| `role` | `admin` \| `member` \| `child` | |
| `active` | booleano | Desativado não entra e perde os celulares |
| `must_change_password` | booleano | Com senha temporária: no primeiro admin e depois de uma redefinição |

O celular recebe uma cópia só de leitura. O do admin recebe `id`, `person_id`, `login`, `role` e `active`; os outros, só `id`, `person_id` e `active`, o bastante para mostrar o nome de um responsável.

### `device` (só servidor)

`id`, `user_id`, `name` ("Celular de Ana", 1 a 60 caracteres), `paired_at`, `last_seen_at` (no máximo uma vez por hora), `app_version`, `push_endpoint`, `push_key` e `push_auth` (endereço de push e as chaves para cifrar, entregues pelo distribuidor; os três juntos ou nenhum, apagados ao desconectar), `revoked_at`. O token do celular fica em `device_token`, guardado só como hash.

## Documentos e arquivos

### `document_type`

`name` (1 a 40 caracteres, único sem acento nem caixa), `notice_days` (1 a 365, antecedência padrão do aviso de validade), `builtin` (vem na carga inicial e não se apaga nem se renomeia; só a casa grava). Carga inicial: RG, CPF, CNH (60), Passaporte (60), Certidão de nascimento, Título de eleitor, Carteirinha do plano de saúde, Outro. Os não indicados usam 30.

### `document`

| Campo | Tipo | Obrig. | Notas |
|---|---|---|---|
| `person_ids` | lista de ids | sim, ≥ 1 | De quem é, sem repetir. A primeira é a do aviso de validade (assunto do lembrete) |
| `person_id` | id | não | Sem uso desde a F1.6c (guardava uma pessoa só); sai numa fatia própria, quando o app mínimo passar do 250. A casa ainda o aceita do app 250 (vira `[person_id]`) e o devolve no sync como a primeira de `person_ids` |
| `type_id` | id | sim | |
| `title` | texto | não | Até 80 caracteres. Se vazio, a tela mostra o nome do tipo |
| `number` | texto | não | Até 60 caracteres |
| `issued_on` | data | não | |
| `expires_on` | data | não | Gera o aviso de validade |
| `notice_days` | inteiro | não | 1 a 365. Sobrepõe o do tipo |
| `notes` | texto | não | Até 2.000 caracteres |

- Se o tipo escolhido foi apagado enquanto a mudança esperava (ou, vindo do celular, nunca chegou à casa porque o nome já existia), a casa troca para "Outro" em vez de recusar, para o documento não se perder.
- O lembrete de validade nunca fica sem avisado: apagado o único, os avisados são refeitos.
- Apagar o documento apaga os anexos e o lembrete de validade dele. Apagar uma pessoa a tira da lista dos documentos que divide com outras (o aviso passa à primeira que sobrou); só apaga o documento em que ela era a única.

### `blob` (só servidor)

O arquivo em si. `sha256` (chave e nome no disco), `mime`, `size`, `width`, `height`, `has_metadata`, `thumb_sha256` (só de anexo), `created_at`, `created_by`. O conteúdo não muda. Aceita PDF, JPG e PNG até 20 MB (ADR 0018); no PDF, `width` e `height` ficam nulos.

A miniatura é um arquivo no mesmo depósito, sem linha em `blob`: é gerada no primeiro pedido, guardada em `thumb_sha256` e sai junto com o blob dela. A foto de perfil não ganha miniatura (ADR 0037).

Blob sem referência viva (a foto de uma pessoa, ou o arquivo atual ou a versão anterior de um `attachment`) sai do disco: na hora em que deixa de ser referenciado, ou depois de 24 h se nunca foi.

### `attachment`

Liga um blob a um item.

| Campo | Tipo | Notas |
|---|---|---|
| `owner_kind`, `owner_id` | texto, id | `document` na F1; `appointment`, `exam`, `vaccination` e `medication` na F2. Não mudam |
| `blob_id` | texto | O hash do arquivo atual. Trocar o valor é "Trocar arquivo" |
| `name` | texto | 1 a 120 caracteres. O nome do arquivo escolhido; na câmera, "Foto de DD/MM/AAAA" |
| `position` | inteiro | Ordem dentro do item. Sem valor, a casa põe no fim |
| `mime`, `size` | texto, inteiro | Só a casa grava, a partir do blob |
| `previous_blob_id` | texto | A versão anterior, só uma. Só a casa grava; o cliente só manda `null`, para apagá-la |
| `replaced_at` | instante | Quando a troca foi aceita. Só a casa grava |

- Ao chegar um `blob_id` diferente, a casa guarda o atual em `previous_blob_id` e descarta a anterior antiga.
- Apagar o anexo apaga as marcas de manter offline dele. A marca de exclusão guarda só `owner_kind` e `owner_id`, para uma abertura feita antes ainda entrar no histórico do documento.
- Do celular, apagar a versão anterior é recusado se ela mudou depois do que ele viu, mesmo por uma troca dele.

### `keep_offline`

`attachment_id`, `user_id` (ADR 0040). Uma marca viva por usuário e anexo; a segunda é recusada como `invalid`. Nenhum dos dois campos muda. A marca de exclusão guarda `user_id`, para chegar só aos celulares dessa pessoa.

No celular, o estado de cada anexo (`not_downloaded`, `downloaded`, `keep_offline`) é calculado da marca e dos arquivos que ele tem.

## Agenda

### `tag`

`name` (1 a 30 caracteres, minúsculas, único sem acento nem caixa), `color`, `builtin` (só a casa grava; as criadas pela família vão com `false`). Carga inicial: "escola", "saúde", "casa", "trabalho". "saúde" e "escola" não se apagam nem se renomeiam. Apagar uma etiqueta a tira de `task.tag_ids` e `event.tag_ids`.

`color` é o nome de um token pastel (`design/tokens.md`): escola `pastel-peach`, saúde `pastel-lavender`, casa `pastel-sage`, trabalho `pastel-sky`. A F1.3 trouxe a entidade e as quatro de fábrica; criar, mudar e apagar etiqueta é da F1.4a.

### `event`

| Campo | Tipo | Obrig. | Notas |
|---|---|---|---|
| `title` | texto | sim | |
| `all_day` | booleano | sim | |
| `starts_at`, `ends_at` | instante | se não for dia todo | |
| `start_date`, `end_date` | data | se for dia todo | `end_date` inclusivo |
| `timezone` | texto | sim | Padrão `America/Sao_Paulo` |
| `location` | texto | não | |
| `notes` | texto | não | |
| `participant_ids` | ids de pessoa | não | Vazio = a família toda |
| `group_ids` | ids de grupo | não | Atalho para atribuir a um grupo |
| `tag_ids` | ids de etiqueta | não | |
| `recurrence` | objeto | não | Ver abaixo |
| `health_person_id` | id de pessoa | não | Preenchido = evento de saúde dessa pessoa; liga o mascaramento (`02-permissoes.md`). Fase 2 |
| `source_kind`, `source_id` | texto, id | não | Quando o evento nasce de outro item (consulta, exame, vacina). Fase 2 |

- As colunas da fase 2 (`health_person_id`, `source_kind`, `source_id`) só são criadas na F2.
- Início e fim vão juntos: com horário, `starts_at` e `ends_at` (fim depois do início) e as datas nulas; dia todo, o contrário (`end_date` não antes de `start_date`). Ao trocar `all_day`, a casa anula o outro par.
- A base da repetição é `start_date`, ou a data de `starts_at` no fuso do evento. A cada data, vale a mesma hora local e a mesma duração.
- Participante, grupo ou etiqueta que não existe sai da lista, e o resto é aceito. Apagar a única pessoa do evento apaga o evento.
- Apagar o evento apaga as exceções dele.

### Repetição (`recurrence`)

```json
{ "freq": "weekly", "interval": 1, "byweekday": ["mo","we"], "until": "2027-06-30", "count": null }
```

- `freq`: `daily`, `weekly`, `monthly` (mesmo dia do mês; dia 31 cai no último dia), `yearly`.
- `interval`: a cada N.
- `byweekday`: só em `weekly`.
- `until` (data) ou `count`, ou nenhum.
- Limites: `interval` de 1 a 99, `count` de 1 a 999. Regra com `byweekday` fora da semanal, com `until` e `count` juntos, ou com `until` antes da data base, é recusada.

Contas só com datas, iguais para tarefa e evento (F1.3b e F1.4):

- semanal com `interval` maior que 1 conta semanas começando na segunda, a partir da semana da data base;
- `byweekday` vazio vale o dia da semana da data base;
- a data base só é ocorrência se bater com a regra;
- `until` é inclusivo; `count` conta a partir da primeira ocorrência;
- no mensal, o dia 31 cai no último dia dos meses curtos, sem arrastar para os seguintes;
- no anual, 29/02 cai em 28/02 nos anos não bissextos.

### `event_exception`

`event_id`, `occurrence_date` (a data original), `cancelled`, e os campos sobrepostos (`title`, `starts_at`, `ends_at`, `start_date`, `end_date`, `location`, `notes`) quando mudados em "Só este". Sobreposição nula quer dizer "como na série".

- O evento precisa existir e ter repetição. `event_id` e `occurrence_date` não mudam.
- Há no máximo uma exceção viva por evento e data; a segunda é recusada como `invalid`.

"Este e os próximos" encerra a série original no dia anterior (`until`) e cria um evento novo (`modulos/agenda.md`).

### Aniversário

Calculado de `person.birth_date`. Não é gravado. Aparece na agenda como evento de dia todo com a idade que a pessoa faz. Nascido em 29/02 aparece em 28/02 nos anos não bissextos.

## Listas

### `list`

`name`, `kind` (`shopping` \| `other`), `icon`, `position`, `archived`. A criança só vê listas `shopping` (`02-permissoes.md`).

### `list_item`

| Campo | Tipo | Notas |
|---|---|---|
| `list_id` | id | |
| `text` | texto | "Leite" |
| `quantity` | texto | Sai com o ADR 0045: a migração junta o valor ao fim de `text` ("Leite 2") e a coluna deixa de ser usada |
| `checked` | booleano | |
| `checked_by`, `checked_at` | id de usuário, instante | Preenchidos pela casa ao marcar; nulos ao desmarcar |
| `requested_by_person_id` | id | Pedido de criança. A casa preenche quando quem cria é criança, e limpa se a pessoa for apagada |
| `position` | número | Ordem manual |

No servidor há também `text_key`: o texto sem acento, caixa e espaços repetidos, para comparar. Não sincroniza.

### `list_favorite`

`list_id`, `text`, `use_count` (a `quantity` sai como em `list_item`, ADR 0045). Ao marcar um item, a casa soma em `use_count` do favorito com o mesmo texto, se existir (ADR 0038). Favoritos aparecem em "sempre compramos", por uso.

## Tarefas

### `task`

| Campo | Tipo | Obrig. | Notas |
|---|---|---|---|
| `title` | texto | sim | |
| `notes` | texto | não | |
| `assignee_person_id` | id | não | Quem faz, quando é uma pessoa |
| `assignee_group_id` | id | não | Quem faz, quando é um grupo. Nunca junto com pessoa |
| `due_date` | data | não | Prazo |
| `due_time` | hora | não | Só com `due_date` |
| `tag_ids` | ids | não | |
| `recurrence` | objeto | não | Mesmo formato do evento. Base: `due_date` |
| `done_at`, `done_by` | instante, id | não | Para tarefa sem repetição. Preenchidos pela casa |
| `source_kind`, `source_id` | `vaccination` \| `exam`, id | não | Aviso de origem (F2.5). Em par, só na criação; sem o item, ou sem quem grava ver a saúde da pessoa, a casa grava nulo. A casa guarda também de quem é a saúde, que não sincroniza |

- **Quem faz** vai sempre em par: quem muda manda os dois campos, um deles nulo. Se chegar só um, a casa anula o outro. A linha com os dois é recusada.
- `due_time` só existe com `due_date`, e `recurrence` exige `due_date`. Anular o prazo anula a hora e a repetição.
- `done_at`: o cliente manda um instante para marcar e `null` para desmarcar; a casa grava a hora dela e o usuário. Com `recurrence`, um instante é recusado, e pôr a repetição limpa `done_at` e `done_by`.
- `recurrence` é um campo só para conflito, como as listas de ids: fica o objeto inteiro que chegou por último.
- Etiqueta que não existe sai de `tag_ids`, e o resto é aceito.
- Apagar uma pessoa apaga as tarefas dela (`modulos/familia-e-pessoas.md`). Apagar um grupo deixa as tarefas dele sem dono. Se quem faz foi apagado enquanto a mudança esperava (mesmo numa tarefa criada sem rede), a mudança entra e a tarefa fica sem dono.
- Limites de tela: título 120 caracteres, notas 4000.

### `task_completion` (só acréscimo)

Para tarefa com repetição (F1.3b): `task_id`, `occurrence_date`, `done_by`, `done_at`, `skipped` (booleano, para "Pular esta"). Desmarcar apaga o registro. `done_by` e `done_at` quem preenche é a casa. Há no máximo uma conclusão viva por tarefa e data.

- A casa não confere se a data é uma ocorrência da regra: a ocorrência aberta ignora datas que não são (`modulos/tarefas.md`). Ao criar, confere que a tarefa existe (apagada, a recusa é `deleted`), tem repetição e não tem conclusão viva naquela data.
- Tirar a repetição não apaga as conclusões; elas ainda podem ser desmarcadas no mesmo dia.
- Apagar a tarefa apaga as conclusões dela. A conclusão apagada guarda só `task_id` e a data (ADR 0028).

## Lembretes

### `reminder`

| Campo | Tipo | Obrig. | Notas |
|---|---|---|---|
| `title` | texto | no `manual` | Nulo nos de origem: o título é o do item |
| `subject_person_id` | id | não | Sobre quem |
| `recipient_user_ids` | ids de usuário | sim, ≥ 1 | Avisados (ADR 0008) |
| `origin` | `manual` \| `event` \| `task` \| `expiry` \| `medication` \| `fever` | sim | Não muda. `expiry` desde a F1.6; `medication` na F2.4; `fever` na F2.6 |
| `linked_kind`, `linked_id` | `event` \| `task` \| `document`, id | nos de origem | O item de origem. Não mudam |
| `fires_at` | instante | manual de uma vez | |
| `time_of_day`, `start_date`, `recurrence` | hora, data, objeto | manual repetido | Os três juntos. `start_date` é a data de onde a regra conta; `recurrence` tem o formato do evento |
| `lead_minutes` | inteiro | de evento e tarefa | Antecedência em relação à âncora do item (abaixo) |
| `timezone` | texto | sim | `America/Sao_Paulo` na F1 |
| `active` | booleano | sim | Falso = pausado |

- **Os de origem não guardam hora.** As ocorrências saem do item (evento com as exceções, tarefa com as conclusões). Mudar o item muda o toque sem regravar o lembrete.
- **Âncora:** o início da ocorrência do evento; no evento de dia todo, 00:00 da data no fuso dele; na tarefa, o prazo na hora dele, ou às 09:00 se não tiver hora. Toca em âncora menos `lead_minutes`. Evento de dia todo: no dia às 08:00 é `-480`, e 1 dia antes às 18:00 é `360`.
- Antecedências válidas: evento com horário `0, 10, 30, 60, 1440, 2880`; de dia todo `-480, 360`; tarefa `0, 1440`. Se o evento passou de um tipo para o outro e o lembrete ficou com um valor do outro, os clientes usam: no de dia todo, menos de 1440 vira `-480` e o resto `360`; no com horário, `-480` vira `0` e `360` vira `1440`.
- **Forma:** quem manda `fires_at` anula os três campos da repetição, e quem manda `recurrence` anula `fires_at`. A casa recusa a linha que não fecha.
- **Um lembrete por item e por quem criou.** Cada adulto pode ter o seu aviso de um evento ou tarefa, porque só vê os que criou ou em que é avisado. O `created_by` sai na resposta e no pull, só para leitura: é como o cliente acha o dele.
- Avisado que não existe mais sai da lista; sem nenhum, a mudança é recusada. Avisado novo precisa ser usuário ativo e poder ver o item.
- Apagar o evento, a tarefa ou a pessoa de "sobre quem" apaga o lembrete e as marcas dele. Apagar uma pessoa a tira também dos avisados, e o lembrete que fica sem avisado é apagado.
- `followup_minutes` (reforço de dose) entra na F2.4: 30 no lembrete de remédio, gravado pela casa; nulo nos outros. Há um lembrete `medication` por remédio, com `id` UUIDv5 de `medication_reminder:<medication_id>` e `linked_kind = medication`. Não se pausa, o fuso é o da casa, e os avisados ficam vazios só quando ninguém mais responde pela pessoa.
- No celular há ainda `scheduled_alarm`, só local: o que foi agendado ou já tocou.

Lembretes `expiry` são criados pela API quando um documento ganha validade, um por documento, sem `created_by` e sem `lead_minutes`: a hora sai da validade e da antecedência. Detalhes em `07-lembretes.md`.

### `reminder_ack` (só acréscimo)

`reminder_id`, `occurrence_at` (o instante daquela ocorrência, calculado no fuso do lembrete, igual na web e no app), `user_id`, `action` (`done` \| `dismissed`), `at`. `user_id` e `at` quem preenche é a casa. Um `done` de qualquer avisado encerra a ocorrência em todos os celulares.

## Só no servidor

| Tabela | Para quê |
|---|---|
| `change_log` | `seq` (bigint, sequência), `entity`, `entity_id`, `op`, `fields` (só os nomes dos campos mudados), `user_id` (nulo no CLI), `device_id` (nulo na web e no CLI), `at`. Base do sync (`05-sync.md`) |
| `applied_change` | `change_id`, `user_id`, `device_id`, `result`, `at`. Por 30 dias |
| `web_session` | Sessões da web: `token_hash` (SHA-256 do id do cookie), `user_id`, `created_at`, `last_seen_at`, `remember`; `health_unlocked_at` entra na F2 |
| `login_throttle` | `login_hash` (SHA-256 do login digitado, exista ou não), `failures`, `locked_until`, `updated_at` |
| `schema_migration` | Quais migrações já rodaram |
| `device_token` | Hash do token de cada celular |
| `app_release` | APK publicado: `version_code`, `version_name`, `sha256`, `size_bytes`, `cert_sha256`, `published_at` (ADR 0029). No disco (`files/app/`) fica só o arquivo da versão mais nova |
| `access_log` | Histórico de acesso, só acréscimo: `id`, `user_id`, `device_id` (nulo na web), `kind` (`document_file`, `emergency_card` e, na F2.2, `exam_file`; na ficha, `item_id` e `owner_id` são a pessoa e `version` é nulo), `item_id` (o anexo), `owner_id` e `person_ids` (documento e pessoas na hora do acesso; `person_id`, de antes da F1.6c, fica sem uso), `version` (`current` \| `previous`), `action` (`opened` \| `downloaded`), `at`, `received_at`. Por 2 anos (`06-seguranca.md`) |

## Só no celular

| Tabela | Para quê |
|---|---|
| `person` | Cópia local (com `photo_sha256`; a imagem fica cifrada numa pasta do app), com `versions`, `confirmed` (valores confirmados dos campos pendentes), `is_new` (criada aqui e ainda não aceita) e `rejection` |
| `list`, `list_item`, `list_favorite` | Cópias locais, como a de `person` |
| `list_mark_count` | Quantas vezes cada texto foi marcado neste celular, por lista, para a sugestão de favorito (F1.2b). Não sincroniza |
| `pending_change` | Fila do envio: `ordinal` (a ordem de envio), `change_id`, `entity`, `entity_id`, `op`, `fields`, `base_versions` |
| `local_meta` | Chave e valor: cursor, situação do último sync e limite de espaço |
| `attachment`, `keep_offline` | Cópias locais, como a de `person` |
| `local_file` | Os arquivos que o celular tem (cifrados numa pasta do app): hash, tamanho, quando baixou e quando abriu. Não sincroniza |
| `access_outbox` | Aberturas feitas no arquivo local, esperando ir para a casa |

## Fase 2: saúde (resumo, revisar antes da fase)

| Entidade | Campos principais |
|---|---|
| `emergency_card` | `person_id` (único), `blood_type` (`A+` a `O-` ou `unknown`), `allergies`, `conditions`, `insurance_document_id`, `emergency_contacts` (até 5; cada item é `{person_id}` ou `{name, phone}`), `without_login`, `medications` (só a casa grava: `name` e `dose` dos remédios em uso, F2.4). Vai a todos os adultos, nunca a criança, e não recebe `revoke` por troca de responsável (ADR 0019, 0044). O `id` é UUIDv5 de `emergency_card:<person_id>`, para dois responsáveis que a criam sem rede caiam no mesmo registro (exceção à convenção v7) |
| `health_profile` | `person_id` (único), `diet_restrictions`; nas próximas fatias recebe o resto. Só vai a quem vê a saúde da pessoa e recebe `revoke`. O `id` é UUIDv5 de `health_profile:<person_id>` |
| `health_professional` | `name`, `specialty`, `phone`, `location`, `person_ids` (pessoas a cujo perfil está ligado; ADR 0041). A API e o sync mostram só as pessoas cuja saúde quem pede vê; ao gravar, a casa mantém as ligações que quem grava não vê |
| `appointment` | `person_id`, `professional_id`, `starts_at`, `reason` (até 200), `notes` (até 4000), `follow_up_of_id` (sem tela na F2), `event_id` (só a casa grava; não sincroniza). Duração fixa de 60 minutos no evento. Id sem repetição entre as tabelas |
| `exam` | `person_id`, `name` (até 120), `status` (`requested`, `scheduled`, `done`, `result_received`), `requested_by_professional_id`, `appointment_id`, `scheduled_at` (obrigatório em `scheduled`), `requested_on` (data; hoje por padrão, para o chip "pedido há N dias"), `lab`, `event_id` (só a casa grava). Resultado como attachment (`owner_kind = exam`). `person_id` não muda depois de criado |
| `event` (campos da F2.2) | `health_person_id`, `source_kind` (`appointment` \| `exam` \| `vaccination`) e `source_id`: só a casa grava, só de leitura para os clientes. O evento de saúde é derivado da consulta, do exame agendado ou da vacina pendente e não se edita na agenda. Quem não vê a saúde da pessoa recebe só `title` ("Compromisso · [nome]"), as datas, `timezone`, `participant_ids` e `health_person_id` |
| `vaccination` | `person_id`, `vaccine`, `dose_label`, `applied_on` (nulo = dose esperada pendente), `due_on` e `calendar_key` (só a casa grava; `calendar_key` nulo = dose avulsa, ADR 0042), `place`, `lot`, `next_due_on` (só avulsa), `event_id` (só a casa; não sincroniza). Uma dose por pessoa e `calendar_key`. O evento tem `source_kind = vaccination`, um por vacina; o aviso é `reminder` `expiry` com `linked_kind = vaccination`, um por dose pendente |
| `medication` | `person_id`, `name`, `dose`, `times` (horas do dia), `as_needed`, `min_interval_hours` (só "se precisar"), `starts_on`, `ends_on`, `continuous`, `prescribed_by_id`, `ended_at` (só o "Encerrar"). Exatamente um de `ends_on` e `continuous` (encerrado, fica o `ends_on`). Apagar apaga lembrete e doses. Receita fica para depois (`modulos/saude.md`) |
| `dose` (só acréscimo) | `medication_id`, `scheduled_at`, `status` (`taken`, `skipped`, `missed`), `by_user_id` (nulo no `missed`), `at`. `scheduled_at` é nulo no "se precisar". O celular só grava `taken` e `skipped`, com a hora real (`at`); hora futura vira a da casa. `missed` é só da casa |

### F2.6 e F2.7: febre, peso e altura (ADR 0043)

| Entidade | Campos principais |
|---|---|
| `fever_episode` | `person_id`, `started_at`, `ended_at` (nulo = aberto; só um aberto por pessoa), `interval_minutes` (15 a 240, padrão 60), `note` |
| `measurement` (só acréscimo; entra na F2.6) | `person_id`, `type` (`temperature_c`, `weight_kg`, `height_cm`; na F3 os outros), `value`, `unit`, `measured_at`, `source` (`manual` \| `health_connect`), `by_user_id`, `episode_id` (só temperatura), `site` (só temperatura: axilar, boca, ouvido, testa, reto) |

O `measurement` completo (com `source_app` e `hc_record_id`) é o da F3 abaixo; a F2 usa só os campos acima.

## Fase 3: medições e alimentação (resumo, revisar antes da fase)

| Entidade | Campos principais |
|---|---|
| `measurement` (só acréscimo) | `person_id`, `type`, `value`, `unit`, `measured_at`, `source` (`manual` \| `health_connect`), `source_app`, `hc_record_id` |
| `preferred_source` | `person_id`, `type`, `source_app` |
| `food` | `name`, `origin` (`tbca`, `off`, `house`), `barcode`, `kcal_100g`, `protein_100g`, `carbs_100g`, `fat_100g` |
| `household_measure` | `food_id` (nulo = genérica), `name`, `grams` |
| `meal` | `person_id`, `date`, `kind` (`breakfast`, `lunch`, `dinner`, `snack`), `quick_kcal` |
| `meal_item` | `meal_id`, `food_id`, `grams`, `household_measure_id`, `quantity` |
| `saved_meal` | `name`, `items` |
| `daily_goal` | `person_id`, `kcal`, `protein_g`, `carbs_g`, `fat_g` |

## Carga inicial

Instalar o servidor cria: a lista "Mercado" (compras), tipos de documento e etiquetas de fábrica, e o primeiro admin (comando no servidor, `08-operacao.md`). Em desenvolvimento e testes, a carga é a família de exemplo (`familia-de-exemplo.md`).
