-- Hidro Leufú · Fase 12.2 · Aplicación manual en gxmkrerhuuzeeupjliap.
-- Confirmar el proyecto en el Dashboard antes de abrir el SQL Editor.
-- Una discrepancia aborta la transacción. Referencia instalada: Fase 11.4.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;

do $preflight$
declare
  contrato record;
  funcion pg_proc;
  tabla regclass;
begin
  if to_regprocedure('public.validar_versiones_publicas_carrito(uuid[])') is not null
    or to_regprocedure('operativo_privado.listar_fichas_promocionales_publicas(uuid[])') is not null then
    raise exception 'Fase 12.2: ya existe la RPC de validación';
  end if;

  for contrato in select * from (values
    ('public.listar_promociones_publicas()', 'jsonb', $fase11$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'nombre', v.nombre,
      'descripcion', v.descripcion,
      'total_original_clp', v.total_original_clp::text,
      'total_promocional_clp', v.total_promocional_clp::text,
      'ahorro_clp', (v.total_original_clp - v.total_promocional_clp)::text,
      'componentes', detalle.componentes,
      'portada_publica', portada.clave
    ) order by v.nombre, v.id
  ), '[]'::jsonb)
  from public.promociones p
  join public.promocion_versiones v
    on v.id = p.version_activa_id and v.promocion_id = p.id and v.publicada
  left join public.promocion_portadas portada
    on portada.promocion_id = p.id and portada.version_id = v.id
  cross join lateral (
    select
      coalesce(bool_and(
        pr.activo is true and pr.disponible is true
        and ca.activa is true and pp.activa is true
        and pp.cantidad is not distinct from c.cantidad_presentacion_snapshot
        and pp.unidad is not distinct from c.unidad_snapshot
        and c.modo_cantidad_snapshot is not distinct from case
          when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
          when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
          else 'unidad'
        end
      ), false) as disponible,
      jsonb_agg(jsonb_build_object(
        'nombre', c.nombre_producto_snapshot,
        'presentacion', c.nombre_presentacion_snapshot,
        'cantidad', c.cantidad,
        'contenido_presentacion', c.cantidad_presentacion_snapshot,
        'unidad', c.unidad_snapshot,
        'modo_cantidad', c.modo_cantidad_snapshot,
        'precio_original_unitario_clp', c.precio_final_unitario_original_clp::text,
        'total_original_clp', c.total_original_clp::text,
        'total_promocional_clp', c.total_promocional_clp::text,
        'ahorro_clp', (c.total_original_clp - c.total_promocional_clp)::text,
        'imagen', case
          when pr.ruta_imagen ~ '^(/products/|https://gxmkrerhuuzeeupjliap\.supabase\.co/storage/v1/object/public/imagenes-productos/)([[:alnum:]_.-]+/)*[[:alnum:]_.-]+\.(webp|png|jpe?g)$'
            and pr.ruta_imagen !~ '/\.{1,2}/'
          then pr.ruta_imagen
        end
      ) order by c.posicion) as componentes
    from public.promocion_componentes c
    left join public.productos pr on pr.id = c.producto_id
    left join public.categorias ca on ca.id = pr.categoria_id
    left join public.presentaciones_producto pp
      on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
    where c.promocion_version_id = v.id
  ) detalle
  where detalle.disponible
    and v.total_promocional_clp > 0
    and v.total_promocional_clp < v.total_original_clp;
