# Documentos

- **Fase:** F1
- **Decisões:** ADR 0010, 0018, 0028, 0040
- **Modelo:** `document_type`, `document`, `attachment`, `blob` (`../03-modelo-de-dados.md`)
- **Permissões:** linhas "Tipos de documento" e "Documentos e seus arquivos" de `../02-permissoes.md`. Adultos veem os documentos de todos; a criança não vê documentos.
- **Telas:** sem tela do Stitch: derivadas das outras e do kit (`../design/telas.md`)
- **Em três partes:** F1.6a, os dados e o aviso de validade (critérios 2, 3, 8 e o 7 sem arquivo); F1.6b, os arquivos (1, 4, 5, 6, 9 e o 7 completo); F1.6c, documento de mais de uma pessoa (critérios 10 e 11)

## Objetivo

Guardar os documentos de cada pessoa, ou de várias (a certidão de casamento, o documento do carro: dados e arquivo) e avisar antes de vencerem. Os dados ficam sempre no celular; o arquivo vem quando alguém abre ou marca para manter offline.

## Histórias

1. Como adulto, quero fotografar o RG de alguém e guardar com número e validade, para ter à mão quando pedirem.
2. Como adulto, quero ver o número de um documento mesmo sem internet.
3. Como adulto, quero ser avisado antes de um passaporte ou CNH vencer, a tempo de renovar.
4. Como adulto, quero marcar a carteirinha do plano do meu filho como "manter offline", para mostrar no pronto-socorro sem conexão.
5. Como adulto, na web, quero ver todos os documentos numa tabela ordenada por validade.
6. Como adulto, quero trocar o arquivo de um documento renovado sem perder a versão anterior de imediato.
7. Como adulto, quero pôr um documento para mais de uma pessoa (certidão de casamento, documento do carro, contrato), para guardar uma vez só.

## Regras

### Tipo de documento

- Carga inicial (`../03-modelo-de-dados.md`): RG, CPF, CNH (aviso 60 dias), Passaporte (60), Certidão de nascimento, Título de eleitor, Carteirinha do plano de saúde, Outro. Os demais avisam com 30 dias.
- O nome é único (sem contar acento e caixa). Os da carga inicial mudam a antecedência, não o nome.
- Admin e membro criam tipos novos ("Carteira de vacinação do pet", "Contrato de aluguel") e mudam a antecedência. Só o admin apaga um tipo, e só se nenhum documento o usa. Tipos da carga inicial não se apagam.

### Documento

- Campos: pessoas (uma ou mais, obrigatório; a primeira é a do aviso de validade), tipo (obrigatório), título (se vazio, a tela mostra o tipo), número, emissão, validade, antecedência do aviso (sobrepõe a do tipo), notas.
- Um documento pode ter **vários arquivos** (frente e verso, páginas). Cada arquivo é um `attachment` com posição.
- Arquivo: foto pela câmera, foto da galeria ou arquivo (PDF, JPG, PNG, até 20 MB). Fotos são reduzidas antes de subir (`../05-sync.md`).
- O número aparece com botão "Copiar". Copiar não registra acesso; abrir o arquivo registra (`../06-seguranca.md`).

### Validade e aviso

- Com validade preenchida, a API cria o lembrete de validade (`../07-lembretes.md`): N dias antes e no dia, às 09:00, avisando o próprio (adulto) ou os responsáveis (criança) de cada pessoa do documento, sem repetir ninguém.
- Situação calculada e mostrada como chip:

| Situação | Quando | Chip |
|---|---|---|
| Válido | Validade além do aviso | "válido" (sucesso) |
| Vence em X dias | De N dias antes até o próprio dia | "vence em 20 dias", "vence amanhã", "vence hoje" (atenção) |
| Vencido | Validade passou | "vencido" (erro) |
| Sem validade | Campo vazio | nenhum chip |

### Trocar o arquivo (versão anterior)

- "Trocar arquivo" sobe o novo e guarda o atual como versão anterior (`previous_blob_id`). Só uma versão anterior por arquivo (C10).
- A versão anterior aparece em "Versão anterior" no detalhe, com a data da troca. Pode ser aberta ou apagada.
- Trocar de novo descarta a versão anterior antiga.
- Renovar um documento costuma ser trocar o arquivo e mudar a validade; a tela "Documento" oferece "Renovar" que abre as duas coisas juntas.

### Offline

- Estados do arquivo: não baixado, baixado, manter offline (ADR 0040). Detalhes e limite de espaço em `../05-sync.md`.
- Na lista, um ícone mostra os que estão no celular. "Manter offline" é um interruptor no detalhe, por arquivo.
- Abrir um arquivo não baixado sem conexão: aviso, sem erro técnico.
- A marca é da pessoa que a ligou: vale em todos os celulares dela e não muda nada nos dos outros.
- Na web não existe offline; o interruptor liga a mesma marca, para os celulares de quem está usando (dica: "Manter offline nos celulares de Ana").

### Arquivos de um documento

- "Adicionar arquivo" e "Tirar este arquivo" mexem em um arquivo só, sem apagar o documento. Tirar pede confirmação e leva a versão anterior junto.
- "Quem abriu", no detalhe, mostra as aberturas (pessoa, celular ou web, hora) e, à parte, quem baixou para manter offline. Quem vê segue `../02-permissoes.md`. Precisa da conexão com a casa.

