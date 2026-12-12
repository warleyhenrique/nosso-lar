# CLAUDE.md

Este repositório é o gerenciador familiar de uma família só: um servidor em casa, um app Android nativo que funciona offline e um site com as mesmas funções, só online. Uso pessoal, não comercial. O app se chama **Nosso Lar** (ADR 0032).

## Antes de qualquer tarefa

1. Leia `docs/01-glossario.md`. Use os termos dele no código, nos testes e nas mensagens. Um termo, um significado.
2. Leia os ADRs em `docs/decisoes/` que tocam o que você vai mexer. Eles valem mais que este arquivo e que qualquer spec.
3. Leia a spec da área (`docs/02` a `docs/08`) e, se for um módulo, `docs/modulos/<modulo>.md`.
4. Veja em `docs/roadmap.md` em que fase e fatia a tarefa está. Não construa nada de uma fase futura.

## Como trabalhar aqui

- **Uma fatia vertical por vez.** Cada fatia vai do banco à tela (API, web e app) e termina com os critérios de aceite da spec passando. Não comece a próxima com a atual quebrada.
- **Decisão não muda em silêncio.** Se uma decisão registrada atrapalha, pare e proponha um ADR novo que a substitua (`docs/decisoes/README.md` diz como). Nunca contorne um ADR no código.
- **Spec e código andam juntos.** Mudou o comportamento, atualize a spec no mesmo commit. Termo novo entra no glossário antes de entrar no código.
- **Testes junto com o código.** Toda regra de permissão tem teste (um por linha da matriz de `docs/02-permissoes.md`). Todo cenário de sync de `docs/05-sync.md` vira teste automatizado. Critério de aceite em formato dado/quando/então vira teste.
- **Família de exemplo única.** Telas, testes e carga inicial usam a mesma família fictícia (`docs/familia-de-exemplo.md`). Não invente outra.
- **Saúde é o dado mais sensível.** A regra de quem vê o quê vive na API, nunca só na interface. O celular só recebe a saúde que o usuário pode ver.
- **Nada sai de casa.** Nenhum serviço de terceiros guarda dados da família, exceto o backup criptografado no Backblaze B2 (ADR 0015). Nada de Firebase, analytics ou crash reporting externo.
- **Visual vem do Stitch (ADR 0039).** Ao converter o HTML de `docs/design/stitch/` em componentes React reutilizáveis (`web/src/ui/`), preserve exatamente os tokens de `docs/design/tokens.md` (que vêm do Stitch e vencem o pacote onde divergem, como na sombra), as fontes (Nunito, Figtree, Source Code Pro) e os ícones Material Symbols Outlined, sem criar cores ou estilos fora do sistema. `light-X` do Stitch vira `X`; nada de `dark:`, de `style=` ou de cor arbitrária (`[#...]`); a escala de espaços de 4 px do Tailwind vale. O HTML é referência de disposição: papéis de acesso, nomes de campos e termos vêm do código e do glossário. Tailwind, fontes e ícones entram no build; nenhum CDN nem Google Fonts.
- **Cantos concêntricos.** Peça arredondada encostada no canto de outra segue `docs/design/tokens.md`, "Cantos concêntricos" (raio de dentro = raio de fora − espaço, mínimo `sm`).
- **Português nas telas e nos docs.** Código, nomes de tabela e de função em inglês; textos que o usuário vê em português do Brasil.

## Ciclo de cada fatia

1. **Planejar com o Opus 5.5.** Antes de escrever código, um agente de planejamento (`Plan`, com `model: "opus"`) lê as specs e os ADRs da fatia e devolve o plano, incluindo como testar. O resumo do plano é mandado ao Warley, e o código começa sem esperar resposta, salvo nos casos de "Quando parar e chamar o Warley".
2. **Escrever com o Sonnet.** A implementação segue o plano, na sessão com o modelo Sonnet.
3. **Testar a fatia.** Testes automatizados e o "Pronta quando" de `docs/roadmap.md`. O que depender do Warley (celular, casa, semana de uso) deixa a fatia em `Aguardando teste`.

