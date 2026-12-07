-- Hidro Leufú · gxmkrerhuuzeeupjliap · Fase 13.2
-- Instalar manualmente como postgres después de aprobar.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '10s';

do $preflight$
declare
  v_faltan text;
  v_validador regprocedure := to_regprocedure('public.validar_versiones_publicas_carrito(uuid[])');
  v_es_admin regprocedure := to_regprocedure('public.es_admin()');
begin
  if current_user <> 'postgres' then raise exception 'PREFLIGHT_REQUIERE_POSTGRES'; end if;

  -- Contratos de columnas del diagnóstico incorporado en 13.1 y portadas de 11.4.
  with esperado(tabla, columna, tipo) as (values
    ('pedidos','id','uuid'), ('pedidos','cliente_id','uuid'),
    ('clientes','id','uuid'), ('clientes','usuario_id','uuid'), ('clientes','activo','boolean'),
    ('pedido_promociones','id','uuid'), ('pedido_promociones','pedido_id','uuid'),
    ('pedido_promociones','promocion_version_id','uuid'), ('pedido_promociones','unidades','bigint'),
    ('pedido_promociones','total_original_clp','bigint'), ('pedido_promociones','total_promocional_clp','bigint'),
    ('promocion_versiones','id','uuid'), ('promocion_versiones','promocion_id','uuid'),
    ('promocion_versiones','nombre','text'), ('promocion_versiones','publicada','boolean'),
    ('promocion_versiones','total_original_clp','bigint'), ('promocion_versiones','total_promocional_clp','bigint'),
    ('promociones','id','uuid'), ('promociones','version_activa_id','uuid'),
    ('promocion_portadas','version_id','uuid'), ('promocion_portadas','promocion_id','uuid'),
    ('promocion_portadas','clave','uuid'), ('promocion_portadas','imagen','bytea'),
    ('items_pedido','id','uuid'), ('items_pedido','pedido_id','uuid'),
    ('items_pedido','pedido_promocion_id','uuid'), ('items_pedido','promocion_version_id','uuid'),
    ('items_pedido','promocion_componente_id','uuid'), ('items_pedido','cantidad','numeric(12,3)'),
    ('items_pedido','nombre_producto_snapshot','text'), ('items_pedido','nombre_presentacion_snapshot','text'),
    ('items_pedido','unidad_snapshot','text'), ('items_pedido','modo_cantidad_snapshot','text'),
    ('promocion_componentes','id','uuid'), ('promocion_componentes','promocion_version_id','uuid'),
    ('promocion_componentes','posicion','integer'), ('promocion_componentes','cantidad_presentacion_snapshot','numeric')
  )
  select string_agg(e.tabla || '.' || e.columna, ', ' order by e.tabla, e.columna) into v_faltan
  from esperado e
  left join pg_attribute a on a.attrelid = to_regclass('public.' || e.tabla)
    and a.attname = e.columna and a.attnum > 0 and not a.attisdropped
  where format_type(a.atttypid, a.atttypmod) is distinct from e.tipo;

  if v_faltan is not null then raise exception 'PREFLIGHT_COLUMNAS_INCOMPATIBLES: %', v_faltan; end if;
  if to_regprocedure('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)') is null
    or to_regprocedure('public.cancelar_pedido_cliente(uuid,text)') is null then
    raise exception 'PREFLIGHT_CONTRATO_PEDIDOS';
  end if;

  -- La huella esperada de 13.1 ya se calculó en UTF-8 tras normalizar CRLF a LF.
  -- Se aplica la misma normalización al cuerpo instalado antes de compararlo.
  if (select encode(sha256(convert_to(replace(prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex')
      from pg_proc where oid = v_validador)
    is distinct from '29fd9b84392139d44a8b5bc57c4fc8e9d9d3695bf8bdc3c0e605ab118f79f66f' then
    raise exception 'PREFLIGHT_VALIDADOR_PROMOCIONAL';
  end if;
  if (select encode(sha256(convert_to(replace(prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex')
      from pg_proc where oid = v_es_admin)
    is distinct from '2bfc7af8e3fbca226d408efc58a3c279cdeacf6b8060d759c62cdd72fd03dbcf'
    or to_regprocedure('auth.uid()') is null then
    raise exception 'PREFLIGHT_IDENTIDAD_CLIENTE';
  end if;
  if to_regprocedure('public.leer_promociones_pedido_cliente(uuid[])') is not null
    or to_regprocedure('public.leer_portada_pedido_cliente(uuid)') is not null then
    raise exception 'PREFLIGHT_RPCS_YA_EXISTEN';
  end if;
end;
$preflight$;

create function public.leer_promociones_pedido_cliente(p_pedidos uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'pedidoId', p.id, 'versionId', v.id, 'nombre', v.nombre,
    'versionCandidataId', candidata.id, 'portadaId', portada.clave,
    'unidades', g.unidades, 'originalPack', v.total_original_clp::text,
    'precioPack', v.total_promocional_clp::text, 'subtotal', g.total_promocional_clp::text,
    'ahorro', (g.total_original_clp - g.total_promocional_clp)::text,
    'componentes', detalle.componentes
  ) order by p.id, g.id), '[]'::jsonb)
  from public.pedidos p
  join public.clientes c on c.id = p.cliente_id and c.activo and c.usuario_id = (select auth.uid())
  join public.pedido_promociones g on g.pedido_id = p.id
  join public.promocion_versiones v on v.id = g.promocion_version_id
  join public.promociones promo on promo.id = v.promocion_id
  left join public.promocion_versiones candidata on candidata.id = promo.version_activa_id
    and candidata.promocion_id = promo.id and candidata.publicada and candidata.id <> v.id
  left join public.promocion_portadas portada on portada.version_id = v.id and portada.promocion_id = v.promocion_id
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'nombre', i.nombre_producto_snapshot, 'presentacion', i.nombre_presentacion_snapshot,
      'unidad', i.unidad_snapshot, 'modoCantidad', i.modo_cantidad_snapshot, 'cantidad', i.cantidad,
      'contenidoPresentacion', comp.cantidad_presentacion_snapshot
    ) order by comp.posicion, i.id), '[]'::jsonb) as componentes
    from public.items_pedido i
    left join public.promocion_componentes comp on comp.id = i.promocion_componente_id and comp.promocion_version_id = v.id
    where i.pedido_id = p.id and i.pedido_promocion_id = g.id and i.promocion_version_id = v.id
  ) detalle
  where (select auth.uid()) is not null and not (select coalesce(public.es_admin(), false))
    and cardinality(p_pedidos) between 1 and 100 and p.id = any(p_pedidos);
$$;

create function public.leer_portada_pedido_cliente(p_clave uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(portada.imagen, 'base64')
  from public.promocion_portadas portada
  where portada.clave = p_clave
    and (select auth.uid()) is not null and not (select coalesce(public.es_admin(), false))
    and exists (
      select 1
      from public.pedido_promociones g
      join public.pedidos p on p.id = g.pedido_id
      join public.clientes c on c.id = p.cliente_id and c.activo
      join public.promocion_versiones v on v.id = g.promocion_version_id
      where v.id = portada.version_id and v.promocion_id = portada.promocion_id
        and c.usuario_id = (select auth.uid())
    );
$$;

revoke all on function public.leer_promociones_pedido_cliente(uuid[]),
  public.leer_portada_pedido_cliente(uuid) from public, anon, authenticated, service_role;
grant execute on function public.leer_promociones_pedido_cliente(uuid[]),
  public.leer_portada_pedido_cliente(uuid) to authenticated;

do $comprobaciones$
begin
  if exists (
    select 1 from pg_proc p
    where p.oid in ('public.leer_promociones_pedido_cliente(uuid[])'::regprocedure,
                    'public.leer_portada_pedido_cliente(uuid)'::regprocedure)
      and (not p.prosecdef or p.provolatile <> 's' or p.proconfig is distinct from array['search_path=""']
        or pg_get_userbyid(p.proowner) <> 'postgres'
        or has_function_privilege('anon', p.oid, 'EXECUTE')
        or has_function_privilege('service_role', p.oid, 'EXECUTE')
        or not has_function_privilege('authenticated', p.oid, 'EXECUTE')
        or exists (
          select 1 from aclexplode(p.proacl) a
          where a.grantee <> p.proowner
            and (a.grantee <> 'authenticated'::regrole::oid or a.is_grantable)
        ))
  ) then raise exception 'PERMISOS_RPC_CLIENTE_INCORRECTOS'; end if;
  if auth.uid() is null and (
    public.leer_promociones_pedido_cliente(array['00000000-0000-0000-0000-000000000000'::uuid]) <> '[]'::jsonb
    or public.leer_portada_pedido_cliente('00000000-0000-0000-0000-000000000000') is not null
  ) then raise exception 'LECTURA_SIN_SESION_INCORRECTA'; end if;
end;
$comprobaciones$;

commit;
