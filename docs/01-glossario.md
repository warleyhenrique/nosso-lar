# Glossário

Status: v1.0 (04/12/2026). Substitui o `glossario.md` v0.1 de 30/11.

Um termo, um significado. Se um termo mudar aqui, muda no código, nos testes, nas telas e nos outros docs no mesmo commit. Termo novo entra aqui antes de entrar no código. A coluna "No código" é o nome em inglês usado em tabelas, tipos e rotas.

## Família e acesso

| Termo | No código | Significado |
|---|---|---|
| **Família** | `family` | Todos os dados de um servidor. Existe uma só (ADR 0002), então não há `family_id` nas tabelas. |
| **Nome da casa** | `home_name` | Como a casa se apresenta ao celular que vai parear. |
| **Pessoa** | `person` | Alguém da família ou de fora (avó, padrinho) com dados cadastrados. Não precisa ter login. |
| **Usuário** | `user` | Pessoa com login. Todo usuário é uma pessoa; nem toda pessoa é usuário. |
| **Papel** | `role` | O que um usuário pode fazer: `admin`, `member` (membro) ou `child` (criança). Fixo por usuário. |
| **Admin** | `admin` | Adulto que administra: cria usuários, redefine senhas, revoga celulares, vê o estado do servidor. |
| **Membro** | `member` | Adulto com acesso a tudo, menos administração e saúde dos outros adultos. |
| **Criança** | `child` | Usuário com acesso restrito: agenda, compras e as próprias tarefas. Só no app. |
| **Responsável** | `guardian` | Adulto que responde por uma pessoa (em geral, um filho). Vê e edita a saúde dela e é avisado dos remédios dela. Uma pessoa pode ter vários. |
| **Dono do perfil** | `owner` | O próprio adulto, no caso do perfil de saúde dele. Criança não é dona do próprio perfil. |
| **Grupo** | `group` | Rótulo com nome para juntar pessoas ("filhos", "avós"). Filtra e atribui; não dá nem tira permissão (ADR 0013). |
| **Parentesco** | `kinship` | Texto livre que diz o que a pessoa é na família ("avó materna"). |
| **Foto de perfil** | `photo_sha256` | Imagem quadrada de até 512 px de uma pessoa. Guardada no mesmo depósito dos arquivos, mas não é um Arquivo: não tem miniatura nem histórico de acesso (ADR 0037). |
| **Login** | `login` | Nome de usuário com que se entra: minúsculas, números e ponto. |
| **Senha temporária** | `temporary_password` | Senha gerada pelo servidor, mostrada uma vez, que a pessoa troca no primeiro acesso. |
| **Sessão web** | `web_session` | Uma entrada aberta no site, num navegador. Fecha por tempo ou ao sair. |
| **Espera por tentativas** | `login_throttle` | Tempo em que um login não aceita nova tentativa, depois de vários erros seguidos. |
| **Celular pareado** | `device` | Um aparelho Android ligado a um usuário depois do primeiro login. Tem token próprio e pode ser revogado. |
| **Token do celular** | `device_token` | Segredo que o celular recebe ao parear e manda em toda chamada. O servidor guarda só o hash. |
| **Desconectar** | `revoke` | Encerrar o acesso de um celular pareado. O app apaga os dados dele na conexão seguinte. É o "revogar" dos ADRs. |
| **PIN** | `pin` | Código numérico curto que destrava o app num celular já pareado. Não vale na web. |
| **Família de exemplo** | `sample_family` | A família fictícia usada em telas, testes e carga inicial. Uma só. |

## Organização da casa