$fase11$),
    ('public.leer_portada_publica(uuid)', 'text', $fase11$
  select encode(portada.imagen, 'base64')
  from public.promocion_portadas portada
  where portada.clave = p_clave
    and public.listar_promociones_publicas() @> jsonb_build_array(
      jsonb_build_object('portada_publica', p_clave)
    );
$fase11$)
  ) as esperado(firma, retorno, fuente) loop
    select * into funcion from pg_proc where oid = to_regprocedure(contrato.firma);
    if not found
      or funcion.prorettype <> to_regtype(contrato.retorno)
      or funcion.proretset or not funcion.prosecdef or funcion.provolatile <> 's'
      or funcion.prolang <> (select oid from pg_language where lanname = 'sql')
      or funcion.proconfig is distinct from array['search_path=""']::text[]
      or funcion.proowner <> (current_user::regrole)::oid
      -- Comparar ambos cuerpos con LF y conservar cualquier CR aislado.
      or replace(funcion.prosrc, chr(13) || chr(10), chr(10))
         is distinct from replace(contrato.fuente, chr(13) || chr(10), chr(10))
      or (select array_agg(rol.rolname::text order by rol.rolname::text)
          from aclexplode(funcion.proacl) acl
          left join pg_roles rol on rol.oid = acl.grantee
          where acl.grantee <> funcion.proowner and acl.privilege_type = 'EXECUTE')
          is distinct from array['anon', 'authenticated']::text[]
      or exists (select 1 from aclexplode(funcion.proacl) acl
                 where acl.grantee <> funcion.proowner and (acl.grantee = 0 or acl.is_grantable))
      or has_function_privilege('service_role', funcion.oid, 'EXECUTE') then
      raise exception 'Fase 12.2: definición, propietario o ACL incompatibles para %', contrato.firma;
    end if;
  end loop;

  foreach tabla in array array[
    'public.promociones'::regclass, 'public.promocion_versiones'::regclass,
    'public.promocion_componentes'::regclass, 'public.promocion_portadas'::regclass
  ] loop
    if not (select relrowsecurity from pg_class where oid = tabla)
      or has_any_column_privilege('anon', tabla, 'SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege('anon', tabla, 'DELETE,TRUNCATE,TRIGGER')
      or exists (
        select 1 from pg_policy p where p.polrelid = tabla
        and (p.polroles <> array[('authenticated'::regrole)::oid]
          or regexp_replace(pg_get_expr(p.polqual, tabla), '[[:space:]]+', '', 'g')
             <> '(SELECTpublic.es_admin()ASes_admin)'
          or p.polqual is null)
      ) then
      raise exception 'Fase 12.2: aislamiento incompatible para %', tabla;
    end if;
  end loop;

  if not has_column_privilege('authenticated', 'public.items_pedido', 'pedido_promocion_id', 'SELECT')
    or has_column_privilege('anon', 'public.items_pedido', 'pedido_promocion_id', 'SELECT')
    or to_regprocedure('public.es_presentacion_kg_fraccionable(text,numeric,text)') is null
    or has_any_column_privilege('authenticated', 'public.promocion_portadas', 'SELECT,INSERT,UPDATE,REFERENCES')
    or has_any_column_privilege('service_role', 'public.promocion_portadas', 'SELECT,INSERT,UPDATE,REFERENCES')
    or not exists (select 1 from pg_constraint where conrelid = 'public.promociones'::regclass
                   and conname = 'promociones_version_activa_fk' and convalidated)
    or not exists (select 1 from pg_trigger where tgrelid = 'public.promocion_versiones'::regclass
                   and tgname = 'promocion_proteger_version' and tgenabled in ('O', 'A'))
    or not exists (select 1 from pg_trigger where tgrelid = 'public.promocion_componentes'::regclass
                   and tgname = 'promocion_proteger_componente' and tgenabled in ('O', 'A')) then
    raise exception 'Fase 12.2: dependencias de formatos, repetición, portadas o publicación incompatibles';
  end if;
end;
$preflight$;

create function operativo_privado.listar_fichas_promocionales_publicas(p_ids uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'version_publica_id', v.id,
      'nombre', v.nombre,
      'descripcion', v.descripcion,
      'total_original_clp', v.total_original_clp::text,
      'total_promocional_clp', v.total_promocional_clp::text,
      'ahorro_clp', (v.total_original_clp - v.total_promocional_clp)::text,
      'componentes', detalle.componentes,
      'portada_publica', portada.clave
    ) order by v.nombre, v.id
  ), '[]'::jsonb)
  from public.promociones p
  join public.promocion_versiones v
    on v.id = p.version_activa_id and v.promocion_id = p.id and v.publicada
  left join public.promocion_portadas portada
    on portada.promocion_id = p.id and portada.version_id = v.id
  cross join lateral (
    select
      coalesce(bool_and(
        pr.activo is true and pr.disponible is true
        and ca.activa is true and pp.activa is true
        and pp.cantidad is not distinct from c.cantidad_presentacion_snapshot
        and pp.unidad is not distinct from c.unidad_snapshot
        and c.modo_cantidad_snapshot is not distinct from case
          when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
          when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
          else 'unidad'
        end
      ), false) as disponible,
      jsonb_agg(jsonb_build_object(
        'nombre', c.nombre_producto_snapshot,
        'presentacion', c.nombre_presentacion_snapshot,
        'cantidad', c.cantidad,
        'contenido_presentacion', c.cantidad_presentacion_snapshot,
        'unidad', c.unidad_snapshot,
        'modo_cantidad', c.modo_cantidad_snapshot,
        'precio_original_unitario_clp', c.precio_final_unitario_original_clp::text,
        'total_original_clp', c.total_original_clp::text,
        'total_promocional_clp', c.total_promocional_clp::text,
        'ahorro_clp', (c.total_original_clp - c.total_promocional_clp)::text,
        'imagen', case
          when pr.ruta_imagen ~ '^(/products/|https://gxmkrerhuuzeeupjliap\.supabase\.co/storage/v1/object/public/imagenes-productos/)([[:alnum:]_.-]+/)*[[:alnum:]_.-]+\.(webp|png|jpe?g)$'
            and pr.ruta_imagen !~ '/\.{1,2}/'
          then pr.ruta_imagen
        end
      ) order by c.posicion) as componentes
    from public.promocion_componentes c
    left join public.productos pr on pr.id = c.producto_id
    left join public.categorias ca on ca.id = pr.categoria_id
    left join public.presentaciones_producto pp
      on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
    where c.promocion_version_id = v.id
  ) detalle
  where (p_ids is null or v.id = any(p_ids))
    and detalle.disponible
    and v.total_promocional_clp > 0
    and v.total_promocional_clp < v.total_original_clp;
