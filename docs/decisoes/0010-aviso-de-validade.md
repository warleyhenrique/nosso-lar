# 0010. Aviso automático antes da validade

- **Status:** aceita
- **Data:** 30/11/2026, revisada em 04/12/2026
- **Origem:** Decidido por Warley (Q10 e revisão de 04/12).
- **Revisa:** Q10 de 30/11 (validade sem alerta).

## Contexto

A Q10 decidiu só um campo de validade. Com vacinas e receitas, esquecer o vencimento passou a custar caro.

## Decisão

- Documentos, receitas e vacinas com validade geram um aviso automático N dias antes.
- N vem do tipo de documento (padrão 60 dias para passaporte e CNH, 30 para os outros) e pode ser mudado no item.
- Os avisados padrão são os responsáveis da pessoa ou, se for adulto, o próprio.

## Consequências

O aviso é um lembrete comum (ADR 0008), criado e atualizado pelo sistema.
