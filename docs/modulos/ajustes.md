# Ajustes

- **Fase:** F1.8b (este celular, servidor e backup); Aparência na F1.8c
- **Decisões:** ADR 0015 e 0022 (backup), 0029 e 0035 (versão do app), 0039 (visual)
- **Permissões:** linhas "Ajustes do servidor" e "Ver e baixar a versão do app" de `../02-permissoes.md`
- **Telas:** [Ajustes](../design/stitch/ajustes.html), só a disposição dos cartões

## Objetivo

Um lugar para ver como está o app deste celular e, para o admin, se o servidor da casa está bem: backup, disco e a versão publicada.

## Histórias

1. Como admin, quero ver quando foi o último backup e quanto ele ocupa, sem entrar no servidor.
2. Como adulto, quero saber que versão do app está neste celular e quando ele sincronizou.
3. Como admin sem conexão, quero ver a última situação que o celular recebeu.

## Regras

### O que cada um vê

| Parte | Onde | Quem vê |
|---|---|---|
| Este celular: versão do app, "Sincronizado às", atualizar | App | Todos |
| Lembretes e Arquivos | App | Todos (`lembretes.md`, `documentos.md`) |
| Seus celulares: nome e versão de cada um | Web | Admin e membro |
| Servidor da casa e Backup | App e web | Só admin |
| Aparência | App e web | Todos |

- Backup e disco vêm de `GET /server/status`, que a API só responde ao admin. A versão publicada vem de `GET /app/release`, que todos podem ler para receber a versão nova; mostrá-la só ao admin é regra de tela (`../02-permissoes.md`).
- O site de quem não é admin não pede nenhuma das duas rotas.
- No app, "Servidor da casa" mostra a última situação recebida, com a hora ("Situação de hoje, 07:40"), mesmo sem conexão. Quem deixa de ser admin perde essa cópia no sync seguinte.

### Servidor da casa

- Situação: "Em dia" sem avisos, ou "Precisa de atenção" com os avisos do cartão Administração do Hoje (`hoje.md`), com os mesmos textos.
- Endereço: o da casa (`LAR_DOMAIN`), em letra monoespaçada.
- "Disco de dados: 41% usado (no backup de hoje às 03:07)": é o medido no último backup, não ao vivo.
- "Versão do app publicada: 0.14.0 (57)", ou "Nenhuma versão publicada ainda". A web mostra também a data da publicação.

### Backup

| Linha | Texto |
|---|---|
| Último backup | "hoje às 03:07", "ontem às 03:07", "08/06 às 03:07"; se falhou, "falhou hoje às 03:07" |
| B2 | "3,2 GB de 10 GB grátis"; sem tamanho conhecido, "ainda sem cópia"; se a última falhou, "falhou; última cópia em 08/06" |
| HD | "última cópia em 01/06" ou "ainda sem cópia" |
| Teste de restauração | "02/04/2027" ou "nenhum anotado" |

- Tamanhos em GB decimal (1 GB = 1.000.000.000 bytes), como o B2 cobra e o aviso conta. Abaixo de 1 GB, em MB; abaixo de 1 MB, em KB.
- Datas e horas no fuso da casa.
- "falhou" no último backup vale também quando a conferência semanal do B2 falhou, mesmo com a cópia feita (`../08-operacao.md`, `ok`).
- Dado que não veio no arquivo de situação não aparece como zero: mostra o texto de "sem" da linha, ou a linha some (disco).

### Este celular

- "Versão do app: 0.14.0 (57)", a instalada.
- Havendo versão nova, "Tem uma versão nova do app" com o botão "Atualizar", o mesmo do Hoje (`../08-operacao.md`).
- "Sincronizado às 08:40", ou "Ainda não sincronizou". A faixa de mudanças esperando continua nas telas onde se edita.

### Aparência

- Três escolhas: "Claro", "Escuro" e "Igual ao celular" (no app) ou "Igual ao computador" (na web). A primeira vez é sempre "Igual ao …".
- Vale só para o celular ou o navegador onde foi escolhida: não sincroniza, não vai para a casa e não muda a de outra pessoa. Na web fica guardada no navegador, como o filtro "Só eu" do Hoje; no app, no celular, fora do cofre, porque não é dado da família.
- Muda a tela na hora, sem botão de salvar. Com "Igual ao …", a tela acompanha quando o celular ou o computador troca de modo, sem fechar nem recarregar.
- Vale desde a abertura: no app, na tela de abertura, no Desbloquear e no pareamento, mesmo sem conexão; na web, também na tela Entrar.
- Sair, desconectar o celular ou ficar sem conexão não muda a escolha.
- O papel impresso sai sempre preto sobre branco, qualquer que seja a escolha.
- Pastéis e cores das pessoas são iguais nos dois modos (`../design/tokens.md`).

## Telas

