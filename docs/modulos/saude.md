# Saúde

- **Fase:** F2
- **Decisões:** ADR 0019, 0021, 0028, 0031, 0041, 0042, 0044 (e 0007, 0017, 0040 no que valem)
- **Modelo:** `health_profile`, `health_professional`, `appointment`, `exam`, `vaccination`, `medication`, `dose` (`../03-modelo-de-dados.md`)
- **Permissões:** "Regra da saúde" de `../02-permissoes.md`. A função única é `podeVerSaude`; o que ela não libera não chega ao celular (`../05-sync.md`).
- **Lembretes:** `../07-lembretes.md` (dose de remédio, reforço) e a validade/aviso de `../modulos/lembretes.md`
- **Telas:** sem tela do Stitch: derivadas das outras e do kit (`../design/telas.md`)
- **Em sete partes:** F2.1 a F2.7 (abaixo). Uma por vez, na ordem. A febre (F2.6) vem depois dos remédios (F2.4) porque usa as doses.

## Objetivo

Guardar a saúde de cada pessoa da casa e avisar na hora certa: ficha de emergência, consultas, exames, vacinas e remédios. O foco é a criança doente com dois responsáveis (remédio de 6 em 6 horas) e a carteira de vacinas dos filhos. Os adultos entram com a mesma regra e o mesmo cuidado.

## Histórias

1. Como Ana, quero abrir no pronto-socorro a ficha do Davi (alergia, plano, contatos) mesmo sem conexão.
2. Como responsável, quero registrar um remédio com horários e ser avisado, junto com o outro responsável, na hora da dose.
3. Como Bruno, quero que, se a Ana já deu o remédio, o meu celular pare de tocar.
4. Como responsável, quero ver a carteira de vacinas da Clara e saber quais doses faltam e quais estão atrasadas.
5. Como Ana, quero guardar o PDF de um exame e o resultado sem que o Bruno veja.
6. Como Bruno, quero ver na agenda que a Ana tem um compromisso às 14:00, sem saber qual.
7. Como Ana, quero imprimir a ficha de emergência e a carteira de vacinação.
8. Como responsável, quero que o celular me peça PIN de novo ao entrar na saúde depois de 15 minutos parado.

## Regras gerais

### Quem vê o quê

Vale integralmente `../02-permissoes.md` ("Regra da saúde"):

- O adulto vê e edita tudo da própria saúde. O responsável vê e edita tudo da pessoa pela qual responde.
- Outro adulto vê só a **ficha de emergência** e os compromissos mascarados na agenda ("Compromisso · [nome]").
- A criança com login (F4) vê só os próprios lembretes de remédio e o "Tomei".
- Pessoa sem dono nem responsável (adulto sem login, por exemplo a Vó Helena) tem a saúde cuidada pelos responsáveis que o admin definiu. Sem responsável, ninguém a vê, a não ser a ficha, e a tela pede ao admin definir um.
- Profissionais de saúde seguem a mesma regra do perfil a que estão ligados (ADR 0041).
- A API devolve `404` (não `403`) quando o usuário não pode ver o item, para não revelar que existe. Ver `../06-seguranca.md`.

### Trava da saúde

- No app, a área de Saúde pede PIN ou digital de novo depois de 15 minutos sem mexer nela (`../06-seguranca.md`). Na web, devolve `403 health_locked` e a tela pede a senha (`health_unlocked_at`).
- As telas de saúde usam `FLAG_SECURE` (sem captura de tela).
- Exceções, só por segurança de uso: a ficha sem login, "Tomei" e "Adiar" pela notificação (`../07-lembretes.md`).

### Arquivos

- Só PDF, JPG ou PNG, até 20 MB (ADR 0018). O resultado de exame é só o arquivo (ADR 0021).
- Abrir ou baixar um arquivo de exame grava o histórico de acesso (`access_log`, `kind = exam_file`). O dono e os responsáveis veem o "Quem abriu" do que é seu.
- Manter offline por pessoa (ADR 0040): vale como em Documentos.

### Texto livre

Alergias, condições, restrições alimentares, motivo da consulta e anotações são texto livre, sem lista fechada (decisão: lista fechada é manutenção sem ganho nesta fase).

## F2.1 — Perfil, profissionais e ficha de emergência

### Perfil de saúde

Um por pessoa, criado quando alguém abre a saúde dela pela primeira vez.

| Campo | Regra |
|---|---|
| Tipo sanguíneo | A+, A−, B+, B−, AB+, AB−, O+, O− ou "não sei" |
| Alergias | Texto livre, aparece na ficha |
| Condições | Texto livre, aparece na ficha |
| Restrições alimentares | Texto livre, **não** aparece na ficha |
| Plano de saúde | Escolhe um documento existente do tipo "Carteirinha do plano de saúde" (`insurance_document_id`); a ficha mostra o nome do plano e o número, sem o arquivo |
| Contatos de emergência | Até 5: pessoa da família (pelo cadastro) ou nome e telefone digitados |
| Profissionais | Os ligados à pessoa (abaixo) |
| Ficha sem login | Interruptor, só para criança (`../02-permissoes.md`); desligado por padrão |