## O que é automático e o que é do Warley

Sem pedir nada: planejar, criar a branch, escrever, testar, commitar, fazer o push, chamar o revisor, corrigir, abrir o PR, corrigir o CI (com o Auto-fix do app ligado, sem ficar consultando o CI) e mandar o APK e os PNGs.

Só com o ok dele, a cada vez: mesclar na `main`, atualizar o servidor da casa e marcar a fatia como `Pronta`. A visibilidade do repositório e o crédito no GitHub, só ele muda.

### Quando parar e chamar o Warley

- o plano contraria um ADR ou pede um novo;
- há dúvida sobre saúde, permissões ou segurança;
- há risco de perder dados (migração destrutiva, apagar o que não volta);
- envolve custo ou serviço de terceiros;
- falta uma decisão de comportamento que as specs não respondem e que seria cara de desfazer.

Dúvida menor não para o trabalho: siga a recomendação do plano e anote no PR.

## Ao terminar uma fatia

1. Cada fatia é trabalhada numa branch própria, com o nome da fatia (ex.: `f0-1-repositorio-e-contrato`). A branch é criada antes do primeiro arquivo.
2. Ao terminar, rode os testes e confira o "Pronta quando" da fatia em `docs/roadmap.md`.
3. Atualize a coluna "Situação" da fatia em `docs/roadmap.md`: `Pendente`, `Em andamento`, `Aguardando teste` ou `Pronta em AAAA-MM-DD`.
4. Chame o subagente revisor, corrija o que ele apontar de grave e cite no PR o que ficou de fora e por quê. Antes de chamar, faça o commit, salve `git diff main...HEAD` num arquivo temporário fora do repositório e informe o caminho a ele. CI verde não dispensa a revisão: o CI só confere o que já tem teste.
   - **Pode pular** só quando o PR muda apenas docs, textos de tela ou visual (cor, espaço, ícone), sem mudar comportamento; diga no PR que não houve revisão. Mexeu em regra, formulário, sync, permissão, saúde ou banco, revise.
   - **Fatia grande se revisa por partes** (servidor, depois app e web), cada chamada com o diff só da sua parte.
5. Abra um pull request com o nome da fatia no título (ex.: "F0.1 Repositório e contrato") e, na descrição, o que foi feito e como verificar o "Pronta quando".
6. Termine sempre dizendo ao Warley, em poucas linhas: qual fatia foi feita, o link do PR, o que ele precisa testar ou aprovar e qual é a próxima fatia segundo o roadmap.
7. Proponha a próxima fatia numa sessão nova (cartão de nova sessão). Ela não começa na mesma sessão, nem antes do teste da anterior, a não ser que o roadmap diga que podem andar juntas ou que o Warley libere.

## Mapa do repositório

```
CLAUDE.md                 este arquivo
docs/
  00-visao.md             objetivo, princípios, plataformas, fases, fora do escopo
  01-glossario.md         termos
  decisoes/               ADRs (uma decisão por arquivo)
  02-permissoes.md        papéis, matriz de permissões, regra da saúde
  03-modelo-de-dados.md   entidades e campos
  04-arquitetura.md       componentes, stack, Docker Compose, rede
  05-sync.md              protocolo de sincronização e cenários offline
  06-seguranca.md         login, pareamento, PIN, sessões, criptografia
  07-lembretes.md         lembretes, avisados, reforço de dose, push
  08-operacao.md          instalar, atualizar, backup, restaurar
  design/                 tokens, componentes e telas do Stitch (design/stitch/)
  modulos/                uma spec por módulo
  roadmap.md              fases e fatias
contract/                 openapi.yaml, a fonte da verdade da API
server/                   API (Node + TypeScript + Fastify)
web/                      site (React + TypeScript)
android/                  app (Kotlin + Compose + Room) e o cliente da API
infra/                    Docker Compose, scripts de backup e de instalação — começa na F0.2
```

## O que ainda está em aberto

- Licença de uso da TBCA, antes da fase 3.