$$;

revoke all on function operativo_privado.listar_fichas_promocionales_publicas(uuid[])
  from public, anon, authenticated, service_role;

create or replace function public.listar_promociones_publicas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select operativo_privado.listar_fichas_promocionales_publicas(null::uuid[]);
$$;

-- Solo UUID previamente conocidos. Las versiones desconocidas y los borradores
-- producen exactamente el mismo resultado. Los estados inactivos salen sin detalle.
create function public.validar_versiones_publicas_carrito(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(p_ids) is null or cardinality(p_ids) not between 1 and 100
    or array_ndims(p_ids) is distinct from 1
    or (select count(distinct id) from unnest(p_ids) as entrada(id)) <> cardinality(p_ids) then
    raise exception 'Lote de versiones inválido' using errcode = '22023';
  end if;

  return (
    with evaluacion as materialized (
      select entrada.id, entrada.orden, case
        when v.id is null or p.id is null then 'no_encontrada'
        when p.version_activa_id is null then 'desactivada'
        when p.version_activa_id <> v.id then 'reemplazada'
        when detalle.cantidad = 0 or not detalle.disponible then 'componentes_indisponibles'
        when not detalle.formato_compatible then 'formato_modificado'
        when v.total_promocional_clp is null or v.total_original_clp is null
          or v.total_promocional_clp <= 0 or v.total_promocional_clp >= v.total_original_clp
          or not detalle.importes_validos
          or detalle.original is distinct from v.total_original_clp::numeric
          or detalle.promocional is distinct from v.total_promocional_clp::numeric
          then 'inconsistencia_monetaria'
        else 'vigente'
      end as estado
      from unnest(p_ids) with ordinality as entrada(id, orden)
      left join public.promocion_versiones v on v.id = entrada.id and v.publicada
      left join public.promociones p on p.id = v.promocion_id
      left join lateral (
        select count(*) as cantidad,
          bool_and(pr.activo is true and pr.disponible is true
            and ca.activa is true and pp.activa is true) as disponible,
          bool_and(pp.cantidad is not distinct from c.cantidad_presentacion_snapshot
            and pp.unidad is not distinct from c.unidad_snapshot
            and c.modo_cantidad_snapshot is not distinct from case
              when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
              when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
              else 'unidad'
            end) as formato_compatible,
          bool_and(c.total_promocional_clp is not null
            and c.total_promocional_clp between 0 and c.total_original_clp
            and c.total_original_clp = round(c.cantidad * c.precio_final_unitario_original_clp)) as importes_validos,
          sum(c.total_original_clp::numeric) as original,
          sum(c.total_promocional_clp::numeric) as promocional
        from public.promocion_componentes c
        left join public.productos pr on pr.id = c.producto_id
        left join public.categorias ca on ca.id = pr.categoria_id
        left join public.presentaciones_producto pp
          on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
        where c.promocion_version_id = v.id and p.version_activa_id = v.id
      ) detalle on true
    ), fichas as materialized (
      select ficha
      from jsonb_array_elements(operativo_privado.listar_fichas_promocionales_publicas(
        array(select id from evaluacion where estado = 'vigente')
      )) as catalogo(ficha)
    )
    select jsonb_agg(
      jsonb_build_object('version_publica_id', e.id, 'estado',
        case when e.estado = 'vigente' and f.ficha is null then 'componentes_indisponibles' else e.estado end)
      || case when f.ficha is null then '{}'::jsonb else jsonb_build_object('version', f.ficha) end
      order by e.orden
    )
    from evaluacion e
    left join fichas f on f.ficha ->> 'version_publica_id' = e.id::text
  );
end;
$$;

revoke all on function public.validar_versiones_publicas_carrito(uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.validar_versiones_publicas_carrito(uuid[]) to anon, authenticated;

do $permisos$
begin
  if not has_function_privilege('anon', 'public.validar_versiones_publicas_carrito(uuid[])', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.validar_versiones_publicas_carrito(uuid[])', 'EXECUTE')
    or has_function_privilege('service_role', 'public.validar_versiones_publicas_carrito(uuid[])', 'EXECUTE')
    or exists (
      select 1 from pg_roles
      where rolname in ('anon', 'authenticated', 'service_role')
        and has_function_privilege(oid, 'operativo_privado.listar_fichas_promocionales_publicas(uuid[])', 'EXECUTE')
    ) then
    raise exception 'Fase 12.2: los permisos efectivos difieren del contrato esperado';
  end if;
end;
$permisos$;

commit;