### Profissionais de saúde

- Campos: nome, especialidade, telefone, local. Ligados a uma ou mais pessoas (`person_ids`, ADR 0041).
- Quem edita a saúde de uma pessoa liga e desliga profissionais dela. Ligar o pediatra a Clara e Davi é uma escolha de quem edita as duas.
- Apagar: tira o profissional só se nenhuma consulta o usa; senão a tela diz em quais consultas ele está.
- "Procurar quem já está cadastrado" mostra só os profissionais que o usuário já pode ver.

### Ficha de emergência

- Campos: nome, foto, idade, tipo sanguíneo, alergias, condições, remédios em uso (vêm de F2.4; até lá a ficha mostra "—"), plano de saúde e contatos de emergência. Nunca mostra exames, consultas, documentos nem anotações.
- Qualquer adulto abre a ficha de qualquer pessoa, logado e com PIN. Está sempre no celular, para funcionar sem conexão.
- **Sem login** (só criança, ligada pelo responsável): atalho "Ficha de emergência" na tela de desbloqueio, sem PIN. Cada abertura sem login é registrada e sobe quando houver rede.
- Impressão em A4 (web): uma página com os mesmos campos e a data da última atualização. Foto e plano de saúde saem impressos; o número do plano sai.

### Telas

- **App — Saúde** (em "Mais"): uma linha por pessoa que o usuário pode ver, com avatar e nome. Para as pessoas que ele não pode ver, só a ficha ("Ficha de emergência").
- **App — Perfil de saúde**: cartões de Ficha, Profissionais e (nas partes seguintes) Consultas, Exames, Vacinas e Remédios.
- **Web — Saúde**: lista de pessoas; detalhe com a ficha à direita e "Imprimir ficha".

### Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Perfil novo | "Nada guardado da saúde de Davi ainda. Comece pelas alergias e pelo plano." |
| Pessoa sem responsável | "Ninguém responde pela saúde de Helena. Peça a um admin para definir em Família." |
| Ficha sem alergias | "Nenhuma alergia registrada." (não "sem alergias": o dado pode só não ter sido preenchido) |
| Saúde travada na web | "Confirme sua senha para abrir a saúde." |
| Plano sem documento | "Sem plano ligado. Guarde a carteirinha em Documentos e escolha aqui." |

### Critérios de aceite

1. **Dado** Ana (admin, responsável de Davi), **quando** salva a alergia a dipirona no perfil do Davi, **então** a ficha dele mostra "dipirona" e chega ao celular do Bruno depois do sync.
2. **Dado** Bruno, **quando** abre a saúde da Ana, **então** vê só a ficha dela; a API devolve `404` ao pedir o perfil completo ou os profissionais dela.
3. **Dado** o celular da Ana sem conexão, **quando** ela abre a ficha do Davi, **então** os campos aparecem.
4. **Dado** a ficha sem login ligada para Davi, **quando** alguém toca "Ficha de emergência" na tela de PIN, **então** vê só os campos da ficha, e a abertura fica registrada.
5. **Dado** a ficha sem login desligada para Clara, **então** o atalho não mostra Clara.
6. **Dado** Ana tenta ligar a ficha sem login para ela mesma, **então** a API recusa (só criança).
7. **Dado** a Dra. Marta Lima ligada a Davi e Clara, **quando** Bruno (responsável dos dois) abre o perfil de Davi, **então** vê Marta; um profissional ligado só a Ana não aparece para ele.
8. **Dado** Bruno deixa de ser responsável de Davi, **então** o celular dele recebe `revoke` e os dados de saúde de Davi, com arquivos e profissionais, somem (cenário 6 de `../05-sync.md`).
9. **Dado** 16 minutos parada na saúde, **então** o app pede PIN e a web responde `403 health_locked` até a senha ser confirmada.
10. **Dado** a ficha da Clara impressa na web, **então** a página tem os campos da ficha e nenhum de exames ou consultas.

## F2.2 — Consultas e exames

### Consulta

- Campos: pessoa, profissional (opcional), data e hora, motivo, anotações, anexos (PDF, foto: pedido, relatório). O anexo da consulta segue a regra da saúde da pessoa, mas só o resultado de exame entra no "Quem abriu".
- Quando futura, cria o evento da agenda com a etiqueta "saúde" e `health_person_id` preenchido. O título do evento é "Consulta · [nome do profissional]" (só "Consulta", sem profissional); o motivo e as anotações ficam só na consulta, nunca no evento. O evento dura 60 minutos, usa o local do profissional e não se edita na agenda: tocar nele abre a consulta.
- Mascaramento (`../02-permissoes.md`): o outro adulto vê só "Compromisso · [nome]", com hora e duração.
- Mudar a data da consulta muda o evento; apagar a consulta apaga o evento e o lembrete dele.
- Passada, vira histórico da pessoa, em ordem da mais nova para a mais velha.
- Lembrete do evento: como qualquer evento (`../07-lembretes.md`). Para o adulto, avisa só o próprio; para a criança, os responsáveis.
- "Marcar retorno" fica fora desta fase (`follow_up_of_id` fica no modelo, sem tela).

