-- Arquivo assinado devolvido pela vendedora (foto/PDF). Tabela FECHADA: RLS ligado e nenhuma política,
-- só a função de servidor (chave de serviço) lê e grava. O arquivo fica no bucket privado documentos-privados.
create table if not exists public.documento_devolvidos (
  id bigint generated always as identity primary key,
  empresa_id bigint not null,
  documento_id bigint not null references public.documentos(id) on delete cascade,
  func_id bigint not null,
  arquivo_path text not null unique,
  arquivo_nome text,
  enviado_em timestamptz not null default now(),
  unique (documento_id, func_id)
);
alter table public.documento_devolvidos enable row level security;
revoke all on public.documento_devolvidos from anon, authenticated;
