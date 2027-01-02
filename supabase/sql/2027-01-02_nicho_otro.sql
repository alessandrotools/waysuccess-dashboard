-- Formulario (Agustín, 02-01-2027): «Ninguno de estos…» pasa a ser «Otro» + texto libre (campo GHL 25Mowx5Ow18lAYnM467e, obligatorio solo con «Otro»).
-- Misma regla de siempre: con menos de $50k al mes no califica. nicho_grupo('Otro') ya daba «Otro rubro». Aplicado como nicho_otro_0201.
do $do$
declare d text; n text;
begin
  select pg_get_functiondef('public.ecommerce_bajo_50k'::regproc) into d;
  n := replace(d, '(real\s*estate|realtor|^\s*ninguno)', '(real\s*estate|realtor|^\s*ninguno|^\s*otro\s*$)');
  if n = d then raise exception 'ecommerce_bajo_50k'; end if; execute n;
  select pg_get_functiondef('public.mi_dia'::regproc) into d;
  n := replace(d, 'ct.custom_fields ->> ''Zx82M03hxVfg98NtIvGD'' negocio', 'public.nicho_escrito(ct.custom_fields) negocio');
  if n = d then raise exception 'mi_dia'; end if;
  create or replace function public.nicho_escrito(cf jsonb) returns text language sql immutable set search_path to '' as $f$
    select case when v ~* '^\s*otro\s*$' then 'Otro' || coalesce(': ' || nullif(btrim(cf ->> '25Mowx5Ow18lAYnM467e'), ''), '') else v end
    from (select coalesce(case when jsonb_typeof(cf -> 'Zx82M03hxVfg98NtIvGD') = 'array' then cf -> 'Zx82M03hxVfg98NtIvGD' ->> 0 end, cf ->> 'Zx82M03hxVfg98NtIvGD') v) x $f$;
  execute n;
  select pg_get_functiondef('public.control_calendario'::regproc) into d;
  n := replace(d, 'nullif(split_part(split_part(coalesce(c.custom_fields -> ''Zx82M03hxVfg98NtIvGD'' ->> 0, c.custom_fields ->> ''Zx82M03hxVfg98NtIvGD''), '' ('', 1), '' / mi negocio'', 1), '''')',
    'case when public.nicho_escrito(c.custom_fields) ~ ''^Otro'' then public.nicho_escrito(c.custom_fields) else nullif(split_part(split_part(public.nicho_escrito(c.custom_fields), '' ('', 1), '' / mi negocio'', 1), '''') end');
  if n = d then raise exception 'control_calendario'; end if; execute n;
end $do$;
