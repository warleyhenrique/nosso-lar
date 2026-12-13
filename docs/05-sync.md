# Sincronização

Como o app Android e o servidor ficam iguais. A web não sincroniza: ela é só online e fala direto com a API (ADR 0017).

Decisões por trás: ADR 0012, 0018, 0027, 0040. Termos no `01-glossario.md`.

## Ideia geral

- O celular é a fonte da verdade para a tela. Tudo é gravado primeiro no Room e aparece na hora.
- O servidor é a fonte da verdade para a ordem. Ele numera cada mudança aceita no `change_log` (`seq`).
- O celular guarda um **cursor**: o último `seq` que já aplicou. Para se atualizar, pede tudo depois dele.
- Dados e arquivos são separados. Dados vão sempre; arquivos só quando alguém abre ou marca "manter offline".

## Quando sincroniza

| Gatilho | O que acontece |
|---|---|
| Gravação local | WorkManager agenda um sync único, com atraso de 2 s (junta gravações seguidas). Com o app aberto, o próprio app também tenta depois de 2 s, porque sem rede o WorkManager nem roda |
| Push do ntfy | O app acorda e faz um sync. O push não traz dado nenhum (ADR 0026) |
| App aberto ou volta para a frente | Pull, se o último foi há mais de 30 s |
| Periódico | WorkManager a cada 15 min (o mínimo do Android), com rede |
| Puxar a tela para baixo | Sync completo, na hora |

Restrições do WorkManager: só com rede. Sem exigir Wi-Fi nem carregando. Retentativa com espera exponencial a partir de 30 s, até 1 h. O WorkManager não aceita um teto próprio (o dele é de 5 h), então, quando a próxima espera passaria de 1 h, o trabalho termina e o periódico assume.

## O ciclo de um sync

Um sync é sempre **envio e depois pull**, na mesma execução:

1. **Envio.** O app manda as mudanças pendentes, em lotes de até 200, na ordem em que foram feitas.
2. A API valida cada mudança: contrato, permissão (`02-permissoes.md`) e regras do módulo. Aceita ou rejeita uma a uma.
3. Para as aceitas, grava, dá a nova versão de cada campo mudado e numera no `change_log`.
4. A resposta diz, para cada mudança: `accepted` com as versões novas, ou `rejected` com o motivo.
5. **Pull.** O app pede `GET /api/v1/sync/changes?after=<cursor>&limit=500` até a resposta vir com `has_more: false`.
6. O app aplica cada mudança numa transação do Room e avança o cursor no fim de cada página.
7. Na resposta do pull vêm também o `next_cursor` e o `server_time`. A versão do app publicada na casa (ADR 0029) não vem aqui: a cada sync o app pergunta em `GET /app/release`. A pergunta é feita antes do envio. É uma rota à parte para não mudar a resposta que os apps já instalados leem, e para valer mesmo quando o app é recusado por ser antigo.

O app avança o cursor pelo `next_cursor`, e não pelo último `seq` recebido: uma página pode não ter nada que o usuário possa ver.

O envio vem antes para que o pull já traga o resultado do que o próprio celular mandou, junto com o resto.

### Formato de uma mudança enviada

```json
{
  "change_id": "0193f6a2-...",
  "entity": "event",
  "entity_id": "0193f69c-...",
  "op": "upsert",
  "fields": { "title": "Reunião de pais", "starts_at": "2027-06-10T09:30:00-03:00" },
  "base_versions": { "title": 12, "starts_at": 12 }
}
```

- `change_id` é um UUIDv7 do celular. Mandar a mesma mudança duas vezes não duplica nada: a API guarda os `change_id` aceitos por 30 dias e responde igual. A memória é por usuário: o mesmo `change_id` mandado por outro usuário é `invalid`.
- `op`: `upsert` (criar ou mudar campos) ou `delete`.
- `fields` leva só os campos que mudaram.
- `base_versions` diz qual versão de cada campo o celular tinha quando mudou. Serve para registrar conflito (ver abaixo), não para recusar.

### Formato de uma mudança recebida

```json
{
  "seq": 48213,
  "entity": "event",
  "entity_id": "0193f69c-...",
  "op": "upsert",
  "fields": { "title": "Reunião de pais" },
  "versions": { "title": 48213 },
  "deleted_at": null
}
```