### Exame

| Estado | Chave | Como entra |
|---|---|---|
| Pedido | `requested` | Cadastrado sem data |
| Agendado | `scheduled` | Com data e hora; cria evento de saúde como a consulta |
| Feito | `done` | O exame foi feito; ainda sem resultado |
| Resultado recebido | `result_received` | Com o PDF anexado |

- Campos: pessoa, nome, estado, quem pediu (profissional), consulta de origem (opcional), data, laboratório, resultado (anexo).
- Voltar de estado é permitido (erro de clique); o evento é apagado ao sair de "Agendado".
- Resultado: só arquivo (ADR 0021). Sem valores digitados.
- Abrir ou baixar o resultado registra o histórico de acesso.
- "Exame pedido há mais de 30 dias" aparece como chip de atenção na lista, para lembrar de agendar. Sem lembrete automático.

### Telas

- **App — Consultas e exames** dentro do perfil: duas abas, "Consultas" (próximas e histórico) e "Exames" (por estado). (+) "Nova consulta", "Novo exame".
- **Web — Consultas e exames** do perfil: tabelas ordenadas, com visualizador de PDF no detalhe e o "Quem abriu".

### Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Sem consultas | "Nenhuma consulta de Davi ainda." + "Nova consulta" |
| Sem exames | "Nenhum exame de Davi ainda." + "Novo exame" |
| Resultado não baixado, sem conexão | "Esse resultado não está neste celular. Ele baixa quando a VPN ligar." |
| Exame pedido há muito tempo | Chip "pedido há 42 dias" |

### Critérios de aceite

1. **Dado** a consulta da Ana em 22/06/2027 às 14:00, **quando** Bruno abre a agenda, **então** vê "Compromisso · Ana", sem título, etiqueta, local nem notas, e o mesmo vale no banco do celular dele (cenário 8 de `../05-sync.md`).
2. **Dado** a mesma consulta, **quando** Ana abre a agenda, **então** vê o título completo.
3. **Dado** o pediatra do Davi em 18/06/2027 às 09:30, **quando** Ana abre a agenda, **então** vê o evento completo, e Bruno também (responsável).
4. **Dado** Ana muda a consulta para as 15:00, **então** o evento muda e o lembrete toca na hora nova.
5. **Dado** Ana apaga a consulta, **então** o evento e o lembrete somem, e Bruno não vê mais o compromisso.
6. **Dado** o exame "hemograma" da Ana agendado para 18/06/2027 07:00, **então** Bruno vê só "Compromisso · Ana".
7. **Dado** o resultado do hemograma anexado, **quando** Ana o abre, **então** o "Quem abriu" mostra a Ana, o celular e a hora; Bruno recebe `404` ao pedir o arquivo.
8. **Dado** um exame que sai de "Agendado" para "Pedido", **então** o evento some.
9. **Dado** a regra de privacidade de uma criança, **quando** Ana (responsável) pede as consultas de Davi, **então** recebe todas; Bruno também.

## F2.3 — Vacinas

### Carteira

- A carteira de uma pessoa lista **doses** (`vaccination`): vacina, rótulo da dose ("1ª dose", "reforço"), aplicada em, local, lote, próxima dose em (`next_due_on`).
- Para pessoa com data de nascimento até 19 anos, a API cria as **doses esperadas** do calendário nacional (ADR 0042), sem `applied_on`, com a data esperada contada do nascimento. Para adulto não há dose esperada: registro à mão.
- Registrar a aplicação preenche `applied_on` (padrão: hoje), local e lote, e pode anexar a foto do comprovante (PDF, JPG ou PNG).
- Registrar uma vacina que o calendário não tem ("gripe", "dengue particular") cria uma dose avulsa, com a próxima dose opcional.
- Mudar a data de nascimento recalcula só as doses esperadas ainda não aplicadas.

### Situação (calculada)

| Situação | Quando | Chip |
|---|---|---|
| Aplicada | Tem `applied_on` | "aplicada em 21/05" (sucesso) |
| Prevista | Data esperada no futuro | "prevista para 21/07" |
| Vence em breve | Até 30 dias para a data esperada | "em 12 dias" (atenção) |
| Atrasada | Data esperada passou sem aplicação | "atrasada · era para 21/07" (erro), com a data em que a dose devia ter sido aplicada |

### Agenda e aviso

- Para cada vacina com dose pendente, só a **próxima** dose vira evento de saúde na agenda ("Vacina · [vacina]", dia todo), com `health_person_id`. Ao registrar a aplicação, o evento some e nasce o da dose seguinte, se houver (ADR 0042).
- Para a dose pendente de hoje em diante, a API cria o lembrete, que toca na data esperada: `origin = expiry` (canal "Avisos", 09:00) para os responsáveis; para adulto, só para ele. Não há repetição (`../07-lembretes.md`).
- Mascaramento como o da consulta.

