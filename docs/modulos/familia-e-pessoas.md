# Família e pessoas

- **Fase:** F0 (pessoa, usuário, pareamento) e F1 (grupos, responsáveis, celulares, perfil completo)
- **Decisões:** ADR 0001, 0002, 0013, 0014, 0031
- **Modelo:** `person`, `group`, `user`, `device` (`../03-modelo-de-dados.md`)
- **Permissões:** linhas "Pessoas", "Grupos", "Usuários", "Responsáveis" e "Celulares" de `../02-permissoes.md`
- **Telas:** web [Família](../design/stitch/fam_lia.html), [Nova pessoa](../design/stitch/nova_pessoa.html) e as linhas de celular de [Aparelhos](../design/stitch/aparelhos.html); o app segue os mesmos tokens (A1 a A5)

A F1.1 sai em três partes: F1.1a (grupos, responsáveis, apagar pessoa), F1.1b (acesso e celulares por pessoa) e F1.1c (foto). Desde a F1.8b o "Sincronizado às" fica em Ajustes (`ajustes.md`); a faixa de mudanças esperando continua nesta tela.

## Objetivo

Ter num lugar só as pessoas da família, as que moram na casa e as de fora, e dizer quem entra no sistema, com que papel e por quem cada um responde. É a base de todos os outros módulos: tudo pertence a uma pessoa.

## Histórias

1. Como admin, quero cadastrar as pessoas da família, inclusive parentes de fora, para ter aniversários e documentos de todos.
2. Como admin, quero dar login a um adulto e escolher o papel dele, para que use o app e a web.
3. Como adulto, quero ver os dados de uma pessoa (apelido, aniversário, telefone, parentesco) quando preciso.
4. Como admin, quero dizer quem é responsável por cada criança, para que os avisos dela cheguem às pessoas certas.
5. Como adulto, quero juntar pessoas em grupos ("filhos", "pais"), para atribuir eventos e tarefas a vários de uma vez.
6. Como admin, quero ver os celulares ligados à casa e desconectar um que se perdeu.
7. Como admin, quero redefinir a senha de alguém que esqueceu.

## Regras

### Pessoa

- Campos: nome (obrigatório), apelido, nascimento, parentesco (texto livre), foto, telefone, mora na casa (padrão sim), cor, notas.
- As telas mostram o **apelido** quando existe; senão o primeiro nome.
- A cor vem da paleta de pessoas (`../design/tokens.md`). Ao criar, o app sugere a primeira cor ainda não usada.
- Foto (ADR 0037): tirada ou escolhida no celular, ou escolhida no computador. No computador, JPG ou PNG; no celular, qualquer foto que ele abra. Sai sempre em JPG. Recorta-se um quadrado do tamanho do lado menor, que se desliza pelo lado maior (sem zoom), e ela é reduzida a 512 px antes de subir. Na pessoa ficam os botões de escolher (no site, "Escolher foto"/"Trocar foto"; no app, "Usar a câmera"/"Escolher da galeria") e "Remover foto". Quem edita a pessoa troca a foto. Sem conexão, o app mostra a foto na hora e a envia no sync seguinte; o site precisa da casa.
- Pessoa de fora (`lives_here = false`) aparece em Família numa seção "De fora da casa" (no app; na web, é marcada na tabela), com aniversário e documentos, e não aparece em "Quem está usando?".
- Apagar uma pessoa: só admin, digitando o nome para confirmar. Apaga junto os documentos só dela (nos que divide com outras pessoas, apenas a tira da lista), participações em eventos, tarefas e lembretes dela (`../06-seguranca.md`, Apagar de verdade). Não dá para apagar a pessoa de um usuário ativo: primeiro desative o usuário.

### Usuário

