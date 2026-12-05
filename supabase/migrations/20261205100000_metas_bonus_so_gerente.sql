-- Vendedora nao le mais metas_bonus direto (valor_meta revelaria o total da loja).
-- Ela recebe as metas bonus pelo servidor (azul-proxy, escopo=loja_dia), so com o % atingido.
drop policy if exists perfil_select_metas_bonus on public.metas_bonus;
create policy perfil_select_metas_bonus on public.metas_bonus for select to authenticated
  using (
    ((auth.jwt() -> 'app_metadata') ->> 'perfil') = 'gerente'
    and ativa
    and (filial_id is null or filial_id = (
      select m.filial_id from public.funcionarias m
      where m.id = nullif(((auth.jwt() -> 'app_metadata') ->> 'func_id'), '')::bigint))
  );