### Impressão

- Web: "Imprimir carteira de vacinação", A4: vacinas aplicadas com data, lote e local, e as próximas doses. Rodapé: "Conferir com o posto ou o pediatra. O Nosso Lar não substitui a carteira oficial."

### Telas

- **App — Vacinas** dentro do perfil: agrupado por vacina; cada linha mostra as doses com chip. Tocar na dose abre "Registrar aplicação".
- "Abrir a carteira" (Agenda e Lembretes) abre a carteira, não o registro da dose. O aviso aparece também no Hoje, e os avisados dele só podem ser quem vê a saúde da pessoa. Na web, com a trava vencida, o aviso de vacina some do Hoje e de Lembretes até a senha ser confirmada.
- O aviso de vacina de adulto, na tela de bloqueio, mostra só "Lembrete · [nome]", como o evento de saúde; o de criança vai completo.
- **Web — Vacinas**: tabela, filtro por situação ("Atrasadas"), "Imprimir".
- A tela diz: "Doses esperadas seguem o Calendário Nacional de Vacinação. Confira com o pediatra."

### Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Adulto sem vacinas | "Nenhuma vacina registrada. Use + para guardar as que você tem em mãos." |
| Criança fora da faixa (20 anos) | A carteira vira só registro, sem doses esperadas |
| Sem data de nascimento | "Sem a data de nascimento não dá para prever as doses. Preencha em Família." |

### Critérios de aceite

1. **Dado** Clara nascida em 21/07/2017, **quando** a carteira é aberta, **então** tem as doses esperadas do calendário até os 19 anos, 12 já aplicadas e as demais previstas, e as com data passada e sem registro estão "atrasadas".
2. **Dado** a próxima dose prevista para 21/07/2027, **quando** Ana abre a agenda, **então** vê o evento "Vacina · [vacina]" nesse dia, e só um evento por vacina.
3. **Dado** Ana registra a aplicação, **então** o evento some e nasce o da dose seguinte.
4. **Dado** a data esperada de uma dose chegou sem registro, **então** Ana e Bruno recebem o aviso no canal "Avisos", uma vez.
5. **Dado** Ana é adulta (38 anos), **então** a carteira dela não tem doses esperadas.
6. **Dado** a data de nascimento de Davi muda, **então** as doses aplicadas não mudam e as esperadas são recalculadas.
7. **Dado** a carteira de Clara impressa, **então** tem as aplicadas e as próximas doses e a frase de conferência.
8. **Dado** Bruno (outro adulto, não responsável de Helena), **quando** pede a carteira de Helena, **então** recebe `404`.

## F2.4 — Remédios, doses e reforço

### Remédio

| Campo | Regra |
|---|---|
| Pessoa | Obrigatório |
| Nome | Obrigatório, 1 a 60 caracteres |
| Dose | Texto livre: "250 mg", "5 ml" |
| Horários | Horas fixas do dia (`times`), ao menos um; vazio se "se precisar". Horários **fixos do relógio**: uma dose dada atrasada não move as seguintes |
| Se precisar | `as_needed`: sem horário e sem toque; opcional `min_interval_hours` |
| Início e fim | `starts_on`, `ends_on` ou "uso contínuo" (`continuous`); um dos dois |
| Quem receitou | Profissional ligado à pessoa (opcional) |
| Avisados | Por padrão os responsáveis da criança, ou só o próprio adulto. Adulto não tem outro adulto como avisado (ADR 0019) |

- A receita (anexo e validade) fica fora da F2; quem quiser guarda como Documento comum.
- "Encerrar remédio" grava `ended_at` (o instante) e `ends_on = hoje` (ou mantém o fim, se já tinha passado): nenhum horário depois dele toca, nem os de hoje. O histórico de doses fica.
- O remédio cria o lembrete `origin = medication` com os horários (`../07-lembretes.md`). Editar horário ou avisados ajusta o lembrete; apagar o remédio apaga o lembrete, as marcas e as doses registradas. Antes de apagar, a tela diz: "Apaga também as N doses registradas. Para guardar o histórico, use Encerrar." (decisão de 11/12/2026).
- Um remédio tem um lembrete só, a vida toda; no "se precisar" ele existe, mas não tem horário e não toca. Esse lembrete não se pausa e usa sempre o fuso da casa. Quem vê a saúde da pessoa vê o lembrete, mesmo fora dos avisados, para poder voltar a eles.
- Mudar os responsáveis refaz os avisados com todos os que podem.

### Dose

