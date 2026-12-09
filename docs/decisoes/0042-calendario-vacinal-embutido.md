# 0042. Calendário nacional de vacinação embutido, só até os 19 anos

- **Status:** aceita
- **Data:** 09/12/2026
- **Origem:** Decidido por Warley (conversa de 09/12 sobre a spec de saúde, Q3, Q5, Q8 e Q9).

## Contexto

Registrar só o que foi aplicado deixa a família sem saber o que falta. O calendário oficial dá a lista de doses esperadas por idade.

## Decisão

- O servidor traz o Calendário Nacional de Vacinação do Ministério da Saúde (PNI) para crianças e adolescentes, de 0 a 19 anos, como um arquivo de dados versionado no repositório. Não inclui adulto, idoso nem vacinas só da rede particular.
- Para cada pessoa com data de nascimento dentro dessa faixa, a API cria as doses esperadas, sem data de aplicação. Para adulto a carteira é só registro à mão.
- A data esperada de cada dose conta da data de nascimento. O app não recalcula atraso nem esquema de recuperação: é aviso de data, não orientação médica.
- Só a próxima dose de cada vacina vira evento de saúde na agenda; as outras só aparecem na carteira.
- Dose esperada que chegou na data sem registro gera um aviso no canal "Avisos" para os responsáveis e o chip "atrasada". Não há alarme repetido.
- A tabela é conferida contra a Instrução Normativa do ano em vigor pelo Warley, antes de a F2.3 ser marcada como pronta. Quando o Ministério mudar o calendário, muda-se o arquivo e sai uma versão nova do servidor.

## Consequências

- O app não é fonte médica: a tela da carteira diz isso e manda conferir com o posto ou o pediatra.
- Fonte: Instrução Normativa que instrui o Calendário Nacional de Vacinação 2026, em gov.br/saude.
- Mudar a data de nascimento recalcula só as doses ainda não aplicadas.
