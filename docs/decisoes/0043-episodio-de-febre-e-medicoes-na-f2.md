# 0043. Episódio de febre e medições manuais entram na F2

- **Status:** aceita
- **Data:** 09/12/2026
- **Origem:** Decidido por Warley (conversa de 09/12 sobre a spec de saúde).

## Contexto

O Warley quer acompanhar peso e crescimento dos filhos, peso dos adultos e episódios de febre com a hora do remédio e alerta de medir a cada X minutos. Peso estava só na F3, atrás do Health Connect (ADR 0020); a febre não estava em lugar nenhum.

## Decisão

- Peso e altura, de adultos e crianças, entram na F2 (F2.7) com registro manual. A F3 acrescenta a leitura do Health Connect na mesma `measurement`, sem trocar nada do que já existe.
- O episódio de febre (F2.6) é uma entidade própria (`fever_episode`); cada temperatura é uma `measurement` do tipo `temperature_c` ligada ao episódio.
- O alerta de medir é alarme local em todos os avisados, como o da dose, a cada `intervalo` depois da última medição. O episódio só termina quando alguém o encerra; o app apenas sugere encerrar.
- O gráfico marca as doses de remédio da pessoa dentro do episódio sozinho, sem ligação à mão.
- Crescimento da criança é o gráfico dela: sem curvas da OMS, sem percentis e sem dizer se está dentro da curva.
- O app registra e lembra; não interpreta. Não diz gravidade nem o que fazer.

## Consequências

- Mesma regra de privacidade da saúde (ADR 0019): só o dono e os responsáveis veem.
- O roadmap ganha F2.6 e F2.7. A F3 deixa de ter peso e altura manuais, e fica com Health Connect, glicose, passos, sono e alimentação.
- Curvas da OMS, IMC, meta de peso e lembrete de se pesar ficam para um ADR novo, se vierem.
