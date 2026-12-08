-- O APK publicado na casa (ADR 0029). No disco fica só o arquivo da versão mais nova.
create table app_release (
  version_code bigint primary key,
  version_name text not null,
  sha256 text not null,
  size_bytes bigint not null,
  cert_sha256 text not null,
  published_at timestamptz not null
);
