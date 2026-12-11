# Família de exemplo

Status: v1.0 (04/12/2026). Resolve a C14 (idades diferentes nas telas do app e da web).

Uma família fictícia só, usada em três lugares:

1. **Telas**: mockups novos e capturas de tela usam estes nomes e dados.
2. **Testes**: os testes de permissão, sync e critérios de aceite rodam sobre ela.
3. **Carga de desenvolvimento**: o comando `seed` do servidor a cria.

Os nomes são inventados. Nenhum dado real da família entra no repositório.

Data de referência: **"hoje" é quinta, 10/06/2027**. Os testes fixam o relógio nessa data.

## Pessoas

| Pessoa | Apelido | Nascimento | Idade | Parentesco | Mora aqui | Usuário | Papel |
|---|---|---|---|---|---|---|---|
| Ana Souza | Ana | 14/03/1989 | 38 | mãe | sim | `ana` | admin |
| Bruno Souza | Bruno | 02/09/1987 | 39 | pai | sim | `bruno` | member |
| Clara Souza | Clara | 21/07/2017 | 9 | filha | sim | `clara` (a partir da F4) | child |
| Davi Souza | Davi | 05/11/2022 | 4 | filho | sim | — | — |
| Helena Prado | Vó Helena | 30/01/1959 | 68 | avó materna | não | — | — |

- **Responsáveis**: Clara e Davi têm Ana e Bruno. Helena tem Ana.
- **Grupos**: "pais" (Ana, Bruno), "filhos" (Clara, Davi), "avós" (Helena).
- **Celulares**: Ana tem "Celular da Ana"; Bruno tem "Celular do Bruno". Clara ganha "Celular da Clara" na F4.

Antes da F4, Clara é pessoa sem login, e os testes da coluna `child` usam um usuário `clara` criado só no teste.

## Documentos

| Pessoa | Tipo | Número | Validade | Arquivo |
|---|---|---|---|---|
| Ana | CNH | 01234567890 | 20/07/2027 (vence em 40 dias: aviso já disparado) | cnh-ana.pdf |
| Ana | Passaporte | FZ123456 | 15/02/2031 | — |
| Bruno | RG | 12.345.678-9 | — | rg-bruno.jpg |
| Clara | Certidão de nascimento | — | — | certidao-clara.pdf |
| Davi | Carteirinha do plano de saúde | 0099887766 | 31/12/2027 | carteirinha-davi.jpg |
| Helena | RG | 98.765.432-1 | — | — |
| Ana e Bruno | Outro, título "Contrato de aluguel" | — | 30/09/2027 | — |

Números inventados.

## Vacinas

Clara tem 12 doses do calendário já aplicadas: Hepatite B, BCG, Penta (3), VIP (3), Rotavírus (2), Tríplice viral (1ª) e Febre amarela (1ª). Em 10/06/2027 a próxima prevista é a Dengue, em 21/07/2027.

## Agenda

| Evento | Quando | Repetição | Participantes | Etiqueta |
|---|---|---|---|---|
| Natação da Clara | quarta e sexta, 17:00 a 18:00 | semanal até 18/12/2027 | Clara | — |
| Reunião de pais | 15/06/2027, 19:00 | — | Ana, Bruno | escola |
| Prova de matemática | 17/06/2027, dia todo | — | Clara | escola |
| Pediatra do Davi | 18/06/2027, 09:30 | — | Davi | saúde (F2) |
| Consulta da Ana | 22/06/2027, 14:00 | — | Ana | saúde (F2, mascarado para Bruno) |
| Aniversário de Clara · 10 anos | 21/07 | calculado | Clara | — |

## Listas

- **Mercado** (compras): leite (2), pão, banana, iogurte (pedido por Clara). Favoritos: leite, pão, ovos, café.
- **Farmácia** (compras): protetor solar.
- **Presentes** (outra): presente da Vó Helena.

## Tarefas

| Tarefa | Quem faz | Prazo | Repetição | Etiqueta |
|---|---|---|---|---|
| Levar o lixo reciclável | Bruno | 10/06/2027 | semanal (quinta) | casa |
| Assinar a agenda escolar | Ana | 11/06/2027 | — | escola |
| Arrumar a mochila | Clara | 10/06/2027 | semanal (segunda a sexta) | escola |
| Dar comida ao cachorro | grupo "filhos" | 10/06/2027 | diária | casa |
| Renovar a CNH | Ana | 15/07/2027 | — | — |

## Lembretes

| Lembrete | Sobre quem | Avisados | Quando |
|---|---|---|---|
| Tirar a roupa da máquina | Bruno | Bruno | 10/06/2027 20:00 |
| Aviso de validade: CNH da Ana | Ana | Ana | 21/05/2027 09:00 (60 dias antes) |
| Aviso de validade: Contrato de aluguel | Ana (a primeira) | Ana, Bruno | 31/08/2027 09:00 (30 dias antes) |
| Natação: levar touca | Clara | Ana, Bruno | quartas e sextas 16:30 |

## Saúde (F2, só para testes da fase 2)

- **Davi**: alergia a dipirona. Remédio: amoxicilina 250 mg, de 8 em 8 horas (07:00, 15:00, 23:00), de 08/06 a 15/06/2027. Avisados: Ana e Bruno. Pediatra: Dra. Marta Lima.
- **Ana**: exame "hemograma" pedido, agendado para 18/06/2027 07:00. Bruno vê só "Compromisso · Ana".
- **Clara**: carteira de vacinas com 12 doses; próxima prevista em 21/07/2027.
- **Ficha sem login**: ligada para Clara e Davi.

## Só nos testes

Alguns critérios de aceite pedem o que a família não tem: o "Tio Paulo" (de fora da casa) e um acesso para a Vó Helena. Os testes criam os dois; eles não fazem parte do cadastro. Para o aniversário de quem nasceu em 29/02, os testes dão ao Tio Paulo o nascimento 29/02/2016.