- A versão de um campo é o `seq` da mudança que o gravou por último.
- `fields` traz os valores atuais dos campos daquela entrada; `null` quer dizer sem valor. O app só aplica um campo se a versão recebida for maior que a local.
- Item apagado chega com `op: "delete"` e `deleted_at`, sem campos.
- Quando o usuário perde o direito de ver um item (ver "Sync seletivo"), chega `op: "revoke"` sem campos: o app apaga a linha local e os arquivos dela.

### O registro de mudanças

- Toda gravação passa por ele, venha do envio, de uma rota da web ou do CLI.
- Guarda só os nomes dos campos mudados, nunca os valores (ADR 0028).
- As gravações são feitas uma de cada vez, para a ordem do `seq` ser a ordem em que ficam visíveis. Sem isso, um pull poderia pular uma mudança.

Num grupo, um membro que foi apagado enquanto a mudança esperava sai da lista e o resto é aceito; a resposta não traz a versão desse campo, para o valor da casa chegar pelo pull. O mesmo vale para `checked_by` e `checked_at`, que a casa preenche a partir de `checked`; para `done_by`, que ela preenche a partir de `done_at`; para `done_by` e `done_at` da conclusão; para a repetição anulada junto com o prazo; para `done_at` e `done_by` limpos ao pôr repetição; para `done_at`, cuja hora é a da casa; para a hora, quando o prazo é anulado; para o campo de quem faz que a casa anula quando chega só o outro; e para a etiqueta, o participante ou o grupo que não existe, e para o par de início e fim que a casa anula ao trocar `all_day`.

O pull filtra também linha a linha: entrada de um item que o usuário não pode ver não vai, e o cursor avança assim mesmo. Apagar uma lista apaga os itens e favoritos dela, cada um com a própria entrada.

## Push: quem é avisado

- Depois de gravar (nunca antes do commit), a API avisa os celulares que têm endereço de push, que não foram desconectados e cujo usuário está ativo, **menos o celular que fez a mudança**. Gravação pela web avisa todos. Só é avisado quem pode ver o item: mudança numa lista que não é de compras não acorda celular de criança.
- Um envio avisa uma vez, se aceitou alguma mudança nova. Reenvio de mudança já aplicada e lote todo rejeitado não avisam.
- Rajadas viram no máximo um push a cada 2 s por celular, e sempre sai um depois da última gravação.
- O corpo é uma constante, cifrada como o UnifiedPush exige (RFC 8291). Nunca leva id, nome nem entidade.
- Sem retentativa. Se o ntfy responder que o endereço não existe mais (404 ou 410), a API o apaga, e o app o manda de novo quando vir que a casa não o tem.
- ntfy fora do ar não atrapalha gravar. O sync periódico cobre.
- O `create-admin` não avisa ninguém: no primeiro admin ainda não há celular pareado.

## Conflitos (ADR 0012)

A regra é **por campo, quem chega por último ao servidor vence**.

- Cada linha tem um mapa `versions` com a versão de cada campo. A versão é dada pelo servidor, nunca pelo relógio do celular.
- Duas pessoas mudam campos diferentes do mesmo item: as duas mudanças ficam.
- Duas pessoas mudam o mesmo campo: fica a que o servidor aceitou por último. A outra é sobrescrita sem aviso na tela.
- Se a `base_version` enviada é menor que a versão atual daquele campo, a API grava a mudança assim mesmo e registra o conflito no log do servidor (para diagnóstico, não para o usuário).

Casos especiais:

| Caso | Regra |
|---|---|
| Um apaga, outro edita | Apagar vence. A edição que chegar depois de apagado é rejeitada com `deleted` |
| Edita um item que o usuário não pode mais ver | Rejeitada com `forbidden`; o app recebe `revoke` no pull |
| Lista: dois marcam o mesmo item | Campo `checked` comum: último vence. Resultado igual para os dois. O uso do favorito soma uma vez só (ADR 0038); reenviar a mesma mudança não soma |
| Criança marca um item ou mexe no que não é pedido dela | Rejeitada com `forbidden`; o app desfaz |
| Tarefa com repetição: dois concluem a mesma ocorrência | `task_completion` é só acréscimo; a API aceita a primeira e recusa a segunda (mesma tarefa e data) como `invalid`. O app descarta sem aviso a conclusão nova recusada como `invalid` (inclusive a de uma tarefa que deixou de repetir), e a que valeu chega pelo pull. As outras recusas seguem a tabela de rejeições |
| Evento: dois mudam "só este" na mesma data | A API aceita a primeira exceção e recusa a segunda (mesmo evento e data) como `invalid`; o app desfaz e avisa |
| Etiqueta: dois criam o mesmo nome | A segunda é recusada como `invalid`, com aviso; os usos dela são podados |
| Manter offline: a mesma pessoa marca o mesmo arquivo em dois aparelhos | A segunda é recusada como `invalid`; o app a descarta sem aviso |
| Apagar a versão anterior que já mudou na casa, mesmo por uma troca deste celular | Recusada como `invalid`, com aviso: apagar não tem volta |
| Documento: dois mudam a lista de pessoas | `person_ids` é campo comum, como `member_person_ids` de grupo: fica a lista de quem sincronizou por último, e uma inclusão pode se perder |
| Documento: pessoa apagada enquanto a mudança esperava | Ela sai da lista e o resto vale. Se a lista fica vazia, o documento novo recebe `deleted` e a mudança de um que já existe recebe `invalid` |
| Dose: dois marcam "Tomei" | Os dois `dose` ficam registrados; a tela mostra o primeiro (`07-lembretes.md`) |

### Registros só de acréscimo

`dose`, `task_completion`, `reminder_ack` e `measurement` nunca são editados e não entram em conflito (por dentro, o `task_completion` leva `versions` com o mesmo número em todos os campos, para usar o mesmo mecanismo). Apagar um deles (quem pode) é uma marca de exclusão comum.

## Rejeições

| Motivo | Quando | O que o app faz |
|---|---|---|
| `invalid` | Não bate com o contrato ou com regra do módulo | Desfaz a mudança local e mostra aviso no item |
| `forbidden` | Sem permissão | Desfaz e mostra aviso; não tenta de novo |
| `deleted` | Item já apagado no servidor | Apaga a linha local |
| `too_large` | Lote ou corpo acima do limite (resposta `413`) | Divide o lote e tenta de novo |

Se a rejeitada era a criação do item, ele some do celular, e o aviso aparece no topo da tela, porque não sobra item onde mostrar.

Desfazer uma mudança local quer dizer voltar o campo para o último valor confirmado pelo servidor. Por isso o app guarda, para cada linha pendente, os valores confirmados.

## Apagar

- Apagar marca `deleted_at` e limpa os campos de conteúdo no servidor (ADR 0028). A linha fica só como marca, para os outros celulares saberem.
- O blob de um anexo apagado sai do disco quando não sobra nenhum anexo vivo apontando para ele.
- Marcas de exclusão ficam 180 dias. Depois disso, a API pode limpá-las do banco.
- Um celular cujo cursor ficou para trás das marcas limpas (sem sync há mais de 180 dias) faz um **sync completo**: recebe o estado atual, com o mesmo formato de mudanças, e apaga o que não veio.

## Sync seletivo

O servidor só manda a cada celular o que o usuário daquele celular pode ver. A regra é a de `02-permissoes.md`, avaliada na API, e é a mesma função das rotas comuns.

