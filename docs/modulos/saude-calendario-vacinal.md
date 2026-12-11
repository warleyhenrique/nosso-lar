# Calendário de vacinação embutido (F2.3)

Gerado de `server/src/modules/health/vaccination-calendar.ts`; o teste falha se os dois divergirem (ADR 0042).

Fonte: Instrução Normativa do Calendário Nacional de Vacinação 2026, 4ª edição, de 08/10/2026, em gov.br/saude.

**Conferido por:** (Warley) **em:** (data)

"escolha do plano" é onde o arquivo interpreta a norma: DTP separada da Penta, a pneumocócica num grupo só, a covid pelo esquema da Pfizer. As páginas são aproximadas. Ficam fora a gripe anual, as vacinas de gestante, as doses periódicas e os resgates de adolescente: registram-se como dose avulsa.

| Vacina | Dose | Idade | Página | Origem | Texto da IN |
|---|---|---|---|---|---|
| Hepatite B | dose ao nascer | ao nascer | p. 7 | lido na IN | 1 dose, logo após o nascimento |
| BCG | dose única | ao nascer | p. 9 | lido na IN | dose única ao nascer |
| Penta (DTP+HB+Hib) | 1ª dose | 2 meses | p. 13 | lido na IN |  |
| Penta (DTP+HB+Hib) | 2ª dose | 4 meses | p. 13 | lido na IN |  |
| Penta (DTP+HB+Hib) | 3ª dose | 6 meses | p. 13 | lido na IN |  |
| DTP | 1º reforço | 15 meses | p. 13 | escolha do plano | com uso da vacina DTP |
| DTP | 2º reforço | 4 anos | p. 13 | escolha do plano | com uso da vacina DTP |
| VIP (poliomielite) | 1ª dose | 2 meses | p. 15 | lido na IN |  |
| VIP (poliomielite) | 2ª dose | 4 meses | p. 15 | lido na IN |  |
| VIP (poliomielite) | 3ª dose | 6 meses | p. 15 | lido na IN |  |
| VIP (poliomielite) | 1º reforço | 15 meses | p. 15 | lido na IN |  |
| VIP (poliomielite) | 2º reforço | 4 anos | p. 15 | lido na IN |  |
| Rotavírus | 1ª dose | 2 meses | p. 17 | lido na IN |  |
| Rotavírus | 2ª dose | 4 meses | p. 17 | lido na IN |  |
| Pneumocócica | 1ª dose (VPC 20) | 2 meses | p. 22 | escolha do plano |  |
| Pneumocócica | 2ª dose (VPC 10) | 4 meses | p. 22 | escolha do plano |  |
| Pneumocócica | reforço (VPC 20) | 12 meses | p. 22 | escolha do plano |  |
| Meningocócica C | 1ª dose | 3 meses | p. 23 | lido na IN |  |
| Meningocócica C | 2ª dose | 5 meses | p. 23 | lido na IN |  |
| Meningocócica ACWY | reforço | 12 meses | p. 23 | lido na IN |  |
| Meningocócica ACWY | dose aos 11 anos | 11 anos | p. 36 | lido na IN | 1 dose aos 11 anos |
| Covid-19 | 1ª dose | 6 meses | p. 28 | escolha do plano |  |
| Covid-19 | 2ª dose | 7 meses | p. 28 | escolha do plano |  |
| Covid-19 | 3ª dose | 9 meses | p. 28 | escolha do plano |  |
| Febre amarela | 1ª dose | 9 meses | p. 30 | lido na IN |  |
| Febre amarela | reforço | 4 anos | p. 30 | lido na IN |  |
| Tríplice viral (SCR) | 1ª dose | 12 meses | p. 37 | lido na IN |  |
| Tríplice viral (SCR) | 2ª dose | 15 meses | p. 37 | lido na IN |  |
| Varicela | 1ª dose | 15 meses | p. 42 | lido na IN |  |
| Varicela | 2ª dose | 4 anos | p. 42 | lido na IN |  |
| Hepatite A | dose única | 15 meses | p. 46 | lido na IN |  |
| HPV | dose única | 9 anos | p. 48 | lido na IN | 1 dose para meninas e meninos, aos 9 anos |
| Dengue | 1ª dose | 10 anos | p. 51 | lido na IN | 2 doses aos 10 anos de idade, com intervalo de 3 meses |
| Dengue | 2ª dose | 10 anos e 3 meses | p. 51 | lido na IN | 2 doses aos 10 anos de idade, com intervalo de 3 meses |
