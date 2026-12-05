-- F1.1c: o depósito de arquivos e a foto de perfil (ADR 0037, docs/03-modelo-de-dados.md).
create table blob (
  sha256 text primary key check (sha256 ~ '^[0-9a-f]{64}$'),
  mime text not null check (mime in ('image/jpeg', 'image/png')),
  size integer not null,
  width integer not null,
  height integer not null,
  has_metadata boolean not null,
  thumb_sha256 text,
  created_at timestamptz not null,
  created_by uuid references "user" (id)
);

alter table person add column photo_sha256 text references blob (sha256);
create index person_photo on person (photo_sha256) where photo_sha256 is not null;
