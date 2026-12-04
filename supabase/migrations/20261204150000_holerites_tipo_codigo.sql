-- Holerites: tipo (mensal, 13º adiantamento, 13º salário, férias, rescisão) e código da contabilidade nos nomes aprendidos.
-- Antes, 13º adiantamento e folha mensal do mesmo mês caíam na mesma chave (funcionária + mês + ano) e um substituía o outro.
alter table public.holerites       add column if not exists tipo text not null default 'mensal';
alter table public.holerite_lotes  add column if not exists tipo text not null default 'mensal';
alter table public.holerite_nomes  add column if not exists codigo text;

-- tudo que já existe foi enviado a partir dos PDFs "AD 13" (13º adiantamento)
update public.holerite_lotes set tipo = '13_adiantamento' where pdf_nome ilike '%13%';
update public.holerites      set tipo = '13_adiantamento' where lote_id in (select id from public.holerite_lotes where tipo = '13_adiantamento');

alter table public.holerites      drop constraint if exists holerites_tipo_chk;
alter table public.holerites      add constraint holerites_tipo_chk check (tipo in ('mensal','13_adiantamento','13_salario','ferias','rescisao'));
alter table public.holerite_lotes drop constraint if exists holerite_lotes_tipo_chk;
alter table public.holerite_lotes add constraint holerite_lotes_tipo_chk check (tipo in ('mensal','13_adiantamento','13_salario','ferias','rescisao'));