- O `change_log` é global. No pull, a API filtra as mudanças pelo usuário do token do celular.
- Itens de saúde de um adulto não vão para o celular de outro adulto, com uma exceção: a **ficha de emergência** (`emergency_card`) de todos vai a todos os adultos e nunca a criança, e não recebe `revoke` por troca de responsável. O perfil de saúde e os profissionais só vão a quem vê a saúde da pessoa; o profissional chega só com as pessoas que o celular vê em `person_ids`. O evento de saúde desse adulto vai **mascarado**: título "Compromisso · [nome]", sem etiqueta, sem notas e sem local.
- Usuário (F1.1b): quando um papel muda, a API reescreve no `change_log` o `login` e o `role` de todos os usuários, e o pull manda `null` nos campos que quem pede não pode ver. Assim quem vira admin recebe e quem deixa de ser apaga a cópia, no sync seguinte.
- Para a saúde (F2), quando a permissão muda (alguém vira responsável, deixa de ser, muda de papel), a API escreve no `change_log` um registro de `grant` ou `revoke` para o usuário afetado. No `grant`, o pull seguinte manda os itens que passaram a ser visíveis como `upsert`.
- Tarefas (F1.3): quando muda quem faz uma tarefa, ou os membros de um grupo, a casa grava um registro `grant` para as tarefas afetadas. No pull da criança, esse registro (ou o que mexe em quem faz) vira `upsert` com a linha inteira, se ela vê a tarefa, ou `revoke`, se não vê. Ela recebe assim o id de uma tarefa que mudou de dono, sem conteúdo nenhum. Para adultos o `grant` não muda nada. A marca de exclusão de uma tarefa vai também para o celular de criança, mesmo que ela não a visse: ela pode ter visto antes, e a marca não leva conteúdo.
- Conclusões (F1.3b): vão ao celular da criança só se ela vê a tarefa. Sempre que muda quem faz uma tarefa, ou os membros de um grupo, a casa grava também um registro `grant` para cada conclusão viva das tarefas afetadas, para as antigas chegarem de novo. Quando o app apaga uma tarefa por `revoke`, apaga junto as conclusões. A marca de exclusão de uma conclusão vai sempre.
- Lembretes (F1.5): vão ao celular de quem criou e dos avisados, inclusive entre adultos. Quando mudam os avisados, a casa grava `grant` do lembrete e das marcas vivas dele; no pull, quem vê recebe a linha inteira e quem não vê recebe `revoke`, que apaga também as marcas e os alarmes. "Dispensar" vai só ao celular de quem dispensou. As marcas de exclusão vão sempre.
- Anexos (F1.6b): vão aos celulares dos adultos, como os documentos. A marca de manter offline vai só aos celulares de quem a fez, inclusive a exclusão dela (ADR 0040). O histórico de acesso não vai a celular nenhum.
- Push dos lembretes: acorda os celulares de quem criou e dos avisados, inclusive dos que saíram. "Dispensar" acorda só os outros celulares de quem dispensou.
- Teste obrigatório: para cada linha da matriz de permissões, um teste de pull que confirma que o item vai ou não vai.

**Remédios (F2.4).** `medication` e `dose` seguem a regra da saúde. O lembrete de remédio vai aos avisados e a quem vê a saúde da pessoa. O remédio sobe antes do lembrete e das doses. Dose de remédio apagado responde `deleted`. A ficha leva a todos os adultos só nome e dose dos remédios em uso, calculados pela casa (ao gravar o remédio e na virada do dia).

**Vacinas (F2.3).** `vaccination` segue a regra da saúde, como consulta e exame: só o celular de quem vê a pessoa a recebe, com o comprovante; mudar os responsáveis manda `grant` ou `revoke`. O celular não cria dose esperada: só registra a aplicação e doses avulsas. A casa acerta doses, evento e aviso ao gravar a pessoa ou a dose, ao subir e uma vez por dia.

## Arquivos

### Foto de perfil (ADR 0037)

- A pessoa leva só o `photo_sha256`; não há entidade nova no sync.
- No sync, **antes do envio**, o app sobe as fotos de todas as mudanças pendentes (`HEAD`, e `PUT` se faltar). Se o envio de uma falhar por rede ou erro do servidor, o sync para ali e a mudança continua esperando. Se a casa recusar a imagem, o envio segue e a mudança volta rejeitada.
- Depois do pull, baixa as fotos que faltam e confere o hash. Uma que falhe fica para o próximo sync. As que ninguém mais usa saem do celular.
- As fotos ficam sempre no celular, cifradas, fora do limite de espaço.
- `PUT /api/v1/blobs/<sha256>` leva os bytes como `application/octet-stream`; o tipo sai do conteúdo. Enviar é de admin e membro. Baixar, de quem vê a pessoa que a usa; blob que ninguém usa responde `404`.

### Anexos (F1.6)

Dados de documentos e anexos (nome, tipo, tamanho) vêm no sync. O arquivo e a miniatura, não.

### Estados no celular (ADR 0040)

| Estado | Quando |
|---|---|
| `not_downloaded` | Padrão |
| `downloaded` | Alguém abriu o arquivo. Pode ser apagado do celular para liberar espaço |
| `keep_offline` | O usuário marcou "manter offline", aqui, em outro celular dele ou na web. Baixa assim que puder e não sai do celular |

### Subir um arquivo

