# 0041. Profissionais de saúde pertencem ao perfil de quem os consulta

- **Status:** aceita
- **Data:** 09/12/2026
- **Origem:** Decidido por Warley (conversa de 09/12 sobre a spec de saúde, Q6).

## Contexto

O glossário dizia que o profissional de saúde era um "cadastro compartilhado da família". Mas o nome e a especialidade do médico de um adulto (um psiquiatra, um oncologista) já revelam saúde dele a outro adulto. Isso contraria o ADR 0019.

## Decisão

- Cada profissional de saúde é ligado a uma ou mais pessoas (`person_ids`) e só é visto por quem pode ver a saúde de uma delas (`podeVerSaude`).
- O pediatra dos filhos é cadastrado uma vez e ligado a Clara e Davi; Ana e Bruno, responsáveis dos dois, o veem.
- O profissional do perfil da Ana só é visto pela Ana. Não existe lista da família inteira.
- Ligar o mesmo profissional a mais uma pessoa é uma escolha de quem edita as duas saúdes.

## Consequências

- Substitui a frase "cadastro compartilhado da família" do glossário e de `03-modelo-de-dados.md`.
- O sync de saúde (`05-sync.md`) leva o profissional junto com o perfil: sem `grant` do perfil, o profissional não chega ao celular.
- O mascaramento da agenda não muda: o outro adulto continua vendo só "Compromisso · [nome]".