| Termo | No código | Significado |
|---|---|---|
| **Documento** | `document` | Registro de um documento de uma ou mais pessoas (`person_ids`, ao menos uma): tipo, número, validade e, opcionalmente, arquivos. "Toda a família" na tela marca as pessoas cadastradas naquele momento; o documento nunca fica sem pessoa (no evento, lista vazia é a família toda). |
| **Tipo de documento** | `document_type` | Categoria editável (RG, CPF, CNH, passaporte, certidão, carteirinha do plano). Define a antecedência padrão do aviso de validade. |
| **Busca em tudo** | `search` | Janela da web, aberta com Ctrl K, que acha o que o usuário pode ver em todos os módulos. |
| **Arquivo** | `blob` | Conteúdo binário (PDF, JPG, PNG) anexado a um documento, consulta, exame, vacina ou receita. Guardado em disco no servidor (na pasta `files`), identificado pelo hash. |
| **Anexo** | `attachment` | Liga um Arquivo a um item, com nome e posição. O RG de frente e verso tem dois anexos. |
| **Miniatura** | `thumb_sha256` | Imagem pequena de um anexo (a foto reduzida ou a primeira página do PDF). Abrir a miniatura não conta como abrir o arquivo. |
| **Versão anterior** | `previous_blob_id` | O arquivo que um anexo tinha antes da última troca. Só um por anexo. |
| **Manter offline** | `keep_offline` | Marca, por arquivo e por pessoa, guardada na casa: os celulares dessa pessoa mantêm o arquivo baixado mesmo sem ser aberto (ADR 0040). |
| **Limite de espaço** | `file_cache_limit` | Quanto os arquivos podem ocupar num celular. É de cada celular. |
| **Aparência** | `appearance` | Claro, Escuro ou igual ao celular ou computador. É de cada celular e de cada navegador: não sincroniza e não vai para a casa. |
| **Validade** | `expires_on` | Data em que um documento, receita ou vacina vence. |
| **Aviso de validade** | `expiry_notice` | Lembrete criado sozinho N dias antes da validade (ADR 0010). |
| **Evento** | `event` | Item da agenda com data, e hora ou dia todo. |
| **Aniversário** | `birthday` | Evento anual gerado a partir da data de nascimento de uma pessoa. Não é gravado como evento; é calculado. |
| **Repetição** | `recurrence` | Regra simples que faz um evento ou tarefa voltar: diária, semanal, mensal ou anual, com fim opcional (ADR 0009). |
| **Ocorrência** | `occurrence` | Uma das datas em que um evento ou tarefa com repetição acontece. |
| **Ocorrência aberta** | `open_occurrence` | A primeira ocorrência de uma tarefa com repetição, desde o prazo, ainda sem conclusão. É a que a tela mostra. |
| **Exceção** | `exception` | Ocorrência mudada ou cancelada só naquela data ("Só este"). |
| **Etiqueta** | `tag` | Marcador livre em evento ou tarefa ("escola", "saúde", "casa"). Serve para filtrar. Escola é uma etiqueta, não um módulo (ADR 0005). |
| **Aviso de saúde** | `health_notice` | Linha calculada no Hoje: vacina atrasada ou exame pedido há mais de 30 dias. Não é gravada e dela se pode criar uma tarefa. |
| **Aviso de origem** | `source_kind`, `source_id` | A vacina ou o exame de onde uma tarefa foi criada. Só o recebe quem vê a saúde da pessoa. Não é a origem da medição (`source`) nem a do lembrete (`origin`). |
| **Lista** | `list` | Coleção de itens para marcar: compras, farmácia, presentes, mala de viagem. Não guarda tarefas (ADR 0011). |
| **Item** | `list_item` | Uma linha de uma lista, que se marca e desmarca. |
| **Pego** | `checked` | Item já marcado na lista. Fica na seção "Pegos". |
| **Para pegar** | — | Item ainda aberto. O cabeçalho da lista diz "N para pegar, M pegos", na web e no app. Nunca "faltando". |
| **Pedido** | `requested_by_person_id` | Item de lista posto por uma criança. Aparece como "pedido por [nome]". |
| **Favorito** | `favorite` | Item que volta sempre a uma lista ("sempre compramos"). Fica guardado na lista para ser readicionado com um toque. |
| **Uso** | `use_count` | Quantas vezes um favorito foi pego. Só a casa conta. |
| **Tarefa** | `task` | Algo a fazer, com quem faz, prazo, etiquetas e repetição opcionais. Não mora dentro de lista. |
| **Quem faz** | `assignee` | A pessoa ou o grupo que a tarefa espera que a faça. Um ou outro, ou ninguém ("Sem dono"). Não é o Responsável. |
| **Prazo** | `due_date`, `due_time` | O dia, e a hora se houver, até quando a tarefa deve ser feita. |
| **Atrasada** | `overdue` | Tarefa não feita cujo prazo passou. |
| **Feita** | `done` | Tarefa ou ocorrência marcada. As recentes ficam na seção "Feitas", que mostra também as puladas. |
| **Conclusão** | `task_completion` | O registro de que uma ocorrência de uma tarefa com repetição foi feita ou pulada. |
| **Pulada** | `skipped` | Ocorrência tirada da frente sem ter sido feita ("Pular esta"). |
| **Lembrete** | `reminder` | Aviso com data e hora, sobre uma pessoa, que toca no celular de cada avisado. Pode estar ligado a um evento, tarefa, documento ou remédio. |
| **Sobre quem** | `subject_person` | A pessoa de quem o lembrete trata (o filho que toma o remédio). |
| **Avisado** | `recipient` | Usuário em cujo celular o lembrete toca. Um lembrete tem um ou mais avisados (ADR 0008). |
| **Feito** (lembrete) | `done` | Marca que encerra uma ocorrência de lembrete para todos os avisados. |
| **Dispensar** | `dismissed` | Tirar o aviso só para quem dispensou; os outros avisados continuam. |
| **Adiar** | `snooze` | Tocar de novo em 10 minutos, só neste celular. Não sincroniza. |
| **Antecedência** | `lead_minutes` | Quanto antes do evento ou do prazo o lembrete toca. |
| **Hoje** | `today` | Tela inicial do app e da web: o dia do usuário, em cartões. Cada módulo fornece o seu cartão, que só aparece quando o módulo existe. |
| **Cartão** | `card` | Bloco da tela Hoje com o resumo de um módulo. |
| **Frase de situação** | `situationText` | Frase curta embaixo do título de uma tela que conta como as coisas estão: "4 coisas pra hoje." no Hoje (ADR 0045). |
| **A seguir** | `NextUp` | Cartão do Hoje, no app, com o próximo evento com horário ou lembrete de hoje que ainda não começou (ADR 0045). |
| **Grade de módulos** | `homeModules` | Os módulos fora da barra de baixo, em quadrados com uma contagem curta, depois dos cartões do Hoje no app (ADR 0045). |
| **Folha de formulário** | `FormSheet` | Formulário de criar ou editar que sobe de baixo sobre a tela, com o botão principal embaixo (ADR 0045). Não é a folha do "Adicionar" (`AddSheet`), que só lista opções. |