- Uma dose é cada horário de cada dia do remédio. Só se acrescenta (`taken`, `skipped`, `missed`).
- Os horários não são gravados um a um: o celular, o site e a casa os calculam a partir do remédio. Grava-se só o que aconteceu.
- Um registro errado se apaga pelo histórico (quem vê a saúde da pessoa, com confirmação). Apagar não reabre o alarme: a marca `done` fica.
- `missed` só a casa grava, uma vez, 30 minutos depois do horário sem `taken` nem `skipped`. Um "Tomei" ou "Não tomou" posterior vale mais que ele.
- Alarme, "Tomei" (funciona travado), "Adiar 10 min", reforço aos 30 minutos para todos os avisados, "esquecida", dois "Tomei" para a mesma dose: tudo como `../07-lembretes.md`. Esta spec não repete.
- Nas telas, "Tomei" e "Não tomou" aparecem a partir de 30 minutos antes do horário. Na web, antes de gravar, as doses são buscadas de novo: se outro já registrou, a tela só se atualiza.
- Na F2.4, a dose "esquecida" aparece na tela do remédio e em Lembretes; no Hoje ela chega com o cartão "Remédios" (F2.5).
- "Não tomou" registra `skipped`.
- Remédio "se precisar": botão "Dei uma dose agora" registra `taken` com a hora; a tela mostra a última dose e o intervalo mínimo, se houver. Dar de novo antes do intervalo mínimo mostra o aviso "Faz 2 h da última. O intervalo é de 6 h." e pede confirmação.
- Notificação na tela de bloqueio: adulto mostra "Lembrete · [nome]", sem o remédio; criança mostra completo para os responsáveis (`../06-seguranca.md`).

### Ficha

O cartão "Remédios em uso" da ficha de emergência mostra os remédios (inclusive os "se precisar") já começados, não encerrados e com fim hoje, futuro ou contínuo. Todo adulto vê, também na ficha de outro adulto, **só nome e dose** (decisão de 11/12/2026); a casa calcula a lista e não manda datas nem horários.

### Telas

- **App — Remédios** dentro do perfil: lista de "Em uso" e "Encerrados". Linha: nome, dose, próximos horários e a próxima dose com chip.
- **App — Remédio**: dados, doses de hoje (tomada com quem e quando, esquecida em vermelho), histórico, "Encerrar", "Apagar".
- **Web — Remédios**: tabela e histórico de doses por dia; marcar "Tomei" pela web é permitido, e o reforço só toca nos celulares.

### Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Sem remédios | "Nenhum remédio em uso. Use + para registrar." |
| Dose esquecida | "Dose das 15:00 esquecida" (erro, ícone e texto) |
| Dose dada duas vezes | "Duas doses das 15:00: Ana às 15:02 e Bruno às 15:05" |
| Sem horário e sem "se precisar" | "Defina um horário ou marque 'se precisar'." |
| Fim antes do início | "O fim precisa ser depois do início." |

### Critérios de aceite

1. **Dado** amoxicilina de Davi às 07:00, 15:00 e 23:00 de 08/06 a 15/06/2027, avisados Ana e Bruno, **quando** chega 15:00, **então** o alarme toca nos dois celulares, mesmo em modo avião e travado.
2. **Dado** Ana toca "Tomei" às 15:12, **então** o celular do Bruno cancela o alarme e a notificação vira "Tomado às 15:12 · Ana".
3. **Dado** ninguém marca em 30 minutos, **então** o reforço toca nos dois e a dose fica "esquecida" no Hoje e na tela do remédio.
4. **Dado** Bruno sem rede, **então** o reforço toca nele mesmo depois do "Tomei" da Ana, com o aviso de talvez já ter sido dado.
5. **Dado** dois "Tomei" para a mesma dose, **então** os dois ficam registrados e o histórico mostra os dois.
6. **Dado** a Ana toma remédio dela, **então** só ela é avisada e Bruno não vê o remédio nem a dose, a não ser o nome e a dose na ficha dela; a tela de bloqueio mostra "Lembrete · Ana".
7. **Dado** remédio "se precisar" com intervalo de 6 h e a última dose há 2 h, **então** a tela avisa e pede confirmação.
8. **Dado** Ana encerra o remédio, **então** os lembretes futuros somem e o histórico fica.
9. **Dado** Davi tem remédio em uso, **então** a ficha dele mostra nome e dose; do remédio da Ana, Bruno vê na ficha dela só nome e dose.
10. **Dado** a hora de um "Tomei" atrasado, **então** os horários seguintes continuam fixos no relógio.

## F2.5 — Hoje e tarefa a partir de um aviso

### Cartão de remédios no Hoje

- Cartão "Remédios": as doses de hoje das pessoas que o usuário pode ver (as próprias e as das crianças), em ordem de hora, com "Tomei". Dose esquecida em destaque.
- Entrada de saúde no cartão "Hoje": compromissos de saúde do dia (completos para quem vê, mascarados para o outro adulto) e doses de vacina atrasadas.
- Cartão só aparece quando há algo e o usuário pode ver (`../modulos/hoje.md`).

### Criar tarefa a partir de um aviso de saúde

- Num aviso de saúde (vacina atrasada, receita vencendo fora da F2, exame pedido há muito tempo), o botão "Criar tarefa" abre uma tarefa nova com título pré-preenchido ("Marcar o pediatra", "Dar a dose de [vacina]") e o aviso como origem. O título nunca traz dado de saúde de adulto para quem não podia ver.
- A tarefa é comum: segue a regra de tarefas. Por ser texto de tarefa, ela é vista por todos os adultos, então para um adulto o título é neutro ("Marcar consulta") e sem nome de remédio.

