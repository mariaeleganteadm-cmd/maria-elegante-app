-- Rateio de vendas feitas por um código da Azul sem dona (ex.: "TC" em Três Corações).
-- Formato: {"<codigo_vendedor_azul>": [func_id, func_id, ...]} -> divide em partes iguais.
alter table public.filiais add column if not exists azul_rateio jsonb;
update public.filiais set azul_rateio = '{"27":[10,11]}'::jsonb where id = 2 and azul_rateio is null; -- TC: metade Edna (10), metade Nayara (11)