- Todo usuário é uma pessoa. Só o admin cria, em Família > pessoa > "Dar acesso".
- Ao criar: login (minúsculas, letras, números e ponto, único), papel e uma senha temporária mostrada uma vez. `must_change_password` ligado.
- Papéis: `admin`, `member`. O papel `child` só aparece na F4 (ADR 0001).
- Pode haver mais de um admin. O sistema não deixa ficar sem nenhum admin ativo.
- Desativar um usuário: ele não entra mais, os celulares dele são revogados e as sessões web encerradas. A pessoa continua.
- Cada pessoa tem no máximo um usuário. Reativar usa o mesmo, com o mesmo login e a mesma senha.
- Pessoa de fora pode ter acesso (a tela avisa): não aparece em "Quem está usando?", então usa só o site.
- O admin não desativa o próprio acesso nem redefine a própria senha por aqui.
- Dar acesso, mudar papel, desativar e redefinir só funcionam com a casa ao alcance, no site e no app.
- Redefinir senha (ADR 0031): admin, em Família > pessoa > "Redefinir senha". Mostra a senha temporária uma vez.

### Responsáveis

- Um responsável é um **usuário adulto** que responde por uma pessoa (`guardian_user_ids`).
- Toda pessoa menor de 18 anos deve ter pelo menos um responsável. A tela da pessoa mostra um aviso enquanto não tiver. Sem data de nascimento, não há aviso. Responsável sem acesso ativo não conta, mas continua na lista: se o acesso voltar, ele volta a contar. Quem entra na lista precisa ter acesso ativo.
- Adultos podem ter responsáveis também (avó que depende de alguém), mas não é obrigatório.
- Na F1, responsável define os avisados padrão dos lembretes da pessoa (`../07-lembretes.md`). Na F2, define quem vê a saúde dela.

### Grupos

- Nome e cor. Uma pessoa pode estar em vários grupos.
- Grupo só filtra e atribui; não dá permissão (ADR 0013).
- Na web, os grupos ficam como chips acima da tabela da Família; criar, editar e apagar é num diálogo. No app, chips no topo da Família.
- Apagar um grupo não apaga eventos nem tarefas: as tarefas atribuídas ao grupo ficam sem dono e os eventos perdem o grupo (as pessoas continuam como participantes).

### Celulares

- Em Família > pessoa > "Celulares": nome, último acesso, versão do app, "Avisos na hora" (se a casa tem o endereço de push dele), botão "Desconectar".
- O admin vê e desconecta os de todos; cada um vê e desconecta os próprios.
- Desconectar = revogar (`../06-seguranca.md`).

## Telas

### App — Família

- Lista "Moram aqui" e "De fora da casa", com avatar, nome, parentesco e idade ("Clara · filha · 9 anos").
- Linha de grupos no topo como chips. Tocar filtra a lista.
- Botão (+) "Nova pessoa" para admin e membro.
- Admin vê ao lado de cada pessoa com login um chip com o papel.

### App — Pessoa

- Cabeçalho com avatar grande, nome, apelido e idade.
- Seções: Dados (nascimento, parentesco, telefone com botão de ligar), Responsáveis, Grupos, Documentos (atalho para os documentos dela), Próximos eventos (3), Tarefas abertas (3), Acesso (só admin: login, papel, celulares, redefinir senha, desativar).
- Próximos eventos: até 3, de agora em diante e até um ano à frente. Entram os eventos em que a pessoa é participante (os da família toda, não) e o aniversário dela; o que já terminou não entra. Cada linha diz o título, o dia e a hora ("qua, 16/06 · 17:00" ou "qua, 16/06 · Dia todo"). Sem nenhum: "Nada marcado." No app, tocar abre a Agenda no Dia daquela data, sem filtro (o filtro poderia esconder o que foi tocado).
- Editar abre o formulário com os mesmos campos.

### Web — Família

- Uma página só, na ordem do quadro: cabeçalho com "Adicionar pessoa", chips de grupos, tabela e, abaixo, o detalhe da pessoa selecionada (de início, quem está usando).
- Colunas: Pessoa (avatar, nome e, abaixo, "você", idade, "de fora da casa"), Parentesco, Papel ("Admin", "Membro" ou "Sem login"; para quem não é admin a coluna se chama "Acesso" e diz "Com login" ou "Sem login"), Responsável por, Entra pelo ("celular e web"; "web" para quem é de fora), Situação ("ativo", "desativado", "só cadastro"). A linha inteira é clicável.
- Detalhe: no alto, nome, papel (admin), nascimento e se mora na casa; depois cor, login (admin), telefone, responsável por, responsáveis, grupos, notas, próximos eventos (3, como no app; na web só mostra), celulares (admin: os da pessoa; os outros: só os próprios) e "Editar pessoa". Só o admin dá, muda, desativa acesso, redefine senha e apaga.
- O formulário de pessoa abre no lugar do detalhe.
- O cartão "Quem vê o quê" do quadro, a linha "Saúde" e a linha "Web" ficam para quando existir o que mostram.

