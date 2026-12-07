-- Hidro Leufú · gxmkrerhuuzeeupjliap · Fase 14.1
-- Aplicar manualmente después de aprobar. Requiere Fases 13.1 a 13.3 instaladas.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '10s';

do $preflight$
begin
  if current_user <> 'postgres' then raise exception 'PREFLIGHT_REQUIERE_POSTGRES'; end if;
  if to_regprocedure('public.promociones_cuenta(public.pedidos)') is not null
    or to_regprocedure('public.recuperar_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)') is not null
    or exists (
      select 1 from pg_attribute
      where attrelid = 'public.pedidos'::regclass and attname = 'promociones_cuenta' and not attisdropped
    ) then raise exception 'PREFLIGHT_PROYECCION_O_RPC_YA_EXISTE'; end if;

  -- Huellas de los cuerpos aprobados en 13.1 y 13.2. Ambos lados se
  -- comparan en UTF-8 con CRLF convertido a LF, conservando el LF original.
  if exists (
    select 1
    from (values
      ('public.leer_promociones_pedido_cliente(uuid[])', '30d4fa093678d77e3c2ce3bbe987e7ee9735a1130c547f5e6bdff93ad567ab98', 's', 'sql', true, ''),
      ('operativo_privado.checkout_web_crear(uuid,uuid,jsonb,text,uuid,date,text[],jsonb,boolean)', '669537d59f3b1906488040ac186e9f35d2d9ef842f8ba85061d98566d6ecfbd8', 'v', 'plpgsql', false, 'pg_catalog'),
      ('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)', '58a4fae7eda13519f8abfe60334c67977a4feb6ac0597d9e680296331a67ad71', 'v', 'sql', true, 'pg_catalog')
    ) e(firma, cuerpo_lf, volatilidad, lenguaje, definidor, ruta)
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
    left join pg_language l on l.oid = p.prolang
    where encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') is distinct from e.cuerpo_lf
      or p.provolatile::text is distinct from e.volatilidad
      or l.lanname::text is distinct from e.lenguaje
      or p.prosecdef is distinct from e.definidor
      or pg_get_userbyid(p.proowner) is distinct from 'postgres'
      or not coalesce(p.proconfig @> array[case when e.ruta = '' then 'search_path=""' else 'search_path=' || e.ruta end], false)
      or has_function_privilege('authenticated', p.oid, 'EXECUTE') is distinct from e.definidor
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('service_role', p.oid, 'EXECUTE')
      or (e.lenguaje = 'plpgsql' and not exists (
        select 1 from unnest(p.proconfig) cfg where lower(cfg) = 'timezone=utc'
      ))
  ) then raise exception 'PREFLIGHT_CONTRATOS_FASE_13_DISTINTOS'; end if;

  -- Identidad y catálogo del diagnóstico incorporado en 13.1.
  if to_regprocedure('auth.uid()') is null or (
    select encode(sha256(convert_to(replace(prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex')
    from pg_proc where oid = to_regprocedure('public.es_admin()')
  ) is distinct from '2bfc7af8e3fbca226d408efc58a3c279cdeacf6b8060d759c62cdd72fd03dbcf'
    then raise exception 'PREFLIGHT_IDENTIDAD_CLIENTE'; end if;

  if not exists (
    select 1 from pg_class
    where oid = to_regclass('operativo_privado.checkout_web_intentos')
      and relrowsecurity and pg_get_userbyid(relowner) = 'postgres'
  ) or exists (
    select 1 from (values
      ('clave_idempotencia', 'uuid'), ('usuario_id', 'uuid'), ('cliente_id', 'uuid'), ('resultado', 'jsonb')
    ) e(columna, tipo)
    left join pg_attribute a on a.attrelid = to_regclass('operativo_privado.checkout_web_intentos')
      and a.attname = e.columna and a.attnum > 0 and not a.attisdropped
    where format_type(a.atttypid, a.atttypmod) is distinct from e.tipo
  ) or not exists (
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = to_regclass('operativo_privado.checkout_web_intentos')
      and c.contype = 'p' and cardinality(c.conkey) = 1 and a.attname = 'clave_idempotencia'
  ) or exists (
    select 1 from unnest(array['anon', 'authenticated', 'service_role']) rol
    where has_table_privilege(rol, 'operativo_privado.checkout_web_intentos',
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  ) then raise exception 'PREFLIGHT_REGISTRO_CHECKOUT_INCOMPATIBLE'; end if;
end;
$preflight$;

-- Campo calculado de PostgREST. STABLE comparte el snapshot de la consulta
-- de pedidos e ítems. La función interna mantiene sus filtros de titularidad.
create function public.promociones_cuenta(p public.pedidos)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog
as $proyeccion$
  select public.leer_promociones_pedido_cliente(array[($1).id]);
$proyeccion$;

-- Recuperación exclusiva. Con el mismo bloqueo de 13.1, solo se delega al
-- contrato original cuando ya existe un resultado para el actor y cliente.
create function public.recuperar_pedido_desde_carrito(
  p_cliente_id uuid,
  p_direccion_cliente_id uuid,
  p_items jsonb,
  p_observacion text,
  p_clave_idempotencia uuid,
  p_fecha_entrega date,
  p_metodos_pago_previstos text[],
  p_promociones jsonb
)
returns table(
  pedido_id uuid, numero_pedido text, estado public.estado_pedido,
  subtotal bigint, costo_entrega bigint, descuento bigint, total bigint
)
language plpgsql security definer
set search_path = pg_catalog
as $recuperacion$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'NO_AUTORIZADO'; end if;
  if p_clave_idempotencia is null then raise exception 'CLAVE_IDEMPOTENCIA_REQUERIDA'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'CHECKOUT_REQUIERE_READ_COMMITTED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('checkout_web:' || p_clave_idempotencia::text, 0));
  if not exists (
    select 1 from operativo_privado.checkout_web_intentos i
    join public.clientes c on c.id = i.cliente_id and c.usuario_id = v_actor
    where i.clave_idempotencia = p_clave_idempotencia and i.usuario_id = v_actor
      and i.cliente_id = p_cliente_id and i.resultado is not null
    for share of i
  ) then raise exception 'CHECKOUT_PROMOCIONAL_DESHABILITADO'; end if;

  return query select * from operativo_privado.checkout_web_crear(
    p_cliente_id, p_direccion_cliente_id, p_items, p_observacion, p_clave_idempotencia,
    p_fecha_entrega, p_metodos_pago_previstos, p_promociones, false
  );
end;
$recuperacion$;

revoke all on function public.promociones_cuenta(public.pedidos),
  public.recuperar_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.promociones_cuenta(public.pedidos),
  public.recuperar_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)
  to authenticated;

notify pgrst, 'reload schema';
commit;
