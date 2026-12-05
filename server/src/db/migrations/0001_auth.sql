-- F0.3: pessoa, usuário, sessão web e espera por tentativas (docs/03-modelo-de-dados.md).
create table person (
  id uuid primary key,
  name text not null,
  nickname text,
  color text,
  lives_here boolean not null default true,
  created_at timestamptz not null,
  created_by uuid,
  updated_at timestamptz not null,
  deleted_at timestamptz
);

create table "user" (
  id uuid primary key,
  person_id uuid not null unique references person (id),
  login text not null unique check (login ~ '^[a-z0-9.]{3,64}$'),
  password_hash text not null,
  role text not null check (role in ('admin', 'member', 'child')),
  active boolean not null default true,
  must_change_password boolean not null default true,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

alter table person add foreign key (created_by) references "user" (id);

create table web_session (
  id uuid primary key,
  token_hash bytea not null unique,
  user_id uuid not null references "user" (id) on delete cascade,
  created_at timestamptz not null,
  last_seen_at timestamptz not null,
  remember boolean not null
);

-- Guarda o SHA-256 do login: quem digitar a senha no campo errado não a deixa no banco.
create table login_throttle (
  login_hash text primary key,
  failures integer not null,
  locked_until timestamptz,
  updated_at timestamptz not null
);