### App — Quem está usando? (pareamento)

Descrita em `../06-seguranca.md`. Mostra só pessoas que moram na casa e têm usuário ativo.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Arquivo que não é JPG nem PNG | "Só dá para usar foto JPG ou PNG." |
| A casa recusou a imagem | "Essa foto não ficou boa para o perfil. Escolha outra." |
| Só o admin cadastrado | "Por enquanto só você. Cadastre quem mora com você e quem é de fora, para os aniversários e documentos." + "Adicionar pessoa" (web) ou "Nova pessoa" (app) |
| Criança sem responsável | Aviso de atenção na pessoa: "Clara ainda não tem responsável. Os avisos dela não chegam a ninguém." + "Escolher" |
| Login já existe | No campo: "Esse login já é de outra pessoa." |
| Tentar tirar o último admin | "A casa precisa de pelo menos um admin. Dê o papel a outra pessoa antes." |
| Apagar pessoa com usuário ativo | "Desative o acesso de Bruno antes de apagar." |
| Sem conexão ao criar usuário ou redefinir senha | "Isso precisa da conexão com a casa." (essas ações não ficam pendentes; só funcionam online) |

## Critérios de aceite

Sobre a família de exemplo (`../familia-de-exemplo.md`).

Os critérios 5 e 6 dependem de módulos que ainda não existem. Na F1.1 testa-se só o dado (a lista de responsáveis e os membros do grupo); o resto do 5 é testado na F1.5, o do 6 na F1.3 e o do 9 (documentos) na F1.6. As seções Documentos, Próximos eventos e Tarefas abertas da tela Pessoa aparecem com os módulos delas: Próximos eventos na F1.4b, Tarefas abertas na F1.7.

1. **Dado** Ana (admin) no app offline, **quando** cadastra "Tio Paulo" como de fora da casa, **então** ele aparece na hora em "De fora da casa" e, depois do sync, aparece no celular do Bruno e na web.
2. **Dado** Bruno (member), **quando** abre Família, **então** não vê o login nem o papel de ninguém, "Redefinir senha" nem os celulares da Ana.
3. **Dado** Ana, **quando** dá acesso a Helena com papel `member`, **então** recebe uma senha temporária e, no primeiro login, Helena precisa trocá-la.
4. **Dado** Ana é a única admin, **quando** tenta mudar o próprio papel para `member`, **então** a API recusa e a tela explica.
5. **Dado** Davi tem Ana e Bruno como responsáveis, **quando** Ana tira Bruno, **então** os lembretes novos de Davi passam a avisar só Ana.
6. **Dado** o grupo "filhos", **quando** Bruno cria uma tarefa para o grupo, **então** ela aparece para Clara e Davi nas tarefas por pessoa.
7. **Dado** o "Celular do Bruno" pareado, **quando** Ana o desconecta pela web, **então** a próxima chamada do celular recebe `401` e o app apaga os dados locais.
8. **Dado** Clara nascida em 21/07/2017 e hoje 10/06/2027, **quando** a tela mostra a idade, **então** mostra "9 anos".
9. **Dado** Ana apaga Helena (sem usuário), **quando** confirma digitando o nome, **então** os documentos só de Helena somem do servidor e dos celulares, e os que ela divide com outras pessoas ficam, sem ela.
10. **Dado** Bruno no app offline, **quando** escolhe uma foto para Davi, **então** ela aparece na hora e, depois do sync, aparece na web e no celular da Ana.

## Fora desta fase

- Login de criança e papel `child` na interface (F4).
- Perfil de saúde, profissional de saúde e ficha de emergência (F2).
- Mais de uma família por servidor (ADR 0002: nunca).
- Convites por e-mail ou link.
