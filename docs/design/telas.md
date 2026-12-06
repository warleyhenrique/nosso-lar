# Telas

As telas de referência do pacote do Stitch (ADR 0039), guardadas em `stitch/`. São HTML com Tailwind, a referência de **disposição e hierarquia**: barra lateral, filtros, cartões, ordem das seções. Papéis de acesso, nomes de campo e os termos do glossário vêm do código e das specs (`../modulos/`), não do HTML.

As telas usam nomes de exemplo (Ana, Bruno, Clara, Vovó Lúcia). Ao implementar e testar, use a família de exemplo (`../familia-de-exemplo.md`).

## Web (1440 de largura)

| Tela | Arquivo | Fase | Módulo / documento | Na web hoje |
|---|---|---|---|---|
| Entrar | `stitch/entrar.html` | F0 | Login (`../06-seguranca.md`) | Feita na F1.2d |
| Listas | `stitch/listas.html` | F1.2 | `../modulos/listas.md` | Feita na F1.2d |
| Família | `stitch/fam_lia.html` | F1.1 | `../modulos/familia-e-pessoas.md` | Feita na F1.2d |
| Nova pessoa | `stitch/nova_pessoa.html` | F1.1 | `../modulos/familia-e-pessoas.md` | Feita na F1.2d (por estado, sem rota nova) |
| Aparelhos | `stitch/aparelhos.html` | F1.1 | Os celulares pareados: no glossário são **Celular pareado** e ficam dentro de Família, em cada pessoa | O desenho das linhas entra no detalhe da pessoa |
| Hoje | `stitch/hoje.html` | F1.7 | `../modulos/hoje.md` | Referência de fase futura |
| Agenda | `stitch/agenda.html` | F1.4 | `../modulos/agenda.md` | Referência de fase futura |
| Tarefas | `stitch/tarefas.html` | F1.3 | `../modulos/tarefas.md` | Referência de fase futura |
| Ajustes | `stitch/ajustes.html` | F1.5 e F1.8 | Notificações, aparência, estado do servidor e do backup | Referência de fase futura |

Fica sem tela de referência: Documentos (F1.6), Saúde (F2), Lembretes (F1.5), a escolha de quem usa o celular e o PIN (app). Quando a fatia chegar, a tela é pedida ao Stitch com o mesmo sistema.

Na barra lateral, os módulos sem tela aparecem como "em breve", sem link e sem foco (`componentes.md`, `NavItem`).

### O que o Stitch tem que a spec não aceita

Quando a tela do Stitch for implementada, estas frases e escolhas **não** passam:

- "Aparelhos" no lugar de **Celular pareado**; "Incluir" no lugar de **Adicionar**; "Remover" no lugar de **Apagar** (apagar pessoa, apagar item); "Para pegar" no lugar de **Abertos**; "Ocultar senha" no lugar de **Esconder**.
- Parentesco como lista de escolha: é texto livre (`../modulos/familia-e-pessoas.md`).
- "Rede local" e `http://nossolar.local`: o servidor é alcançado por HTTPS na rede de casa ou pela VPN (`../04-arquitetura.md`).
- Dica "Apelido: usado para entrar": quem entra usa o **usuário** (`../06-seguranca.md`).
- Valores preenchidos em Entrar (usuário e nome da casa): o campo começa vazio.
- Título "Bem-vindo de volta": fica o título atual da tela, "Quem está entrando?" (`web/src/screens.tsx`).

## App Android (390 × 844)

O Stitch gerou só a web. O app usa **os mesmos tokens e componentes** (`tokens.md`, `componentes.md`) em Compose, e as telas dele são derivadas das da web nas fatias A1 a A5 (`../roadmap.md`): tema, depois Listas, Família, Entrar e pareamento. Para cada tela do app, o Stitch pode ser pedido em formato de celular quando chegar a hora (prompt em `prompt-stitch.md`).

## Tom de voz

O app fala como alguém da casa que anota tudo e avisa na hora certa.

- **Fala como gente da casa.** "Você", frases curtas, sem jargão de sistema.
- **Diz o que fazer.** Botão com verbo ("Tomei", "Conectar", "Adicionar à lista"). Aviso com o próximo passo.
- **Com a criança, mais simples.** Menos palavras, letra maior, ícone sempre junto. Nunca bronca.
- **Na web, igual.** Mesmas frases curtas, com o próximo passo junto do aviso.

| Escreva assim | Evite |
|---|---|
| Sem conexão com a casa. Suas mudanças ficam guardadas e sobem quando a VPN ligar. | Erro de sincronização: falha ao conectar ao endpoint. |
| O RG de Clara vence em 20 dias. | ATENÇÃO! Documento próximo do vencimento!! |
| Davi não tomou o remédio das 14:00. Avisamos Bruno. | Dose não registrada (ID 4821). |
| Nada para hoje. Aproveite a tarde. | Nenhum registro encontrado. |
| Oi, Clara! Falta só uma tarefa. | Você tem 1 tarefa pendente em atraso. |
| Arraste PDFs e fotos para cá. Depois você diz de quem é cada um. | Upload de arquivos: formatos suportados PDF, JPG, PNG. |
| O alarme toca no celular. Aqui você vê e marca, se esquecerem. | Notificações push indisponíveis neste cliente. |
| Quinta, 09:30: você e Bruno estão na reunião de pais. | Conflito de agenda detectado (2 eventos). |

Regras de texto:

- Datas como "Quinta, 10/06" e horas como "09:30" (24 h). "Hoje", "amanhã" e "ontem" quando couber.
- Números com vírgula decimal e ponto de milhar ("82,4 kg", "1.240 kcal").
- Nomes das pessoas como estão no cadastro; "você" quando é o próprio usuário.
- Mensagens de erro dizem o que aconteceu e o que fazer, em uma ou duas frases, sem código técnico. O código vai para o log.