## Saúde (fase 2)

| Termo | No código | Significado |
|---|---|---|
| **Perfil de saúde** | `health_profile` | Os dados privados de saúde de uma pessoa (restrições alimentares e, nas próximas fatias, o resto). Um por pessoa. Os campos da ficha ficam na ficha de emergência. |
| **Ficha de emergência** | `emergency_card` | Tipo sanguíneo, alergias, condições, plano de saúde e contatos de emergência de uma pessoa, sempre no celular de qualquer adulto. Nunca mostra exames. A "ficha sem login" é a opção, só para criança, de abrir na tela de PIN (ADR 0044). |
| **Evento de saúde** | `event` com `health_person_id` | Evento da agenda criado pela casa a partir de uma consulta, exame agendado ou vacina com dose pendente. Não se edita na agenda. Quem não vê a saúde da pessoa o vê como "Compromisso · [nome]", sem local, notas nem etiquetas. |
| **Carteira de vacinação** | `vaccination` | As doses de vacina de uma pessoa: as esperadas e as avulsas. |
| **Dose esperada** | `vaccination` com `calendar_key` | Dose do calendário nacional, criada pela casa a partir do nascimento (ADR 0042). Não se apaga. |
| **Dose avulsa** | `vaccination` sem `calendar_key` | Dose registrada à mão, de vacina que o calendário não traz ou de adulto. |
| **Situação da dose** | calculada | Aplicada, prevista, vence em breve (até 30 dias) ou atrasada. "Dose" sozinha é de remédio; na vacina, "dose de vacina". |
| **Profissional de saúde** | `health_professional` | Médico, dentista ou outro profissional: nome, especialidade, telefone, local. Ligado a uma ou mais pessoas e visto só por quem vê a saúde delas (ADR 0041). |
| **Consulta** | `appointment` | Ida a um profissional: data, motivo, anotações e anexos. A futura aparece na agenda. |
| **Retorno** | `follow_up` | Consulta futura marcada a partir de outra. |
| **Exame** | `exam` | Exame de uma pessoa, com estado (pedido, agendado, feito, resultado recebido) e o PDF do resultado. Sem valores digitados (ADR 0021). |
| **Vacina** | `vaccination` | Uma dose de vacina aplicada ou prevista, na carteira de vacinação da pessoa. |
| **Remédio** | `medication` | Medicamento em uso por uma pessoa: dose, horários, início, fim ou uso contínuo, quem receitou, receita. |
| **Se precisar** | `as_needed` | Remédio sem horário fixo; registra-se a dose quando é tomada. |
| **Receita** | `prescription` | Arquivo e validade da receita de um remédio. |
| **Dose** | `dose` | Um horário de tomar um remédio e o que aconteceu: tomada, pulada ou esquecida. Só se acrescenta. |
| **Tomei** | `taken` | Ação que registra a dose como tomada e para o alarme em todos os celulares avisados. |
| **Encerrar remédio** | `ended_at` | Parar um remédio sem apagar o histórico: nenhum horário depois dele toca. |
| **Dose esquecida** | `missed` | Dose sem "Tomei" nem "Não tomou" 30 minutos depois do horário. |
| **Reforço** | `dose_followup` | Novo toque para todos os avisados quando uma dose não foi marcada em 30 minutos. |
| **Histórico de acesso** | `access_log` | Registro de quem abriu (ou baixou para manter offline) qual exame ou arquivo de documento, de qual celular ou da web, e quando. Aparece como "Quem abriu". |