1. O app reduz fotos para no máximo 2.560 px no lado maior, JPG qualidade 85, sem metadados. PDFs vão como estão.
2. Calcula o SHA-256 e guarda o arquivo cifrado. O anexo aparece na hora.
3. Envia o arquivo (`HEAD /api/v1/blobs/<sha256>` e, se faltar, `PUT`). A API confere o hash, o tipo (pelo conteúdo, não pela extensão) e o tamanho (até 20 MB).
4. Antes de cada lote, o sync pergunta (`HEAD`) se a casa tem o arquivo de cada anexo do lote; o `HEAD` renova o prazo de 24 h do arquivo ainda sem uso. Se faltar, **só** as mudanças daquele anexo (e a marca de manter offline dele) esperam; o resto vai, inclusive os dados do documento.
5. Envio de arquivo é um trabalho próprio do WorkManager, separado do sync de dados, e retoma do zero se cair.
6. O arquivo de uma mudança que ainda não foi aceita nunca sai do celular, nem pelo limite de espaço.
7. Se a casa recusar o anexo porque o arquivo saiu de lá nesse meio tempo (o último que o usava foi apagado), o app envia o arquivo de novo e repete a mesma mudança.

### Baixar um arquivo

- Pelo anexo, nunca pelo hash: `GET /api/v1/attachments/<id>/file?version=current|previous&purpose=open|keep_offline`, com o token do celular. A API confere se o usuário pode ver o item dono do anexo e grava o histórico de acesso. Dois documentos com o mesmo arquivo têm cada um o seu histórico.
- `GET /api/v1/blobs/<sha256>` continua só para a foto de perfil.
- Miniaturas: `GET /api/v1/attachments/<id>/thumb?version=…`, sem registro de acesso. Ficam num cache de 50 MB.
- Arquivos são guardados criptografados na pasta interna do app (`06-seguranca.md`).

### Abrir um arquivo que já está no celular

O celular anota quem abriu e quando, com ou sem rede, e manda no sync seguinte (`POST /api/v1/access-log`, até 200 por vez; reenviar não duplica). O que a casa serve ela mesma anota, então nada conta duas vezes. A anotação de um anexo ainda não aceito espera. A faixa de mudanças esperando não conta essas anotações.

### Limite de espaço

- Limite padrão de 1 GB para arquivos baixados e mantidos offline, mudável em Ajustes (250 MB a 5 GB).
- Passou do limite: o app apaga os `downloaded` abertos há mais tempo. Nunca apaga `keep_offline`.
- Se só os `keep_offline` já passam do limite, eles ficam todos e Ajustes mostra um aviso.

## Primeiro sync de um celular

Depois do pareamento (`06-seguranca.md`), o celular está com cursor 0. O primeiro pull é um sync completo e mostra uma barra "Trazendo os dados da casa". Pode ser interrompido e continua do cursor da última página aplicada.

## O que o usuário vê

| Situação | Na tela |
|---|---|
| Tudo em dia | Nada. Em Ajustes: "Sincronizado às 08:40" |
| Mudanças esperando e o último sync falhou | Faixa neutra no topo: "Sem conexão com a casa. 2 mudanças esperando a VPN." |
| Rejeição | Aviso no próprio item, com o motivo em uma frase |
| Celular revogado | Tela "Este celular foi desconectado da casa", com o botão para conectar de novo. Os dados locais são apagados |
| App desatualizado | Cartão no Hoje: "Tem uma versão nova do app", com botão para baixar (ADR 0029) |

A casa pode recusar um app velho demais: `426 Upgrade Required`, com `error: app_outdated`. O app então só mostra a tela de atualizar, e guarda as pendências para depois.

- O mínimo é o `MIN_APP_VERSION_CODE` do servidor, hoje `0` (ninguém é recusado). Ele nunca pode passar da primeira versão que entende o `426` (a da F1.8a): um app anterior não saberia sair da recusa.
- O número vem do cabeçalho `X-Lar-App-Version`, no formato `nome (número)`. Sem um número legível, a chamada passa.
- A recusa vale para toda chamada feita com o token do celular (sync, arquivos, anexos), menos `/app/release` e `/app/latest.apk`. A web nunca é recusada.

## Cenários de teste

Cada um vira um teste automatizado (dois clientes simulados contra a API) e um roteiro manual na F1.

