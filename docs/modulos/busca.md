# Busca em tudo

- **Fase:** F1.8d, só na web
- **Decisões:** ADR 0007 e 0017 (papéis e paridade), 0019 (permissão na API), 0039 (visual)
- **Permissões:** linha "Busca em tudo" de `../02-permissoes.md`
- **Componente:** `CommandPalette` (`../design/componentes.md`)

## Objetivo

Achar qualquer coisa que o usuário pode ver sem passar pelos módulos, com Ctrl K (Cmd K no Mac).

## Histórias

1. Como adulto, quero digitar "cnh" e ir direto ao documento.
2. Como adulto, quero achar "leite" e cair na lista Mercado.

## Regras

### Onde se busca

| Módulo | Campos que casam | Linha de detalhe |
|---|---|---|
| Pessoa | nome, apelido e parentesco (da criança, só nome e apelido) | parentesco |
| Tarefa | título e notas | prazo |
| Evento | título, local e notas | data |
| Lista | nome | "Arquivada", se for o caso |
| Item de lista | texto | "em Mercado" |
| Lembrete | título | data |
| Documento | título, nome do tipo e nomes das pessoas | "CNH · Ana", "RG · Ana e Bruno" |

- Fora da busca: login e usuários, grupos, etiquetas, favoritos, nomes de anexo, histórico de acesso, Ajustes, exceções de evento ("Só este"), aniversários (a pessoa já aparece) e lembretes sem título próprio (os criados a partir de um evento ou de uma tarefa).
- O **número do documento não casa e não aparece**: ele é dado sensível e não vira termo de busca.
- **Regra de ouro:** a busca devolve só o que a listagem do módulo devolve para a mesma pessoa, e casa só com os campos que ela vê. Um campo escondido não faz um item aparecer. A regra vive na API (`POST /search`), com as mesmas funções de permissão de cada módulo.
- Lembrete: cada adulto vê só os que criou ou em que é avisado.
- Apagado não aparece. Lista arquivada aparece, com "Arquivada".

### O termo

- De 2 a 100 caracteres depois de tirar os espaços das pontas. Menos que isso, a web nem chama a casa.
- Não diferencia acento nem caixa.
- É dividido em palavras (até 5); cada palavra tem de aparecer em algum campo do item. "cnh ana" acha a CNH da Ana.
- O termo vai no corpo de um `POST`, para nunca entrar no log da API.

### Ordem

1. Título que começa pelo termo; 2. palavra do título que começa pelo termo; 3. título que contém o termo; 4. casou só em outro campo. Empate: título em ordem alfabética.
- Até 5 resultados por módulo, cortados **depois** do filtro de permissão. Sem total.
- Na tela, os grupos seguem a ordem da barra: Agenda, Listas (listas e itens), Tarefas, Lembretes, Pessoas, Documentos.

### Saúde (F2, só regra)

Evento ligado a uma pessoa de saúde que o usuário não pode ver casa só por "Compromisso · [nome]", nunca pelo título, local ou notas. Dados de saúde só entram para dono e responsáveis. Nada de saúde é construído na F1.

## Telas

- Barra lateral: botão "Buscar" com a dica "Ctrl K" (no Mac, "⌘ K"). No cabeçalho estreito, um botão de ícone.
- Janela "Buscar em tudo": campo com a placa "Buscar pessoas, tarefas, listas…", resultados agrupados (ícone do módulo, título e detalhe). Setas sobem e descem, Enter abre, Esc fecha. Escolher leva à tela do módulo, já no item.

## Estados vazios e de erro

- Menos de 2 letras: "Digite pelo menos 2 letras."
- Nada achado: "Nada encontrado para “{termo}”."
- Falha de rede: a mensagem de sem conexão de sempre.
- Sessão vencida: volta para Entrar.

## Critérios de aceite

1. Dado a Ana na web, quando aperta Ctrl K (ou Cmd K), então abre "Buscar em tudo" com o foco no campo.
2. Dado a Ana, quando busca "reuniao", então aparece "Reunião de pais" em Agenda, e escolher abre o detalhe do evento.
3. Dado a Ana, quando busca "MOCHILA", então aparece "Arrumar a mochila", e escolher abre Tarefas com ela.
4. Dado a Ana, quando busca "leite", então aparece o item "leite" com "em Mercado", e escolher abre a lista Mercado.
5. Dado a Ana, quando busca "cnh ana", então aparece o documento CNH da Ana, e não aparece "Renovar a CNH" (que não tem "ana").
6. Dado o Bruno, quando busca "roupa", então acha "Tirar a roupa da máquina"; a Ana, com a mesma busca, não acha. Os dois acham "Natação: levar touca".
7. Dado o Bruno, quando busca "aviso de validade", então não acha o aviso da CNH da Ana, porque não é avisado.
8. Dado o Bruno, quando busca o número do passaporte da Ana, então não acha nada; por "passaporte ana" acha, e a linha não mostra o número.
9. Dada a Clara (criança, pelo celular), quando busca "mochila" ou "cachorro", então acha as duas tarefas; "lixo" não acha nada; "presente" não acha a lista Presentes nem o item; "leite" acha o item do Mercado; "rg" não acha documento; "avó materna" não acha a Helena; "Helena" acha a pessoa, sem parentesco.
10. Dado um item apagado, quando qualquer um busca o texto dele, então não aparece.
11. Dado o termo "a", então a web não chama a casa e mostra "Digite pelo menos 2 letras."
12. Dada uma busca, então o log da casa não contém o termo.
13. Dado qualquer usuário e termo, então todo resultado está na listagem do módulo para aquele usuário.

## Fora desta fase

Busca no app Android, busca por etiqueta ou pessoa (filtros), exceções de evento, saúde (F2), histórico de buscas.