## Medições e alimentação (fase 3)

| Termo | No código | Significado |
|---|---|---|
| **Medição** | `measurement` | Um valor medido de uma pessoa num instante: temperatura, peso e altura (desde a F2) e, na F3, pressão, glicose, passos, sono, calorias gastas. Só se acrescenta. |
| **Episódio de febre** | `fever_episode` | Período aberto por alguém para acompanhar a febre de uma pessoa: medições de temperatura, alarme de medir a cada X minutos e gráfico com a hora dos remédios. Fica no histórico depois de encerrado (ADR 0043). |
| **Intervalo de medição** | `interval_minutes` | Minutos entre uma medição de febre e o alarme da próxima. |
| **Origem** | `source` | De onde veio uma medição: digitada ou Health Connect (com o app de origem). |
| **Fonte preferida** | `preferred_source` | Para cada tipo de medição, o app de origem que vale quando há mais de um, para não somar duas vezes. |
| **Health Connect** | `health_connect` | O hub de dados de saúde do Android. O app lê dele e grava nele. |
| **Diário alimentar** | `food_diary` | As refeições de uma pessoa num dia. |
| **Refeição** | `meal` | Café da manhã, almoço, jantar ou lanche de um dia, com os alimentos e porções. Só se acrescenta e se corrige. |
| **Alimento** | `food` | Item da base de alimentos: TBCA, Open Food Facts ou cadastro da casa. |
| **Porção** | `serving` | Quantidade de um alimento numa refeição, em gramas ou em medida caseira. |
| **Medida caseira** | `household_measure` | Colher, concha, fatia, unidade, com o peso em gramas. |
| **Refeição salva** | `saved_meal` | Conjunto de alimentos reusado ("meu café de sempre"). |
| **Entrada rápida** | `quick_entry` | Refeição registrada só com o número de calorias. |
| **Meta diária** | `daily_goal` | Calorias, e opcionalmente proteína, carboidrato e gordura, por pessoa. |