## Telas

### App — Documentos

- Entra em "Mais", na barra de baixo.

- Agrupado por pessoa (avatar e nome), cada documento numa linha (o de várias pessoas aparece no grupo de cada uma; com o filtro de uma pessoa, só no dela) com placa de ícone, tipo ou título, número abreviado e chip de situação.
- No topo, um cartão "Vencendo" com os que estão dentro do aviso ou vencidos, se houver.
- Filtro por pessoa (chips). Busca pelo tipo, título ou número.
- (+) "Novo documento": escolher as pessoas (chips; "Toda a família" marca as pessoas cadastradas agora), tipo, tirar foto ou escolher arquivo, depois os dados.
- Fechar o formulário ou a janela de tipo com mudança pergunta antes (`../design/componentes.md`, "Descartar mudanças").

### App — Documento

- Miniaturas dos arquivos no topo; tocar abre o visualizador (zoom, girar, compartilhar com outro app do celular).
- Dados com "Copiar" no número. Chip de situação. "Manter offline" por arquivo.
- Ações: Editar, Renovar, Trocar arquivo, Apagar documento (botão `danger`, com confirmação).

### Web — Documentos

- Tabela (Documento, De quem, Validade, Situação) ordenável, com filtro de pessoa (pega qualquer uma da lista) e "/" para filtrar. "De quem" mostra "Ana e Bruno" e o avatar da primeira.
- Área de envio para arrastar vários arquivos: cada arquivo vira um rascunho de documento em que se escolhe de quem é (uma ou mais pessoas) e o tipo.
- Detalhe do documento ao lado, com o visualizador de PDF.

## Estados vazios e de erro

| Situação | O que aparece |
|---|---|
| Nenhum documento | "Nenhum documento ainda. Comece pelos que você mais procura: RG, CPF e carteirinha do plano." + "Novo documento" |
| Pessoa sem documentos (filtro) | "Nada de Davi por aqui." + "Adicionar para Davi" |
| Arquivo não baixado, sem conexão | "Esse arquivo não está neste celular. Ele baixa quando a VPN ligar. Para ter sempre à mão, use Manter offline." |
| Arquivo acima de 20 MB | "O arquivo tem 34 MB. O limite é 20 MB: tente uma foto ou um PDF menor." |
| Tipo não aceito | "Só dá para guardar PDF, JPG ou PNG." |
| Limite de espaço offline cheio | Aviso em Ajustes (`../05-sync.md`) |
| Envio do arquivo falhou | Linha do arquivo com "Não subiu ainda. Tento de novo sozinho." Os dados do documento já ficam salvos |

## Critérios de aceite

1. **Dado** Bruno offline, **quando** cria o RG de Davi com foto e número, **então** os dados aparecem na hora, e depois do sync o documento e a foto chegam à Ana e à web.
2. **Dado** a CNH da Ana vence em 20/07/2027 e o tipo CNH avisa com 60 dias, **quando** o documento é salvo, **então** existe um lembrete de validade para 21/05/2027 09:00 avisando só a Ana.
3. **Dado** hoje 10/06/2027, **quando** Ana abre Documentos, **então** a CNH dela aparece no cartão "Vencendo" com o chip "vence em 40 dias".
4. **Dado** a carteirinha de Davi marcada "manter offline" no celular da Ana, **quando** o limite de espaço é atingido, **então** ela continua no celular.
5. **Dado** o arquivo da CNH da Ana, **quando** Bruno o abre, **então** fica registrado no histórico de acesso que Bruno abriu, de qual celular e quando.
6. **Dado** a CNH da Ana com arquivo, **quando** Ana troca o arquivo, **então** o novo vira o principal e o antigo aparece em "Versão anterior"; trocando de novo, sobra só a versão imediatamente anterior.
7. **Dado** Ana apaga o RG de Bruno, **quando** confirma, **então** o documento e o arquivo somem do servidor e dos dois celulares, junto com o lembrete de validade dele.
8. **Dado** um usuário `child` (teste), **quando** pede a lista de documentos, **então** recebe uma lista vazia e `404` ao pedir um documento pelo id.
9. **Dado** dois documentos com o mesmo PDF, **quando** os dois sobem, **então** o servidor guarda um só arquivo.
10. **Dado** o contrato de aluguel de Ana e Bruno com validade, **quando** é salvo, **então** existe um lembrete avisando Ana e Bruno, sobre Ana (a primeira), e o documento aparece no filtro de cada um. Apagar Bruno deixa o documento com Ana e o aviso só para ela; apagar Ana e Bruno apaga o documento.
11. **Dado** o app 250, **quando** cria ou muda um documento com `person_id`, **então** a casa guarda `[person_id]` e devolve `person_id` (a primeira) nos documentos de várias pessoas.

## Fora desta fase

- Busca em tudo (Ctrl K) cobre documentos na F1 (`../design/componentes.md`). Baixar a tabela como planilha fica para depois (`../roadmap.md`).
- Leitura automática do documento (OCR) e scanner com recorte: não (ADR 0018).
- Mais de uma versão anterior.
- Compartilhar documento com alguém de fora pelo sistema. O celular pode mandar o arquivo para outro app do próprio celular, por escolha da pessoa.
