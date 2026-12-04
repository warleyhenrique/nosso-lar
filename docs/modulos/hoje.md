# Hoje

- **Fase:** F1 (cartões da casa); cartões de saúde na F2 e de alimentação na F3
- **Decisões:** ADR 0030 (Hoje feito de cartões), 0015 e 0022 (avisos do admin), 0029 (versão nova do app)
- **Permissões:** linha "Hoje" de `../02-permissoes.md`. Cada cartão mostra só o que o usuário pode ver.
- **Telas:** app [Hoje · adulto](https://claude.ai/artifact/6DsvoBdmTtsfsshqZNxSci#artboard-Hoje), [Hoje · criança](https://claude.ai/artifact/6DsvoBdmTtsfsshqZNxSci#artboard-HojeCrianca), [Hoje · modo escuro](https://claude.ai/artifact/6DsvoBdmTtsfsshqZNxSci#artboard-HojeEscuro); web [Hoje](https://claude.ai/artifact/61jeyiYNaCoVoHBwz4XpYq#artboard-Hoje), [Hoje no modo escuro](https://claude.ai/artifact/61jeyiYNaCoVoHBwz4XpYq#artboard-HojeEscuro)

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
| 1 | Avisos | Atrasados e o que precisa de ação: tarefas atrasadas, documentos vencendo, versão nova do app, avisos de lembretes desligados | F1 | Todos (cada um os seus) |
| 2 | Administração | Backup falhou, B2 acima de 10 GB, HD sem cópia há 7 dias, disco em 80%, teste de restauração atrasado (`../08-operacao.md`) | F1 | Só admin |
| 3 | Agenda de hoje | Eventos de hoje da família, por hora, com os pontos das pessoas. Aniversários do dia no topo | F1 | Todos |
| 4 | Tarefas de hoje | Tarefas com prazo hoje, agrupadas por pessoa, com caixa de marcar | F1 | Todos |
| 5 | Lembretes de hoje | O que ainda vai tocar hoje para mim | F1 | Todos |
| 6 | Compras | "Mercado: 4 itens", com atalho | F1 | Todos |
| 7 | Remédios de hoje | Doses de hoje de quem eu cuido, com "Tomei" | F2 | Avisados |
| 8 | Alimentação | Calorias do dia contra a meta | F3 | O próprio |

- Cada cartão mostra no máximo 3 linhas e "Ver tudo", que abre o módulo.
- A saudação no topo muda com a hora: "Bom dia, Ana", "Boa tarde", "Boa noite", com a data ("Quinta, 10 de junho").
- Filtro "Só eu / Família" no topo (padrão Família para adultos). "Só eu" mostra só o que tem a pessoa como participante, responsável ou avisado.

### Ações no Hoje

- Marcar tarefa como feita (com "Desfazer").
- Tocar em qualquer linha abre o item.
- (+) abre a folha "Adicionar" (`../design/componentes.md`).

### Hoje da criança (F4)

- Saudação com o nome ("Oi, Clara!"), cartões "Minha agenda", "Minhas tarefas" e "Lista de compras".
- Letra maior, ícone sempre junto, nada de atrasos em vermelho: "Falta só uma tarefa".

### Atualizar

- O Hoje se atualiza a cada sync e à meia-noite (troca de dia).
- Puxar para baixo faz um sync completo.

## Web — Hoje

- Duas colunas em telas largas: à esquerda Avisos, Agenda e Tarefas; à direita Lembretes, Compras e, para admin, Administração.
- Mesmos cartões e regras.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhum cartão com conteúdo | "Nada para hoje. Aproveite a tarde. O que entrar na agenda aparece aqui." + "Novo evento" (a frase muda com a hora: manhã, tarde, noite) |
| Sem conexão | Faixa neutra no topo, Hoje funciona com os dados locais |
| Primeiro uso, sync ainda trazendo os dados | "Trazendo os dados da casa" com barra de progresso |
| Arquivo de situação do backup ausente (admin) | No cartão Administração: "Não encontrei a situação do backup. Confira o serviço de backup no servidor." |

## Critérios de aceite

1. **Dado** hoje quinta 10/06/2027, **quando** Bruno abre o Hoje, **então** vê "Levar o lixo reciclável" em Tarefas de hoje e "Tirar a roupa da máquina 20:00" em Lembretes de hoje.
2. **Dado** a CNH da Ana vencendo em 40 dias, **quando** Ana abre o Hoje, **então** o cartão Avisos mostra "Sua CNH vence em 40 dias" com "Ver"; para Bruno não aparece.
3. **Dado** o arquivo de situação do backup com `ok: false`, **quando** Ana (admin) abre o Hoje, **então** vê o cartão Administração com "O backup de hoje falhou"; Bruno (member) não vê o cartão.
4. **Dado** disco de dados em 82%, **quando** Ana abre o Hoje, **então** o cartão Administração mostra "Disco do servidor em 82%".
5. **Dado** Bruno marca o lixo como feito pelo Hoje, **quando** toca "Desfazer" em 4 s, **então** a tarefa volta a aberta.
6. **Dado** a F1 (sem saúde), **quando** qualquer adulto abre o Hoje, **então** não existe cartão de remédios nem de alimentação.
7. **Dado** o filtro "Só eu" de Ana, **quando** abre o Hoje em 11/06/2027, **então** vê "Assinar a agenda escolar" e não vê a natação da Clara.
8. **Dado** um APK mais novo publicado no servidor, **quando** o celular de Ana sincroniza, **então** o cartão Avisos mostra "Tem uma versão nova do app" com "Atualizar".

## Fora desta fase

- Cartões de remédios (F2) e alimentação (F3).
- Personalizar a ordem ou esconder cartões.
