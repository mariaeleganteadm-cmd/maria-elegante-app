-- Metas bônus: prêmio em R$ para quem vender X num dia/período (já aplicada no projeto).
create table if not exists public.metas_bonus (
  id bigint generated always as identity primary key,
  empresa_id bigint,
  nome text not null,
  data_ini date not null,
  data_fim date not null,
  valor_meta numeric not null check (valor_meta > 0),
  premio numeric not null check (premio > 0),
  filial_id bigint references public.filiais(id) on delete cascade,
  perfis text not null default 'vendedora' check (perfis in ('vendedora','gerente','todas')),
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  check (data_fim >= data_ini)
);
alter table public.metas_bonus enable row level security;
revoke all on public.metas_bonus from anon;
grant select, insert, update, delete on public.metas_bonus to authenticated;
create policy gestor_all_metas_bonus on public.metas_bonus for all to authenticated
  using (((auth.jwt() -> 'app_metadata') ->> 'perfil') = 'gestor')
  with check (((auth.jwt() -> 'app_metadata') ->> 'perfil') = 'gestor');
create policy perfil_select_metas_bonus on public.metas_bonus for select to authenticated
  using (
    ((auth.jwt() -> 'app_metadata') ->> 'perfil') in ('gerente','vendedora')
    and ativa
    and (filial_id is null or filial_id = (
      select m.filial_id from public.funcionarias m
      where m.id = nullif(((auth.jwt() -> 'app_metadata') ->> 'func_id'), '')::bigint))
  );
