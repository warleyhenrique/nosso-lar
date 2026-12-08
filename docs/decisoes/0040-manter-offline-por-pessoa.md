# 0040. Manter offline por pessoa, ligado no app ou na web

- **Status:** aceita
- **Data:** 08/12/2026
- **Origem:** Decidido por Warley (08/12/2026, plano da F1.6b).
- **Substitui:** 0006

## Contexto

O ADR 0006 fazia de "manter offline" uma marca por celular. A web não tem offline, mas a pessoa quer, do computador, deixar a carteirinha do filho garantida no celular. E quem tem dois celulares teria de marcar em cada um.

## Decisão

- Os dados dos documentos (tipo, número, validade) estão sempre no celular. (continua do 0006)
- O arquivo é baixado quando aberto, ou fica baixado se a pessoa marcou "manter offline". (continua do 0006)
- A marca "manter offline" é por pessoa (usuário) e por arquivo, e fica guardada na casa. Liga e desliga no app ou na web. Todos os celulares dessa pessoa baixam o arquivo assim que puderem e não o apagam para liberar espaço.
- A marca de uma pessoa não muda nada no celular de outra.
- O limite de espaço continua por celular (ADR 0018).
- A marca vale para o arquivo atual. A versão anterior não fica presa.

## Consequências

- Há uma entidade sincronizada nova, `keep_offline`, que vai só aos celulares da própria pessoa.
- Cada arquivo continua, em cada celular, num estado: não baixado, baixado, manter offline.
- Baixar para manter offline entra no histórico de acesso como "baixou para manter offline", separado de "abriu".
