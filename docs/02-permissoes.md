# Permissões

Status: v1.0 (04/12/2026). Base: ADRs 0001, 0007, 0013, 0017, 0019.

Quem pode ver e fazer o quê. Duas regras se somam:

1. **Papel** (`admin`, `member`, `child`): vale para tudo.
2. **Dono e responsáveis**: vale só para a saúde (fase 2 em diante) e para quem é avisado dos lembretes de uma pessoa.

Não existe visibilidade item a item nem permissão por grupo.

## Onde a regra vive

- A API decide. Toda rota checa a permissão antes de ler ou gravar, e devolve 404 (não 403) para o que o usuário não pode ver, para não revelar que existe.
- O sync seletivo usa a mesma função da API para decidir o que cada celular recebe (`05-sync.md`).
- O app e a web só escondem botões. Esconder botão nunca é a proteção.
- Cada linha das tabelas abaixo tem pelo menos um teste automatizado na API com a família de exemplo, e um teste do sync que confere que o celular da criança não recebe o que não pode ver.

## Papéis

| Papel | Quem | App | Web |
|---|---|---|---|
| `admin` | Adulto que administra. Pode haver mais de um | Sim | Sim |
| `member` | Outro adulto | Sim | Sim |
| `child` | Filho com login (fase 4) | Sim | Não |

Pessoa sem login não entra em lugar nenhum. É só cadastrada.

## Matriz da fase 0 e 1

V = vê, C = cria, E = edita, A = apaga, — = nada.

| Módulo / ação | admin | member | child |
|---|---|---|---|
| Pessoas (todas, inclusive de fora) | V C E A | V C E | V (só nome, apelido, foto, aniversário e cor) |
| Grupos | V C E A | V C E A | V |
| Usuários: criar, mudar papel, desativar | V C E A | — | — |
| Usuários: redefinir a senha de outro | Sim | — | — |
| Responsáveis de uma pessoa | V C E A | V | — |
| Celulares pareados de todos: ver, revogar | Sim | Só os próprios | Só os próprios |
| Tipos de documento | V C E A | V C E | — |
| Documentos e seus arquivos | V C E A | V C E A | — |
| Manter offline (só a própria marca) | V C A | V C A | — |
| Histórico de acesso de documentos | V (todos) | V (dos documentos em que é uma das pessoas e dos de quem é responsável por alguma delas) | — |
| Agenda: eventos | V C E A | V C E A | V; C E A só eventos que ela criou |
| Etiquetas | V C E A | V C E A | V |
| Listas de compras (`kind = shopping`) | V C E A | V C E A | V; C item como pedido; edita e apaga só os próprios pedidos; não marca, edita nem apaga item de outros |
| Outras listas | V C E A | V C E A | — |
| Favoritos de uma lista | V C E A | V C E A | V (só de listas de compras) |
| Tarefas | V C E A | V C E A | V só as atribuídas a ela (ou a um grupo dela); marca como feita |
| Lembretes | V C E A (todos em que é avisado ou que criou) | Idem | V os próprios; cria só para si; marca como feito |
| Hoje | Sim, com cartões de administração | Sim | Sim, só com o que ela vê |
| Ajustes do servidor: último backup, B2, HD, teste de restauração e disco; cartão Administração do Hoje (`GET /server/status`) | V | — | — |
| Publicar versão nova do app (APK), só pela linha de comando do servidor | Sim | — | — |
| Busca em tudo (`POST /search`, só na web): o que a pessoa vê, casando só nos campos que ela vê; o número do documento nunca casa | V | V | V (pelo celular; sem tela) |
| Ver e baixar a versão do app (`GET /app/release`, `GET /app/latest.apk`) | Sim | Sim | Sim |

Notas:

- **Usuários**: o "—" vale para ver login e papel e para mudar qualquer coisa. Todos recebem quais pessoas têm acesso, para mostrar o nome dos responsáveis.
- **Versão publicada em Ajustes** (F1.8b): só o admin a vê no cartão do servidor, mas o número não é segredo: a rota é de todos, para cada celular saber que há versão nova.
- **O próprio acesso**: o admin não desativa a si mesmo nem redefine a própria senha por Família (403); pode passar o próprio papel para membro, se houver outro admin.
- **Pedido**: item cujo `requested_by_person_id` é a pessoa da criança. Ela o cria sem marcar, e nele muda só o texto e a quantidade.
- **Foto de perfil**: troca ou tira quem edita a pessoa; baixa quem vê a pessoa (a criança também); envia a imagem só admin e membro.
- **Apagar uma pessoa** é só do admin, porque apaga junto tudo o que é dela (`06-seguranca.md`).
- **Adultos veem os documentos de todos**, inclusive os do outro adulto. A restrição de documentos é só para a criança (ADR 0007). Ter mais de uma pessoa no documento (F1.6c) não muda isso: ver, editar e apagar seguem o papel, e a lista de pessoas só define de quem é, quem é avisado e quem vê o histórico.
- **Manter offline** (F1.6b): cada um liga e desliga só a própria marca, e ninguém vê a do outro (ADR 0040).
- **Histórico de acesso**: só a casa grava; o celular só manda as aberturas feitas no arquivo que ele já tinha. Ninguém muda nem apaga.
- **Lembrete** é visto por quem o criou e pelos seus avisados. Um adulto pode criar lembrete com qualquer avisado, e muda e apaga os que vê; a criança cria só para si e não muda nem apaga. Marcar "Feito" ou "Dispensar" é de quem vê. Avisado precisa poder ver o item de origem.
- **Tarefa de grupo**: aparece para todas as pessoas do grupo e conta como feita quando uma delas marca.
- **Tarefa e criança**: ela marca as que vê, desmarca só o que ela mesma marcou, no mesmo dia, e não pula ocorrência. Não cria, não edita e não apaga.
- **Etiquetas** (F1.4a): admin e membro criam, mudam e apagam; a criança só vê. "escola" e "saúde" ninguém apaga nem renomeia.
- **Exceção de evento**: segue o evento. A criança só grava exceção em evento que ela criou.
- **Evento de saúde** segue a regra de mascaramento abaixo, a partir da fase 2.