1. **Offline e volta.** Celular A sem rede cria 3 eventos e marca 2 itens. Volta a rede. Tudo chega ao servidor e ao celular B. Na F0.5, que só tem pessoas: cria 3 pessoas e muda 2 campos; refeito com eventos e itens na F1.2 e na F1.4.
2. **Campos diferentes.** A muda o título de uma tarefa, B marca como feita, os dois offline. Ao voltar, a tarefa tem o título novo e está feita.
3. **Mesmo campo.** A e B mudam o título offline. Fica o de quem sincronizou por último. Os dois celulares terminam iguais.
4. **Apagar contra editar.** A apaga um item, B edita offline. B recebe `deleted` e o item some dos dois.
5. **Mudança repetida.** O envio cai depois de a API aceitar. O app reenvia o mesmo lote. Nada duplica.
6. **Perder permissão.** Bruno deixa de ser responsável por Davi. O celular de Bruno recebe `revoke` e os itens de saúde de Davi somem, com os arquivos.
7. **Ganhar permissão.** O inverso: os itens chegam no pull seguinte.
8. **Mascaramento.** Consulta de saúde da Ana aparece para Bruno como "Compromisso · Ana", sem etiqueta, e nunca com o título real, nem no banco local dele.
9. **Arquivo duplicado.** Dois documentos com o mesmo PDF: um só blob no servidor.
10. **Limite de espaço.** Com o limite em 250 MB, abrir arquivos até passar. Os mais antigos `downloaded` saem; os `keep_offline` ficam.
11. **Cursor velho.** Celular sem sync há mais de 180 dias faz sync completo e fica igual ao servidor.
12. **Dose dupla.** Ana e Bruno marcam "Tomei" para a mesma dose. Os dois registros ficam; os dois celulares param o alarme.
13. **Relógio errado.** Celular com o relógio 2 h adiantado. A ordem das mudanças segue o servidor, não o relógio.
14. **Foto offline.** A escolhe a foto de uma pessoa sem rede. Ao voltar, a imagem sobe antes da mudança, e B a recebe.
15. **Mesma ocorrência.** A e B marcam sem rede a mesma ocorrência de uma tarefa. Ao voltar, fica uma conclusão só, sem aviso, igual nos dois.
16. **Mesma data do evento.** Sem rede, A cancela uma ocorrência e B muda o título dela. Fica uma exceção só, a primeira a chegar; o outro recebe aviso.
17. **Dividir contra mudar tudo.** Sem rede, A faz "Este e os próximos" e B muda o título da série. O título de B fica só na série original; a nova sai da cópia de A.
18. **Mesmo nome de etiqueta.** Dois criam "natação" sem rede. Fica uma; o outro recebe aviso.
19. **Etiqueta apagada.** B põe numa tarefa uma etiqueta que A apagou. A casa a tira da lista e o resto entra.
20. **Participante apagado.** Uma pessoa é apagada enquanto a mudança de um evento esperava. Ela sai da lista e o resto entra.
21. **App atualizado.** Eventos criados antes de o celular atualizar chegam depois, porque a migração do banco local zera o cursor.
22. **Dois "Feito".** A e B marcam sem rede a mesma ocorrência de um lembrete. As duas marcas ficam e os dois celulares param.
23. **Sair dos avisados.** B sai de um lembrete: recebe `revoke` e o alarme dele é cancelado.
24. **Dispensar é pessoal.** B dispensa; nada muda para A.
25. **Dois avisos do mesmo item.** A mesma pessoa liga "avisar" num evento no app, sem rede, e na web. Fica um; o outro é descartado sem aviso.
26. **Item apagado.** O evento é apagado enquanto o lembrete esperava. A recusa é `deleted`.
27. **"Feito" de tarefa sem rede.** A marca e a conclusão sobem juntas; a conclusão repetida é descartada.
28. **Tipo apagado.** O admin apaga um tipo enquanto a criação de um documento dele esperava. O documento entra como "Outro".
29. **Mesmo nome de tipo.** Dois criam "contrato" sem rede. Fica um; o outro recebe aviso, e o documento que usava o recusado entra como "Outro".
30. **Validade sem rede.** A muda a validade offline: o alarme dele já usa a data nova, e B passa a usar depois do sync.
31. **Apagar contra editar um documento.** A apaga, B muda o número offline. B recebe `deleted` e o documento some dos dois, com o lembrete.
32. **Documento com foto sem rede.** Os dados e o anexo aparecem na hora; o arquivo sobe antes do anexo; o outro celular e a web recebem os dois, e o outro baixa o arquivo.
33. **Arquivo que não sobe.** O documento chega à casa; o anexo espera e entra quando o arquivo subir.
34. **Mais de 24 h entre o arquivo e o anexo.** O `HEAD` renova o prazo e nada se perde.
35. **Abrir sem rede.** A anotação chega no sync seguinte, com o celular e a hora do celular.
36. **Manter offline pela web.** Os celulares de quem marcou recebem a marca e baixam; o de outro adulto não recebe nada.
37. **Duas marcas.** Os dois celulares da mesma pessoa ligam manter offline sem rede. Fica uma marca, sem aviso.
38. **Duas trocas.** Dois trocam o mesmo arquivo sem rede. Fica o último a chegar; a versão anterior é a do primeiro; o original sai do disco.
39. **Apagar documento com arquivo.** Anexos, marcas, arquivo e miniatura somem da casa; os celulares apagam as linhas e os arquivos.
40. **Apagar contra anexar.** O anexo que esperava recebe `deleted` e o arquivo sai do celular.
41. **Mesmo arquivo em dois documentos.** Um arquivo só na casa; apagar um documento mantém o do outro.
42. **App atualizado com anexos.** A migração do banco local zera o cursor e os anexos que já existiam chegam.
43. **App antigo demais.** Com o mínimo acima da versão do celular, o envio e o recebimento respondem `426`; nada pendente se perde, e o download da versão nova continua valendo.
44. **Mesmo campo na lista de pessoas.** A põe Bruno e B põe Clara num documento de Ana, os dois sem rede. Fica a lista de quem sincronizou por último, e os dois celulares terminam iguais.
45. **Pessoa apagada com mudança esperando.** B põe Helena num documento sem rede enquanto o admin apaga Helena. A mudança entra sem ela.
46. **Apagar uma pessoa de documento dividido.** O documento fica com as outras, o aviso passa à primeira que sobrou e os celulares recebem a lista nova. O documento só dela some.
47. **App 250.** Cria e edita com `person_id` (vira `[person_id]`) e recebe `person_id`, a primeira pessoa, de um documento de duas; o documento dividido aparece só no grupo da primeira, e mudar "De quem" nele troca a lista por uma pessoa só.
47a. **App anterior à F1.9b (ADR 0045).** Manda `quantity` num item ou favorito: a casa junta ao fim do texto ("ovos" e "12" viram "ovos 12"), grava `quantity` nula e responde sem versão de `text` e de `quantity`, para o celular aceitar o texto da casa pelo pull. Só a quantidade mudou: vai para o fim do texto que a casa tem. Quantidade nula ou vazia não muda o texto.

