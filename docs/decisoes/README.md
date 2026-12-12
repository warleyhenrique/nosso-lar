# Decisões (ADRs)

Cada arquivo registra uma decisão: contexto, decisão e consequências. Os ADRs valem mais que qualquer spec ou que o CLAUDE.md. Se uma spec contradiz um ADR, o ADR vence e a spec está errada.

## Como mudar uma decisão

1. Nunca edite a decisão de um ADR aceito. Crie um ADR novo, com o próximo número, que diga "Substitui: NNNN" e por quê.
2. No ADR antigo, mude só o status para "substituída por NNNN".
3. Atualize no mesmo commit as specs e o glossário afetados.
4. Uma decisão que muda o que a família vê ou o que guarda precisa do ok do Warley antes de virar ADR.

## Origem

"Warley" quer dizer que ele escolheu a opção. "Proposta aceita" quer dizer que veio como recomendação nas revisões de 04/12/2026 e vale até ele dizer o contrário. Q1 a Q18 são as perguntas da conversa de 30/11; P, C e T são os itens do doc de pendências.

## Índice

| ADR | Decisão | Origem |
|---|---|---|
| [0001](0001-usuarios-e-papeis.md) | Usuários e papéis | Warley |
| [0002](0002-uma-familia-por-servidor.md) | Uma família por servidor | Warley |
| [0003](0003-acesso-so-por-vpn.md) | Acesso de fora de casa só pela VPN | Warley |
| [0004](0004-servidor-node-typescript-postgres.md) | Servidor em Node e TypeScript com Postgres | Warley |
| [0005](0005-escola-e-etiqueta.md) | Escola é etiqueta, não módulo | Warley |
| [0006](0006-documentos-offline-sob-demanda.md) | Documentos offline: dados sempre, arquivo sob demanda | Warley |
| [0007](0007-o-que-a-crianca-ve.md) | O que a criança vê e faz | Warley |
| [0008](0008-lembretes-e-avisados.md) | Lembretes: alarme local em cada avisado | Warley |
| [0009](0009-repeticao-simples.md) | Repetição simples para eventos e tarefas | Warley |
| [0010](0010-aviso-de-validade.md) | Aviso automático antes da validade | Warley |
| [0011](0011-listas-e-tarefas.md) | Listas são para marcar; tarefas não moram em lista | Warley |
| [0012](0012-conflitos-por-campo.md) | Conflito: a última alteração por campo vence | Warley |
| [0013](0013-grupos-so-rotulo.md) | Grupos são só rótulo | Warley |
| [0014](0014-dados-da-pessoa.md) | O que a pessoa guarda | Warley |
| [0015](0015-backup-fora-do-app.md) | Backup fora do app, criptografado, no B2 e num HD | Warley |
| [0016](0016-android-kotlin-compose-room.md) | App Android em Kotlin, Compose e Room, Android 14 ou mais novo | Warley |
| [0017](0017-web-paridade-so-online.md) | Web com as mesmas funções, só online, só para adultos | Warley |
| [0018](0018-anexos-arquivo-ou-foto.md) | Anexos: escolher arquivo ou tirar foto | Warley |
| [0019](0019-privacidade-da-saude.md) | Saúde: dono e responsáveis | Warley |
| [0020](0020-alimentacao-hibrida.md) | Alimentação: Health Connect para medir, diário próprio para comer | Warley |
| [0021](0021-exames-so-pdf.md) | Exames: só o PDF por enquanto | Warley |
| [0022](0022-servidor-dedicado-com-docker.md) | Servidor dedicado com Docker Compose | Warley |
| [0023](0023-vpn-tunel-dividido-e-certificado.md) | VPN sempre ligada, só para o tráfego de casa, com certificado público | Warley |
| [0024](0024-repositorio-unico.md) | Um repositório só para specs e código | Warley |
| [0025](0025-api-fastify-web-react-openapi.md) | API Fastify, web React, contrato OpenAPI | Proposta aceita |
| [0026](0026-push-proprio-unifiedpush.md) | Push próprio com ntfy, dentro da VPN | Proposta aceita |
| [0027](0027-sync-por-registro-de-mudancas.md) | Sync por registro de mudanças com cursor | Proposta aceita |
| [0028](0028-criptografia-em-repouso.md) | Criptografia em repouso e apagar de verdade | Proposta aceita |
| [0029](0029-atualizacao-do-app-sem-play-store.md) | Atualizar o app sem a Play Store | Proposta aceita |
| [0030](0030-entrega-por-fases.md) | Entrega por fases e tela Hoje por cartões | Proposta aceita |
| [0031](0031-sessao-e-pin.md) | Sessão da web, PIN do app e senha esquecida | Proposta aceita |
| [0032](0032-nome-nosso-lar.md) | Nome do app: Nosso Lar | Warley |
| [0033](0033-uma-vpn-com-alcance-por-celular.md) | Uma VPN só, com alcance por celular (substitui a 0023) | Warley |
| [0034](0034-identificador-do-pacote.md) | Identificador do pacote Android | Warley |
| [0035](0035-apk-montado-no-ci.md) | O APK é montado e assinado no CI | Warley |
| [0036](0036-celular-com-root.md) | Celular com root é aceito, sem detecção | Warley |
| [0037](0037-foto-de-perfil.md) | Foto de perfil não é anexo | Proposta aceita |
| [0038](0038-uso-dos-favoritos-contado-pela-casa.md) | O uso dos favoritos é contado pela casa | Proposta aceita |
| [0039](0039-visual-stitch-tailwind-material-symbols.md) | Visual do Google Stitch, com Tailwind e Material Symbols dentro de casa | Warley |
| [0040](0040-manter-offline-por-pessoa.md) | Manter offline por pessoa, ligado no app ou na web (substitui a 0006) | Warley |
| [0041](0041-profissionais-de-saude-por-perfil.md) | Profissionais de saúde pertencem ao perfil de quem os consulta | Warley |
| [0042](0042-calendario-vacinal-embutido.md) | Calendário nacional de vacinação embutido, só até os 19 anos | Warley |
| [0043](0043-episodio-de-febre-e-medicoes-na-f2.md) | Episódio de febre e medições manuais entram na F2 | Warley |
| [0044](0044-ficha-sem-login-copia-separada.md) | Ficha de emergência sem login: cópia separada no celular | Warley |
| [0045](0045-ideias-de-usabilidade-do-one-roof.md) | Ideias de usabilidade do One Roof, no visual do Nosso Lar (proposta) | Warley |