### Telas

Cartão no Hoje e botão no aviso; sem tela nova. Os detalhes de cada um estão em `hoje.md`.

Decisões de 11/12/2026: o aviso de origem da tarefa é sempre gravado e a casa o esconde de quem não vê aquela saúde; o cartão de remédios do app não pede a trava, abrir o remédio pede, e a captura de tela fica bloqueada com linha de saúde à vista; na web o cartão some com a trava vencida.

### Critérios de aceite

1. **Dado** doses de Davi às 15:00 e uma consulta da Ana às 14:00, **quando** Bruno abre o Hoje, **então** vê as doses de Davi e "Compromisso · Ana", e nenhum dado da consulta.
2. **Dado** uma dose esquecida, **então** aparece em destaque e "Tomei" a registra com a hora real.
3. **Dado** uma vacina atrasada da Clara, **quando** Ana toca "Criar tarefa", **então** a tarefa nasce com título pré-preenchido e ligada ao aviso.
4. **Dado** um aviso de saúde da Ana, **quando** ela cria a tarefa, **então** o título é neutro e não traz o nome do remédio ou exame.
5. **Dado** Bruno sem nenhuma pessoa com saúde para ver, **então** o cartão de remédios não aparece.

## F2.6 — Episódio de febre

Depende da F2.4: o gráfico marca a hora de cada remédio dado. ADR 0043.

### Episódio

- Um **episódio de febre** (`fever_episode`) é aberto por quem vê a saúde da pessoa (criança ou adulto) e fica aberto até alguém tocar "Encerrar episódio". Só há um aberto por pessoa.
- Ao abrir: pessoa, primeira medição (obrigatória, para o episódio já nascer com um ponto), intervalo entre medições (padrão 60 min; 15 a 240) e uma nota opcional ("começou depois da escola").
- Encerrar guarda a hora (`ended_at`). Episódio encerrado continua na lista e no gráfico, como histórico. Reabrir só pela "Nova febre" (um episódio novo).
- O app **sugere** encerrar depois de 3 medições seguidas abaixo de 37,8 °C. Não encerra sozinho (ADR 0043).

### Medição de temperatura

- É uma `measurement` do tipo `temperature_c` ligada ao episódio (`episode_id`): valor em °C com uma casa (30,0 a 45,0), hora (padrão: agora; dá para mudar), local (axilar, boca, ouvido, testa ou reto; opcional) e quem registrou. Só se acrescenta; erro de digitação se corrige apagando e registrando de novo.
- 37,8 °C é a linha de febre dos gráficos (constante do app, não configurável). O app marca o que está em/acima dela; não diz gravidade nem o que fazer.

### Remédio no episódio

- As doses `taken` de qualquer remédio da pessoa entre `started_at` e agora aparecem sozinhas no gráfico como marcas verticais com a hora e o nome ("Paracetamol 15:02 · Ana"). Não há ligação à mão.
- Atalho no episódio: "Dei remédio" abre os remédios da pessoa (inclusive "se precisar") e registra a dose pela regra de F2.4, com o aviso do intervalo mínimo.

### Alerta de medir

- Depois de cada medição, o app agenda o próximo alarme para `última medição + intervalo`, em todos os celulares dos avisados (os mesmos das doses: responsáveis da criança; só o próprio, no adulto). É alarme local, funciona em modo avião e com o celular travado (ADR 0008, `../07-lembretes.md`).
- Quando um avisado registra uma medição, os outros celulares cancelam o alarme atual e reagendam o próximo a partir dela.
- Se ninguém registra, o alarme repete a cada 10 minutos até alguém registrar, adiar ou encerrar o episódio. "Adiar 10 min" é só neste celular.
- Texto do alarme: "Medir a temperatura de Davi" (criança, completo para os responsáveis) ou "Lembrete · Ana" na tela de bloqueio do adulto (`../06-seguranca.md`). "Registrar" pede o PIN; o valor não é gravado sem PIN.
- Alterar o intervalo reagenda o próximo alarme.
- Sem rede, cada celular agenda a partir da última medição que conhece; pode tocar a mais, o que é aceitável ("melhor tocar a mais"), com o aviso "Sem conexão: talvez alguém já tenha medido."

### Gráfico e tendência

- Eixo do tempo, desde o início do episódio; eixo da temperatura em °C; linha de 37,8 °C; pontos ligados das medições; marcas verticais das doses de remédio.
- **Tendência** (texto, sem diagnóstico): compara as últimas três medições. Diferença de pelo menos 0,3 °C entre a primeira e a última: "subindo" ou "caindo" com o número ("caindo, −0,6 °C em 2 h"); menos que isso: "estável". Com menos de 3 medições: "poucas medições para ver a tendência".
- Cada medição tocada mostra hora, valor, local e quem registrou.

