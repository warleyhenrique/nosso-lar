# Lembretes

- **Fase:** F1 (manuais, de evento, de tarefa e de validade); doses na F2
- **Decisões:** ADR 0008, 0009, 0010, 0026
- **Modelo:** `reminder`, `reminder_ack` (`../03-modelo-de-dados.md`)
- **Como funciona por baixo:** `../07-lembretes.md` (alarmes locais, push, reforço). Este documento cobre só o que o usuário vê e faz.
- **Permissões:** linha "Lembretes" de `../02-permissoes.md`
- **Telas:** sem tela do Stitch: derivadas de Tarefas e Agenda; as notificações moram em [Ajustes](../design/stitch/ajustes.html)
- **Na F1.5:** manuais, de evento e de tarefa. Os de validade vêm na F1.6, com os critérios 4 e 5; o aviso no Hoje (critério 6) vem na F1.7

## Objetivo

Que o aviso toque no celular certo, na hora certa, mesmo sem internet. E que dê para ver num lugar só tudo o que vai tocar.

## Histórias

1. Como adulto, quero criar um lembrete solto ("tirar a roupa da máquina às 20:00").
2. Como adulto, quero que um lembrete toque também no celular de outra pessoa ("Natação: levar touca", para Ana e Bruno).
3. Como adulto, quero ver o que vai tocar hoje, amanhã e na semana.
4. Como adulto, quero marcar "Feito" na notificação e que pare no celular do outro também.
5. Como adulto, quero adiar um lembrete por 10 minutos.

## Regras

- Campos do lembrete manual: título, sobre quem (opcional), quando (uma vez: data e hora; repetido: hora e repetição), avisados (pelo menos um).
- Avisados padrão do manual: quem criou. Pode adicionar qualquer adulto; a criança (F4) cria só para si.
- Lembretes que nascem de evento, tarefa ou validade aparecem nesta tela com a origem ("da agenda", "da tarefa", "validade do documento") e só se editam no item de origem. Tocar abre o item.
- Quem vê um lembrete: quem criou e os avisados. O adulto que vê pode mudar e apagar. Nos de origem, aqui só mudam os avisados e a pausa. O de validade não se apaga ali: sai junto com o documento.
- "Feito" de qualquer avisado encerra a ocorrência para todos. "Dispensar" vale só para quem dispensou.
- "Adiar 10 min" só neste celular.
- "Este e os próximos" num evento cria outra série: o aviso de quem edita vai para ela, e o evento antigo fica com o seu. O aviso criado por outra pessoa não acompanha, e a tela diz a quem dividiu (quando enxerga esse aviso): "O aviso criado por Bruno não passou para a série nova. Se precisar, crie o aviso de novo."
- Lembrete de uma vez que já passou e foi feito ou dispensado sai da lista depois de 1 dia. O histórico fica no filtro "Passados" por 30 dias.
- Pausar: um lembrete repetido pode ser pausado (`active = false`) sem apagar.

## Telas

### App — Lembretes

- Seções Hoje, Amanhã, Próximos 7 dias. Cada linha: hora, título, sobre quem (avatar), avisados ("avisa você e Bruno"), ícone de origem.
- "Depois" mostra o próximo toque dos manuais que só tocam passados os 7 dias, e "Pausados" os pausados, para nenhum sumir da tela.
- Tocar numa linha abre o detalhe: "Feito" e "Dispensar" se já tocou, os avisados, pausar e apagar; o manual tem "Editar", e o de origem leva ao item.
- O app pede a permissão de notificação ao abrir. O toque numa notificação abre Lembretes.
- Filtro "Só os meus" (padrão) e "Todos que posso ver".
- (+) "Novo lembrete".
- Fechar o formulário com mudança pergunta antes (`../design/componentes.md`, "Descartar mudanças").
- Em Ajustes > Lembretes: estado dos canais de notificação do Android e da permissão de alarme exato, com o atalho para corrigir (`../07-lembretes.md`).

### App — menu Mais

"Mais", na barra de baixo, abre Família, Lembretes e Ajustes.

### Web — Lembretes

- Mesma lista, com a linha "O alarme toca no celular. Aqui você vê e marca, se esquecerem." no topo.
- Marcar "Feito" pela web vale como o "Feito" do celular.
- A linha abre o mesmo detalhe do app, ao lado da lista. "Abrir na Agenda" abre o evento no dia, e "Abrir em Tarefas", a tarefa.
- Os aniversários não aparecem na lista da web: o aviso deles é uma escolha de cada celular, e a agenda já os mostra.
- "Avisar antes" (evento) e "Avisar" (tarefa com prazo) estão nos formulários da web como nos do app.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nada para tocar | "Nenhum lembrete nos próximos 7 dias." + "Novo lembrete" |
| Notificações desligadas no Android | Aviso de atenção no topo: "As notificações do Nosso Lar estão desligadas. Sem elas, nenhum lembrete toca." + "Ligar" |
| Permissão de alarme exato negada | Aviso de atenção: "O Android pode atrasar seus lembretes. Libere os alarmes exatos." + "Liberar" |
| Avisado sem permissão para ver o item | A API recusa; a tela diz "Bruno não pode ver esse item, então não pode ser avisado." |
| Hora no passado ao criar | "Esse horário já passou. Escolha outro." |

## Critérios de aceite

1. **Dado** Bruno cria "Tirar a roupa da máquina" para 10/06/2027 20:00, **quando** chega a hora com o celular em modo avião, **então** a notificação toca no celular dele.
2. **Dado** "Natação: levar touca" quartas e sextas 16:30, avisando Ana e Bruno, **quando** Ana toca "Feito" às 16:31, **então** a notificação some do celular do Bruno em até 10 s com os dois na VPN.
3. **Dado** o mesmo lembrete, **quando** Bruno toca "Dispensar", **então** só some no celular dele; o da Ana continua.
4. **Dado** o lembrete de validade da CNH da Ana, **quando** Ana o abre em Lembretes, **então** a tela mostra "validade do documento" e leva ao documento; não deixa editar o horário ali.
5. **Dado** Bruno, **quando** abre Lembretes com "Só os meus", **então** não vê o aviso de validade da CNH da Ana.
6. **Dado** notificações do Nosso Lar desligadas no Android, **quando** Ana abre o Hoje ou Lembretes, **então** vê o aviso para ligar.
7. **Dado** um lembrete repetido pausado, **quando** chega a hora, **então** não toca.

## Fora desta fase

- Doses de remédio com reforço de 30 min e tela cheia (F2; regra já em `../07-lembretes.md`).
- Lembrete por local ("quando chegar no mercado").
- E-mail, SMS ou WhatsApp (ADR 0008: nunca).