- **App:** Mais > Ajustes. De cima para baixo: Este celular, Servidor da casa e Backup (admin), Lembretes, Arquivos, Aparência ("Vale só para este celular.").
- **Web:** "Ajustes" na barra. Admin vê Servidor da casa e Backup, lado a lado; admin e membro veem "Seus celulares" e a frase "Lembretes, aniversários e espaço dos arquivos se ajustam no app, em Mais > Ajustes." Depois, para os dois, o cartão Aparência ("Vale só para este navegador.").

## Estados vazios e de erro

| Situação | Texto |
|---|---|
| Arquivo de situação ausente ou ilegível (admin) | "Não encontrei a situação do backup. Confira o serviço de backup no servidor." |
| App que ainda não recebeu a situação (admin) | "Ainda não recebi a situação do servidor." |
| Nenhum celular pareado (web) | "Você ainda não conectou nenhum celular." |
| Web sem resposta da casa | A frase de erro das outras telas, com "Tentar de novo" |

## Critérios de aceite

Base: quinta, 10/06/2027, 09:00; o arquivo de situação é o exemplo de `../08-operacao.md` (backup de hoje às 03:07, B2 com 3.221.225.472 bytes, HD sem o disco ligado e com a última cópia em 01/06, teste de restauração em 02/04/2027, disco em 41%); versão publicada 0.14.0 (57).

1. **Dado** esse arquivo, **quando** Ana abre Ajustes na web, **então** vê "hoje às 03:07", "3,2 GB de 10 GB grátis", "última cópia em 01/06", "02/04/2027", "41% usado", "0.14.0 (57)" e o aviso "O HD do backup está sem cópia há 9 dias".
2. **Dado** o mesmo, **quando** Ana abre Mais > Ajustes no celular, **então** vê os mesmos dados, a hora da situação e a versão deste celular.
3. **Dado** o celular da Ana sincronizado às 07:40 e depois sem conexão, **quando** ela abre Ajustes, **então** vê a cópia guardada com "Situação de hoje, 07:40".
4. **Dado** Bruno (membro), **quando** abre Ajustes na web ou no app, **então** não vê Servidor da casa, Backup nem a versão publicada; **e** `GET /server/status` com a sessão ou o celular dele responde 403, sem dados.
5. **Dado** que Bruno foi admin e voltou a ser membro, **quando** o celular dele sincroniza, **então** a cópia da situação do servidor sai do celular.
6. **Dado** o arquivo de situação ausente, **quando** Ana abre Ajustes, **então** vê a frase do arquivo ausente e nenhum dado inventado.
7. **Dado** o B2 com 10.000.000.001 bytes, **quando** Ana abre Ajustes, **então** vê "10,0 GB de 10 GB grátis" e o aviso "O backup no B2 passou de 10 GB"; com 10.000.000.000, sem o aviso.
8. **Dado** uma versão nova publicada, **quando** o celular sincroniza, **então** Ajustes mostra "Tem uma versão nova do app" com "Atualizar" para Ana e Bruno, e o cartão da Ana mostra a versão nova como publicada.
9. **Dado** o celular da Ana com o Android no claro e a Aparência em "Igual ao celular", **quando** ela liga o modo escuro do Android, **então** o app fica escuro na hora, com os ícones da barra de status claros, sem fechar.
10. **Dado** que Ana escolheu "Escuro" com o Android no claro, **quando** fecha o app e abre de novo sem conexão, **então** a tela de abertura e o Desbloquear já aparecem escuros, e Ajustes mostra "Escuro" escolhido.
11. **Dado** que Ana escolheu "Escuro" no celular, **quando** Bruno abre o app no celular dele e Ana abre a web, **então** os dois estão em "Igual ao …": nada sincronizou.
12. **Dado** que Ana escolheu "Escuro" na web com o computador no claro, **quando** recarrega a página ou sai e volta à tela Entrar, **então** a página já abre escura; noutro navegador continua "Igual ao computador".
13. **Dado** a web em "Escuro", **quando** Ana volta para "Igual ao computador" com o computador no claro, **então** a página fica clara na hora.
14. **Dado** a web em "Escuro", **quando** Ana imprime a lista de compras, **então** o papel sai preto sobre branco.
15. **Dado** o modo escuro, **quando** os testes de contraste rodam na web e no app, **então** todo texto passa de 4,5:1 e toda borda de campo, ícone e foco passa de 3:1 sobre o seu fundo. Ficam fora as marcas decorativas, a cor das pessoas e o `accent` (`../design/tokens.md`).
16. **Dado** Bruno (membro), **quando** abre Ajustes na web ou no app, **então** vê e muda a Aparência.

## Fora desta fase

- Gerenciar celulares: continua em Família.
- Aviso de certificado perto de vencer (`../08-operacao.md`).
- Mudar qualquer coisa do servidor pela tela.