## Regra da saúde (fase 2 em diante)

Cada perfil de saúde é de uma pessoa e tem:

- **Dono**: o próprio usuário, quando a pessoa é um adulto com login.
- **Responsáveis**: um ou mais adultos com login, para criança ou pessoa dependente (avó que é cuidada por um filho, por exemplo).

Todo perfil precisa de um dono ou de pelo menos um responsável. O admin define os responsáveis.

Função única, usada pela API e pelo sync:

```
podeVerSaude(usuario, pessoa) =
     usuario.pessoa == pessoa e usuario.papel != child
  ou usuario está em responsaveis(pessoa)
```

| Quem | O que vê da saúde da pessoa |
|---|---|
| O próprio adulto (dono) | Tudo o que é dele: perfil, consultas, exames, vacinas, remédios, doses, medições, diário |
| Responsável | Tudo da pessoa pela qual responde, e edita |
| Outro adulto da casa | Só a ficha de emergência |
| Criança com login | Os próprios lembretes de remédio e o botão "tomei". Nada mais |
| Qualquer adulto | A ficha de emergência de todos |

Compartilhar a saúde entre adultos não existe ainda (ADR 0019).

### Agenda e saúde

O remédio, as doses e o lembrete dele são da saúde da pessoa: só o dono e os responsáveis veem e gravam; os outros recebem `404`. Na web, o lembrete de remédio só muda pelas rotas do remédio, e a dose se marca por elas (pedem a trava da saúde). A exceção é a ficha de emergência, que mostra a todos os adultos o nome e a dose dos remédios em uso, e nada mais.

As doses de vacina, o comprovante e o aviso delas são da saúde da pessoa: só o dono e os responsáveis veem, gravam e são avisados; os outros recebem `404`.

Consulta, exame agendado e vacina prevista viram eventos com a etiqueta "saúde" e o campo `health_person_id` preenchido.

| Quem olha a agenda | Evento de saúde de um adulto | Evento de saúde de uma criança |
|---|---|---|
| Dono ou responsável | Completo | Completo |
| A própria criança | n/a | Completo |
| Outro adulto | "Compromisso · [nome]", com hora e duração, sem título, local, notas nem etiqueta | "Compromisso · [nome]" |

O mascaramento é feito na API e no sync: o celular do outro adulto recebe só os campos mascarados, nunca o evento completo.

### Ficha de emergência sem login

- Ligada por pessoa, e só pode ser ligada para crianças.
- Abre na tela de desbloqueio do app, sem PIN, e mostra só os campos da ficha: nome, foto, idade, tipo sanguíneo, alergias, condições, remédios em uso, plano de saúde, contatos de emergência.
- Nunca mostra exames, consultas, documentos nem anotações.

### Histórico de acesso

Abrir um exame ou o arquivo de um documento grava quem abriu e quando. O dono e os responsáveis veem o histórico do que é seu; o admin vê o de documentos. Documento de mais de uma pessoa: vê quem é uma delas ou responsável por alguma, e o histórico mostra as aberturas de todos.

## Medições, febre e fase 3

Episódios de febre, temperatura, peso e altura (F2.6 e F2.7) e, na F3, as outras medições e o diário alimentar seguem a regra da saúde: só o dono e os responsáveis veem. A base de alimentos e as refeições salvas são da família e todos os adultos veem.

## Fase 4: criança com login

A matriz acima já traz a coluna `child`. Na fase 4, o que muda é só que ela passa a ser usada: o admin cria o usuário da criança, define uma senha curta e pareia o celular.

## Tarefa criada de um aviso de saúde (F2.5)

A tarefa segue a linha Tarefas (todos os adultos a veem), mas o aviso de origem (`source_kind`, `source_id`) segue a regra da saúde: a API e o sync só o entregam a quem vê a saúde da pessoa, e a criança nunca. Por isso o título só diz qual é a vacina ou o exame quando é de criança que todo adulto vê (`modulos/hoje.md`). O cartão "Remédios de hoje" mostra só as pessoas cuja saúde o usuário vê.