48. **Link com o aviso de saúde.** Quem passa a ser responsável recebe a tarefa de novo, com o aviso de origem; quem deixa de ser recebe o aviso como nulo e o apaga. O título não muda.
49. **Tarefa de um aviso criada sem rede.** Entra com o link. Se a vacina ou o exame foi apagado enquanto esperava, entra sem ele.
50. **Pessoa apagada com tarefa ligada.** A tarefa fica e perde o link.
51. **Mudança de papel.** Quem vira criança apaga o link das tarefas; quem vira adulto recebe o que pode ver.

### Limites de "Este e os próximos"

Dividir uma série são várias mudanças (evento novo, exceções, corte da antiga), e a casa aplica uma de cada vez:

- Se outro aparelho apagou a série enquanto este estava sem rede, a série nova é criada mesmo assim.
- Uma exceção que outro aparelho gravou na série antiga, numa data depois do corte, é ignorada sem aviso.
- Na web, se a rede cair no meio, podem ficar a série nova e a antiga inteira: apagar a que sobrou.

## Limites

| Coisa | Valor |
|---|---|
| Mudanças por lote no envio | 200 |
| Mudanças por página no pull | 500 |
| Tamanho de um arquivo | 20 MB |
| Memória de `change_id` repetidos | 30 dias |
| Marcas de exclusão | 180 dias |
| Cache de arquivos | 1 GB padrão, 250 MB a 5 GB |
| Cache de miniaturas | 50 MB |

Os números são pontos de partida. Medir na F1 com a família de exemplo e ajustar aqui.