### Histórico

- "Febres" no perfil de saúde: lista dos episódios (mais novo primeiro) com início, duração, temperatura mais alta e quantidade de doses. Tocar abre o gráfico daquele episódio, que fica para sempre (até apagar a pessoa ou o episódio).
- Apagar um episódio apaga as medições dele; as doses de remédio ficam.

### Hoje

Episódio aberto aparece no Hoje das pessoas que o usuário vê: "Febre de Davi · última medição 38,4 °C às 14:00 · próxima 15:00", com "Registrar".

### Telas

- **App — Febre** dentro do perfil: cartão do episódio aberto (último valor, tendência, próximo alarme), gráfico, "Registrar temperatura", "Dei remédio", "Encerrar"; abaixo, "Febres anteriores".
- **Web — Febre**: o mesmo, com o gráfico maior e a tabela de medições.

### Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhum episódio | "Nenhuma febre registrada de Davi." + "Nova febre" |
| Já existe episódio aberto | "Davi já tem uma febre aberta desde 08:30." + "Abrir" |
| Valor fora de 30 a 45 | "Confira o valor: use entre 30,0 e 45,0 °C." |
| Hora no futuro | "A hora precisa ser agora ou antes." |
| Sugestão de encerrar | "Três medições seguidas abaixo de 37,8 °C. Encerrar o episódio?" |
| Sem rede | "Sem conexão: talvez alguém já tenha medido. Confira antes." |

### Critérios de aceite

1. **Dado** Ana abre um episódio de Davi com 38,6 °C às 14:00 e intervalo de 60 min, **então** os celulares de Ana e Bruno tocam às 15:00, em modo avião e travados.
2. **Dado** Bruno registra 38,1 °C às 15:04, **então** o celular da Ana cancela o alarme de 15:00 e agenda o próximo para 16:04.
3. **Dado** ninguém registra, **então** o alarme repete às 15:10, 15:20 e assim até alguém registrar ou encerrar.
4. **Dado** Ana registra paracetamol às 14:20 pela F2.4, **então** o gráfico mostra uma marca às 14:20 com o nome do remédio e quem deu, sem nada ligado à mão.
5. **Dado** medições de 38,9 (14:00), 38,4 (15:00) e 37,9 (16:00), **então** a tendência diz "caindo, −1,0 °C em 2 h".
6. **Dado** três medições abaixo de 37,8 em sequência, **então** o app sugere encerrar e não encerra sozinho; os alarmes continuam até o encerramento.
7. **Dado** Ana encerra, **então** os alarmes de todos os celulares cessam e o episódio aparece em "Febres anteriores" com o gráfico.
8. **Dado** Bruno (não responsável de Helena), **quando** pede os episódios de Helena, **então** recebe `404`.
9. **Dado** Ana com febre, **então** só ela é avisada e Bruno não vê o episódio; a tela de bloqueio mostra "Lembrete · Ana".
10. **Dado** o episódio da Ana, **quando** o alarme toca com o celular travado, **então** "Registrar" pede o PIN e nada é gravado sem ele.
11. **Dado** duas medições registradas na mesma hora por celulares diferentes, **então** as duas ficam e o gráfico mostra as duas.

## F2.7 — Peso e altura

Vale para adultos e crianças. Reaproveita a `measurement` e o gráfico da febre. Ainda sem Health Connect, que vem na F3 (ADR 0020).

### Registro

- Peso (kg, até três casas, de 0,5 a 400) e altura (cm, uma casa, de 20 a 250), com data e hora (padrão: agora). Cada registro é uma `measurement` do tipo `weight_kg` ou `height_cm`, `source = manual`. Só se acrescenta; erro se corrige apagando e registrando de novo.
- Peso e altura podem ser registrados juntos ("Medi hoje") ou separados.
- Por quem vê a saúde da pessoa (`../02-permissoes.md`): o adulto, só o próprio; o responsável, o da criança.

### Gráfico e histórico

- Para cada pessoa: gráfico de peso e gráfico de altura no tempo, com seletor de período (3 meses, 1 ano, tudo) e a variação ("+0,4 kg em 30 dias").
- Lista de registros (mais novo primeiro) com valor, data e quem registrou; apagar pede confirmação.
- Em criança, o gráfico é só o dela. Sem curvas de referência da OMS, sem percentis e sem dizer se está "abaixo" ou "acima": o app registra, não interpreta. (Futuro: ADR novo.)
- Adulto: peso, sem IMC e sem meta (por ora).
- Não há lembrete de se pesar (por ora).

### Telas

- **App — Peso e altura** dentro do perfil: cartão com o último valor e a variação, gráfico, "Registrar", "Histórico".
- **Web — Peso e altura**: gráfico maior, tabela.

### Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhum registro | "Nenhum peso de Clara ainda." + "Registrar" |
| Só um registro | "Com mais um registro aparece a linha." |
| Valor fora da faixa | "Confira o valor: peso de 0,5 a 400 kg." |
| Hora no futuro | "A hora precisa ser agora ou antes." |