## Sincronização e servidor

| Termo | No código | Significado |
|---|---|---|
| **Sincronização** | `sync` | Troca de mudanças entre o banco local do celular e o servidor. A web não sincroniza: lê e grava direto na API. |
| **Estado da conexão** | — | Faixa que diz ao usuário onde está. Web: "Conectado à casa" ou "Sem conexão com a casa". App: "Sem conexão com a casa. N mudanças esperando a VPN." (sem rede, tudo gravado no celular e à espera de sincronizar) e "Sincronizado às HH:MM". Nunca "Offline ok". |
| **Registro de mudanças** | `change_log` | Tabela do servidor onde cada mudança aceita ganha um número sequencial. |
| **Mudança** | `change` | Uma criação, edição ou exclusão de um item, com só os campos mudados. |
| **Envio** | `sync_push` | A parte do sync em que o celular manda as mudanças pendentes, antes do pull. A rota é `/sync/push`; apesar do nome no código, não é o push. |
| **Mudança pendente** | `pending_change` | Mudança gravada no celular que o servidor ainda não aceitou nem rejeitou. |
| **Valor confirmado** | `confirmed` | O último valor de um campo aceito pelo servidor. O app volta para ele se a mudança for rejeitada. |
| **Lote** | `batch` | As mudanças mandadas num mesmo envio. |
| **Mudança aplicada** | `applied_change` | Memória do servidor das mudanças já aceitas, para responder igual quando chegam de novo. |
| **Rejeição** | `rejection` | Resposta do servidor que recusa uma mudança, com o motivo. |
| **Cursor** | `cursor` | O último número do registro de mudanças que um celular já recebeu. |
| **Versão** | `version` | Número do registro de mudanças que gravou um campo pela última vez. Decide conflitos (ADR 0012). |
| **Exclusão lógica** | `deleted_at` | Marca de que um registro foi apagado, para a exclusão chegar aos outros celulares. O conteúdo é apagado de verdade; fica só a marca (ADR 0028). |
| **Versão do app** | `app_release` | O APK publicado na casa: o número da versão, o nome e o resumo do arquivo. Os celulares atualizam por ele (ADR 0029). |
| **Sync seletivo** | `scoped_sync` | Cada celular só recebe o que o usuário dele pode ver. |
| **Só acréscimo** | `append_only` | Tipo de registro que nunca é editado por duas pessoas: medições, doses, histórico de acesso. Não passa pela regra de conflito. |
| **Push** | `push` | Mensagem do servidor ao celular pelo servidor ntfy dentro da VPN (padrão UnifiedPush). Acelera sync e "tomei"; nunca é a única forma de avisar (ADR 0026). |
| **Distribuidor** | `distributor` | O app que mantém a conexão com o ntfy e entrega o push ao Nosso Lar: o app ntfy, instalado em cada celular. |
| **Endereço de push** | `push_endpoint` | Endereço que o distribuidor dá a um celular pareado, no ntfy da casa, para o servidor avisá-lo. |
| **Arquivo de situação** | `status_file` | Arquivo que o script de backup grava e a API só lê, para mostrar o último backup e o disco ao admin. |
| **Cópia de backup** | `snapshot` | O que um backup guardou num destino (B2 ou HD), como estava naquela hora. |
| **Teste de restauração** | `restore_test` | Restaurar a última cópia num banco descartável para conferir que ela serve. |
