-- F0.6: endereço de push de cada celular (docs/03-modelo-de-dados.md). Nunca vai para o log.
alter table device
  add column push_endpoint text check (char_length(push_endpoint) <= 512),
  add column push_key text check (char_length(push_key) <= 100),
  add column push_auth text check (char_length(push_auth) <= 40),
  add constraint device_push_complete check (num_nulls(push_endpoint, push_key, push_auth) in (0, 3));