### Critérios de aceite

1. **Dado** Ana registra 24,3 kg e 1,28 m (128,0 cm) de Clara em 10/06/2027, **então** os dois aparecem no histórico, no gráfico e no celular do Bruno depois do sync.
2. **Dado** três pesos de Clara em datas diferentes, **então** o gráfico os liga em ordem de data, e a variação é calculada entre o primeiro e o último do período.
3. **Dado** Ana registra o próprio peso, **então** Bruno recebe `404` ao pedir as medições dela e o peso não chega ao celular dele.
4. **Dado** Bruno é responsável de Clara, **então** ele vê e registra o peso dela.
5. **Dado** um registro apagado por engano, **então** some do gráfico e do histórico dos dois celulares.
6. **Dado** 0,3 kg (fora da faixa), **então** o app recusa com a frase do estado de erro.
7. **Dado** dois celulares registram o peso na mesma hora, **então** os dois ficam.

## Fora desta fase

- Valores de exames e gráficos (ADR 0021).
- Receita anexada e aviso de validade da receita (fica para depois, como Documento comum).
- "Marcar retorno" na consulta.
- Vacinas de adulto e idoso no calendário e vacinas só da rede particular (ADR 0042).
- Compartilhar saúde entre adultos (ADR 0019).
- Pressão, glicose, passos, sono, leitura do Health Connect e diário alimentar (F3).
- Curvas de crescimento da OMS e percentis; IMC e meta de peso; lembrete de se pesar.
- Termômetro ligado ao celular (Bluetooth); o valor é digitado.
- Imprimir o episódio de febre e o gráfico de peso para levar ao médico.
- Orientação médica: o app lembra e guarda, não aconselha dose, esquema, nem diz se uma febre ou um peso é grave.

## Pontos para o plano de cada fatia

- **F2.1:** resolvido no ADR 0044 (cópia só da ficha, em arquivo cifrado à parte, apagada ao desligar, no `revoke` e ao sair).
- **F2.2:** resolvido: `access_log.kind = exam_file` no contrato e no modelo. Decisões menores tomadas no plano: o evento só nasce se a consulta é futura (mantém-se depois, mesmo no passado); o exame sai do evento ao deixar "Agendado" para qualquer outro estado; a criança com login vê os eventos de saúde de outros mascarados; quem não vê a saúde da pessoa não pode pôr "avisar" no compromisso; os eventos "saúde" que já existiam antes da F2.2 ficam como estão (não viram consultas). O profissional em uso por uma consulta ou exame responde `409 in_use`. Na web e no app (F2.2b): "Avisar" só aparece no detalhe do evento de saúde completo (e o app só o mostra depois que a casa cria o evento); voltar o exame para "Pedido" apaga a data agendada; `GET /attachments` sem `owner_id` não traz arquivo de saúde (a lista de Documentos não tropeça em `health_locked`) e a casa confere "avisar" também no evento de saúde; o app só registra a abertura do resultado do exame (a tela "Quem abriu" existe só na web); na tela de bloqueio, o alarme de evento de saúde de adulto mostra só "Lembrete · [nome]" (o Android só troca o título quando o usuário escolheu ocultar conteúdo sensível na tela de bloqueio; com "mostrar tudo" a plataforma exibe o título completo). Decisão do Warley (09/12/2026): a trava de 15 minutos não precisa mascarar o evento de saúde para o dono em `GET /events` nem na busca.
- **F2.3:** resolvido: o calendário está em `server/src/modules/health/vaccination-calendar.ts` e em `saude-calendario-vacinal.md`, que o Warley confere antes de a fatia ficar "Pronta". Decisões menores tomadas no plano: só dose de hoje em diante ganha evento e aviso novo; a dose que passa da data mantém o evento dela até ser registrada, e só então nasce o da seguinte; a dose do calendário não se apaga; aplicação com data futura é recusada; a próxima dose de uma avulsa se encerra quando há aplicação mais nova da mesma vacina; o comprovante não entra no "Quem abriu"; dose pendente com comprovante guardado não é apagada ao recalcular.
- **F2.4:** resolvido: `min_interval_hours`, `missed` e `ended_at` estão no modelo. Decisões menores tomadas no plano: o reforço é um segundo toque com etiqueta própria e a mesma chave de ocorrência; "sem conexão" é o último sync ter falhado ou o último bom ter mais de 15 minutos; em viagem o horário toca na hora local, com a chave no fuso da casa; "fim depois do início" aceita o mesmo dia; remédios ficam fora da busca.
- **F2.6:** se "Registrar" na notificação pode aceitar o valor digitado ali mesmo (resposta direta do Android) sem abrir o app, mantendo o PIN para o detalhe; e como o alarme repetido a cada 10 minutos convive com o modo "Não perturbe". O gráfico é um componente comum com o da F2.7.
- **F2.7:** gravação do peso com três casas (bebê) e o encaixe com a F3 quando o Health Connect trouxer o mesmo tipo de medição (`source` e `hc_record_id` já existem).
