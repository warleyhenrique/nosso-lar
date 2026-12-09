# Visão

Status: v1.0 (04/12/2026). Substitui o `visao.md` v0.1 de 30/11.

## Objetivo

Um gerenciador da família que roda num servidor dentro de casa e reúne num lugar só as pessoas da família, seus documentos, a agenda, as listas, as tarefas, os lembretes e, numa fase seguinte, a saúde de cada um.

Projeto pessoal, para uma família, sem fim comercial. Isso permite copiar boas ideias de outros apps sem cerimônia e escolher sempre a solução mais simples de manter por anos.

## Princípios

1. **Offline primeiro no celular.** O app Android lê e grava sempre no banco local (Room/SQLite). A rede só serve para sincronizar. A tela nunca espera a rede.
2. **Os dados ficam em casa.** Servidor próprio, sem serviço de terceiros guardando dados da família. A única cópia fora de casa é o backup criptografado (ADR 0015).
3. **Fechado para a internet.** O servidor só é alcançado pela rede de casa ou pela VPN WireGuard (ADR 0003). Nenhuma porta além da VPN fica aberta.
4. **Privacidade por papel e por pessoa.** Papéis fixos decidem o que cada usuário vê (ADR 0007). Na saúde, a regra é por pessoa: dono e responsáveis (ADR 0019).
5. **Simples de operar.** Um mini PC, Docker Compose, um banco, uma pasta de arquivos, backup automático e um procedimento de restauração testado.
6. **Pequeno e terminado vence grande e pela metade.** O escopo é entregue por fases (ADR 0030). Cada fase fica utilizável antes da seguinte começar.

## Quem usa

| Papel | Quem é | Onde entra |
|---|---|---|
| Admin | Um adulto que administra a família e o servidor | App e web |
| Membro | Outro adulto da casa | App e web |
| Criança | Filho com login restrito (fase 4) | Só no app |
| Pessoa sem login | Filho pequeno, avós, tios, padrinhos | Não entra; é só cadastrada |

Detalhes em `02-permissoes.md` e ADRs 0001, 0007 e 0017.

## Plataformas

| Parte | Tecnologia | Offline | ADR |
|---|---|---|---|
| Servidor | Node + TypeScript + Fastify, Postgres, em Docker Compose num mini PC Beelink T4 Pro dedicado | n/a | 0004, 0022, 0025 |
| App | Android nativo: Kotlin, Jetpack Compose, Room. Android 14 ou mais novo | Sim | 0016 |
| Web | React + TypeScript no navegador | Não, só online | 0017, 0025 |
| Rede | VPN WireGuard sempre ligada no celular, só com o tráfego de casa | n/a | 0033 |

## Módulos

| Módulo | O que faz | Fase |
|---|---|---|
| Família e pessoas | Pessoas da família e parentes de fora, grupos, usuários e celulares pareados | 0 e 1 |
| Documentos | Documentos de cada pessoa, com tipo, número, validade, arquivo e aviso de vencimento | 1 |
| Agenda | Eventos com repetição simples, aniversários automáticos, etiquetas (escola, saúde) | 1 |
| Listas | Listas para marcar (compras, presentes, viagem), com favoritos | 1 |
| Tarefas | Tarefas com responsável, prazo, etiqueta e repetição simples | 1 |
| Lembretes | Avisos locais no celular de cada avisado, ligados ou não a outro item | 1 |
| Hoje | Tela inicial: o dia de cada um, montada com cartões dos módulos que existem | 1 |
| Saúde | Perfil de saúde, ficha de emergência, consultas, exames (PDF), vacinas, remédios e doses, episódios de febre, peso e altura | 2 |
| Medições e alimentação | Medições do Health Connect e diário alimentar próprio | 3 |
| Acesso das crianças | Login de criança no app, com o que a criança vê | 4 |

Escola não é módulo: é a etiqueta "escola" em eventos e tarefas (ADR 0005).

## Fases

| Fase | Entrega | Pronta quando |
|---|---|---|
| F0 | Esqueleto: servidor no ar, VPN, login, pareamento do celular e sync de Pessoa ponta a ponta | Um adulto cadastra uma pessoa no app offline e ela aparece na web depois do sync |
| F1 | Organização da casa: os módulos de fase 1 acima | A família usa agenda, listas e tarefas no lugar do que usa hoje |
| F2 | Saúde | Vacinas, remédios e exames dos filhos estão no app |
| F3 | Medições e alimentação | O diário alimentar substitui o Foodvisor |
| F4 | Acesso das crianças | A filha entra no app com o próprio login |

A F4 pode vir antes da F3 se a filha precisar antes. Detalhes em `roadmap.md`.

## Fora do escopo

- iPhone e qualquer cliente que não seja Android ou navegador.
- Várias famílias no mesmo servidor (ADR 0002).
- Acesso pela internet sem VPN (ADR 0003).
- Integração com Google Agenda, CalDAV ou outros calendários.
- Push do Google (Firebase), e-mail ou SMS.
- Scanner de documento e leitura de texto (OCR) (ADR 0018).
- Visibilidade configurável item a item (ADRs 0007 e 0013).
- Pets como entidade. Cuidar do pet é uma tarefa comum.
- Notas e valores de exames digitados; só o PDF (ADR 0021).
- Integração com o Home Assistant. Fica como ideia para depois da F3.

## Em aberto

| Assunto | Quando decidir |
|---|---|
| IP público ou CGNAT na internet de casa | Ao montar o servidor, na F0 |
| Licença de uso da TBCA | Antes da F3 |

## Referências

- Revisão do projeto e área de saúde (04/12): https://claude.ai/artifact/VgQcjhmucpYTF6LLVaFhgR
- Pendências antes das specs (04/12): https://claude.ai/artifact/Dng5sBMsswsGM4qRpAJJPt
- Identidade visual do app (quadro antigo, histórico; vale `design/stitch/`): https://claude.ai/artifact/6DsvoBdmTtsfsshqZNxSci
- Identidade visual da web (quadro antigo, histórico; vale `design/stitch/`): https://claude.ai/artifact/61jeyiYNaCoVoHBwz4XpYq
