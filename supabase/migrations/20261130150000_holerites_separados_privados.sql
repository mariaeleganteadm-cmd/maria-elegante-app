-- Holerites: PDF separado por pessoa, guardado em bucket privado, com conferência de nomes.
--
-- holerite_nomes: como o nome da funcionária aparece no PDF da contabilidade (nome completo),
--   aprendido na primeira conferência feita pela gestora. Tabela FECHADA (RLS sem políticas):
--   só a função do servidor lê e grava, para ninguém conseguir trocar o destino de um holerite.
-- holerites.arquivo_path: caminho do PDF só dessa funcionária no bucket privado holerites-privados.
-- holerites.paginas: páginas do PDF original que foram para esse arquivo (conferência).
create table if not exists public.holerite_nomes (
  id bigint generated always as identity primary key,
  empresa_id bigint not null,
  func_id bigint not null references public.funcionarias(id) on delete cascade,
  nome_norm text not null,
  created_at timestamptz not null default now(),
  unique (empresa_id, nome_norm)
);
alter table public.holerite_nomes enable row level security;
comment on table public.holerite_nomes is 'Nome como aparece no PDF de holerites (normalizado, sem acento) -> funcionária. Só o servidor acessa.';

alter table public.holerites
  add column if not exists arquivo_path text,
  add column if not exists paginas integer[];

-- Bucket PRIVADO e só PDF: sem políticas em storage.objects, só a chave de serviço (função do
-- servidor) lê e grava. A funcionária recebe um link assinado de 60 s depois que a função
-- confere que o holerite é dela e já foi compartilhado.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('holerites-privados', 'holerites-privados', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;
