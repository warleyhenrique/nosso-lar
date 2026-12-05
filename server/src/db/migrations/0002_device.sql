-- F0.4: celulares pareados (docs/03-modelo-de-dados.md). push_endpoint entra na F0.6.
create table device (
  id uuid primary key,
  user_id uuid not null references "user" (id),
  name text not null check (char_length(name) between 1 and 60),
  paired_at timestamptz not null,
  last_seen_at timestamptz not null,
  app_version text,
  revoked_at timestamptz
);
create index device_user_id on device (user_id);

-- Fica guardado depois da desconexão, para a API responder device_revoked.
create table device_token (
  device_id uuid primary key references device (id) on delete cascade,
  token_hash bytea not null unique,
  created_at timestamptz not null
);
