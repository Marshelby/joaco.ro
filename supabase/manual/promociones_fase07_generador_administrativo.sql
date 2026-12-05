-- FASE 07/14 · Hidro Leufú · gxmkrerhuuzeeupjliap
-- Ejecutar como postgres en el SQL Editor de ese proyecto, antes de desplegar la interfaz.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '5s';

do $requisitos$
declare
  requisito record;
  objeto regprocedure;
begin
  if current_user <> 'postgres' then raise exception 'REQUIERE_POSTGRES'; end if;
  if to_regclass('public.pedido_promociones') is null
    or to_regprocedure('operativo_privado.importe_componente_promocional(public.items_pedido,numeric)') is null then
    raise exception 'REQUIERE_PROMOCIONES_FASES_03_A_05';
  end if;

  for requisito in select * from (values
    ('public.promocion_versiones','promocion_proteger_version'),
    ('public.promocion_componentes','promocion_proteger_componente'),
    ('public.pedido_promociones','promocion_conciliar_grupo_pedido'),
    ('public.pedido_promociones','exigir_regimen_grupo_promocional'),
    ('public.pedidos','validar_pedido_promocional_operativo'),
    ('operativo_privado.entregas_definitivas','validar_venta_promocional')
  ) as r(tabla, disparador) loop
    if not exists (select 1 from pg_trigger t where t.tgrelid = to_regclass(requisito.tabla)
      and t.tgname = requisito.disparador and t.tgenabled in ('O','A')) then
      raise exception 'TRIGGER_REQUERIDO: %.%', requisito.tabla, requisito.disparador;
    end if;
  end loop;

  foreach objeto in array array[
    to_regprocedure('operativo_privado.promocion_cotizar_pack(jsonb,text,numeric,numeric)'),
    to_regprocedure('operativo_privado.promocion_resumen_precio(numeric,numeric)'),
    to_regprocedure('operativo_privado.promocion_expandir_packs(uuid,numeric)')
  ] loop
    if objeto is null or not has_function_privilege(current_user, objeto::oid, 'EXECUTE')
      or has_function_privilege('anon', objeto::oid, 'EXECUTE')
      or has_function_privilege('authenticated', objeto::oid, 'EXECUTE')
      or has_function_privilege('service_role', objeto::oid, 'EXECUTE') then
      raise exception 'MOTOR_PRIVADO_REQUERIDO: %', objeto;
    end if;
  end loop;

  if to_regprocedure('extensions.hmac(text,text,text)') is null
    or to_regprocedure('public.es_presentacion_kg_fraccionable(text,numeric,text)') is null
    or to_regprocedure('public.es_admin()') is null
    or not exists (select 1 from pg_constraint
      where conrelid = 'public.promociones'::regclass and conname = 'promociones_version_activa_fk'
        and convalidated) then
    raise exception 'CONTRATO_DE_PUBLICACION_INCOMPATIBLE';
  end if;
  perform v.publicada_en, v.publicada, v.revision_componentes, v.modalidad, v.descuento_porcentaje,
    v.precio_final_configurado_clp, v.total_original_clp, v.total_promocional_clp
    from public.promocion_versiones v where false;
  perform c.cantidad_presentacion_snapshot, c.modo_cantidad_snapshot,
    c.precio_neto_unitario_original_clp, c.precio_final_unitario_original_clp, c.total_promocional_clp
    from public.promocion_componentes c where false;
end;
$requisitos$;

-- Revisión compartida por publicación, activación y desactivación.
alter table public.promociones add column revision_admin bigint not null default 0;

revoke insert, update, delete, truncate on public.promociones, public.promocion_versiones,
  public.promocion_componentes from public, anon, authenticated, service_role;

-- Secretos e idempotencia fuera de la API pública.
create table operativo_privado.promocion_firma_admin (
  unica boolean primary key default true check (unica),
  secreto text not null
);
insert into operativo_privado.promocion_firma_admin(secreto)
values (gen_random_uuid()::text || gen_random_uuid()::text);

create table operativo_privado.promocion_publicaciones_admin (
  actor uuid not null,
  solicitud uuid not null,
  huella text not null,
  promocion_id uuid not null references public.promociones(id),
  version_id uuid not null references public.promocion_versiones(id),
  primary key (actor, solicitud)
);
alter table operativo_privado.promocion_firma_admin enable row level security;
alter table operativo_privado.promocion_publicaciones_admin enable row level security;
revoke all on operativo_privado.promocion_firma_admin, operativo_privado.promocion_publicaciones_admin
  from public, anon, authenticated, service_role;

create function operativo_privado.promocion_exigir_admin()
returns uuid language plpgsql stable set search_path = pg_catalog as $$
begin
  if auth.uid() is null or public.es_admin() is distinct from true then
    raise exception 'PROMOCION_ADMIN_REQUERIDO' using errcode = '42501';
  end if;
  return auth.uid();
end;
$$;

-- La entrada conserva decimales como texto. Solo el motor determina los importes.
create function operativo_privado.promocion_validar_entrada(p_datos jsonb)
returns void language plpgsql immutable set search_path = pg_catalog as $$
declare
  linea record;
begin
  if jsonb_typeof(p_datos) is distinct from 'object' or octet_length(p_datos::text) > 24000
    or nullif(btrim(p_datos->>'nombre'), '') is null or length(btrim(p_datos->>'nombre')) > 120
    or length(coalesce(p_datos->>'descripcion', '')) > 2000
    or jsonb_typeof(p_datos->'nombre') is distinct from 'string'
    or coalesce(jsonb_typeof(p_datos->'descripcion'), 'null') not in ('string','null')
    or jsonb_typeof(p_datos->'activar') is distinct from 'boolean'
    or coalesce(p_datos->>'modalidad','') not in ('porcentaje','precio_final')
    or jsonb_typeof(p_datos->'valor') is distinct from 'string'
    or jsonb_typeof(p_datos->'componentes') is distinct from 'array' then
    raise exception 'PROMOCION_DATOS_INVALIDOS';
  end if;
  if (p_datos->>'modalidad' = 'porcentaje' and (p_datos->>'valor') !~ '^[0-9]{1,2}(\.[0-9]{1,100})?$')
    or (p_datos->>'modalidad' = 'precio_final' and (p_datos->>'valor') !~ '^[0-9]{1,19}$') then
    raise exception 'PROMOCION_VALOR_INVALIDO';
  end if;
  if jsonb_array_length(p_datos->'componentes') not between 1 and 50 then
    raise exception 'PROMOCION_COMPONENTES_INVALIDOS';
  end if;

  for linea in select value as datos, ordinality as posicion
    from jsonb_array_elements(p_datos->'componentes') with ordinality loop
    if jsonb_typeof(linea.datos) is distinct from 'object'
      or coalesce(linea.datos->>'presentacion_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'PROMOCION_PRESENTACION_INVALIDA en posición %', linea.posicion;
    end if;
    if coalesce(linea.datos->>'cantidad','') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
      raise exception 'PROMOCION_CANTIDAD_INVALIDA en posición %', linea.posicion;
    end if;
  end loop;
end;
$$;

create function operativo_privado.promocion_cotizar_admin_validada(p_datos jsonb)
returns jsonb language plpgsql stable set search_path = pg_catalog as $$
declare
  cotizacion jsonb;
  modalidad text := p_datos->>'modalidad';
begin
  cotizacion := operativo_privado.promocion_cotizar_pack(p_datos->'componentes', modalidad,
    case when modalidad = 'porcentaje' then (p_datos->>'valor')::numeric end,
    case when modalidad = 'precio_final' then (p_datos->>'valor')::numeric end);
  if (cotizacion->>'total_original_clp')::numeric > 9007199254740991 then
    raise exception 'PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO';
  end if;
  return cotizacion;
end;
$$;

create function operativo_privado.promocion_firmar_admin(p_contenido jsonb)
returns text language sql stable set search_path = pg_catalog as $$
  select encode(extensions.hmac(p_contenido::text, secreto, 'sha256'), 'hex')
  from operativo_privado.promocion_firma_admin where unica;
$$;

create function public.cotizar_promocion_admin(p_datos jsonb, p_promocion uuid, p_revision bigint)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
  actor uuid := operativo_privado.promocion_exigir_admin();
  cotizacion jsonb;
  solicitud uuid := gen_random_uuid();
begin
  perform operativo_privado.promocion_validar_entrada(p_datos);
  if (p_promocion is null and p_revision is not null) or (p_promocion is not null and not exists (
    select 1 from public.promociones where id = p_promocion and revision_admin = p_revision
  )) then
    raise exception 'PROMOCION_REVISION_CAMBIO';
  end if;
  cotizacion := operativo_privado.promocion_cotizar_admin_validada(p_datos);
  return jsonb_build_object('cotizacion', cotizacion, 'solicitud', solicitud, 'firma',
    operativo_privado.promocion_firmar_admin(
      jsonb_build_array(actor, p_promocion, p_revision, solicitud, p_datos, cotizacion)));
end;
$$;

create function public.publicar_promocion_admin(
  p_datos jsonb, p_promocion uuid, p_revision bigint, p_solicitud uuid, p_firma text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog set lock_timeout = '5s' as $$
declare
  usuario uuid := operativo_privado.promocion_exigir_admin();
  anterior operativo_privado.promocion_publicaciones_admin%rowtype;
  promocion public.promociones%rowtype;
  cotizacion jsonb;
  firma_actual text;
  huella_solicitud text;
  version_nueva uuid;
  numero_nuevo integer;
  presentaciones uuid[];
  relaciones jsonb;
  filas bigint;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'PROMOCION_REQUIERE_READ_COMMITTED';
  end if;
  if p_solicitud is null or coalesce(p_firma,'') !~ '^[0-9a-f]{64}$' then
    raise exception 'PROMOCION_CONFIRMACION_INVALIDA';
  end if;
  perform operativo_privado.promocion_validar_entrada(p_datos);
  huella_solicitud := operativo_privado.promocion_firmar_admin(
    jsonb_build_array(usuario, p_promocion, p_revision, p_datos, p_firma));

  perform pg_advisory_xact_lock(hashtextextended('promocion_admin:' || usuario::text || ':' || p_solicitud::text, 0));
  select * into anterior from operativo_privado.promocion_publicaciones_admin
    where actor = usuario and solicitud = p_solicitud;
  if found then
    if anterior.huella is distinct from huella_solicitud then
      raise exception 'PROMOCION_SOLICITUD_REUTILIZADA';
    end if;
    return jsonb_build_object('id', anterior.promocion_id, 'versionId', anterior.version_id);
  end if;

  if p_promocion is not null then
    select * into promocion from public.promociones where id = p_promocion for update;
    if not found or promocion.revision_admin is distinct from p_revision then
      raise exception 'PROMOCION_REVISION_CAMBIO';
    end if;
  elsif p_revision is not null then
    raise exception 'PROMOCION_REVISION_CAMBIO';
  end if;

  -- Mismo orden que guardar_producto_admin: producto y luego presentación.
  select array_agg(distinct (j->>'presentacion_id')::uuid) into presentaciones
    from jsonb_array_elements(p_datos->'componentes') j;
  select jsonb_object_agg(pp.id, pp.producto_id) into relaciones
    from public.presentaciones_producto pp where pp.id = any(presentaciones);

  perform pr.id from public.productos pr
    where pr.id in (select value::uuid from jsonb_each_text(relaciones))
    order by pr.id for share of pr;

  perform pp.id from public.presentaciones_producto pp
    where pp.id = any(presentaciones) and pp.producto_id::text = (relaciones->>pp.id::text)
    order by pp.id for share of pp;
  get diagnostics filas = row_count;
  if filas <> cardinality(presentaciones) then
    raise exception 'PROMOCION_CATALOGO_CAMBIO';
  end if;

  -- Una sentencia posterior a los locks obtiene un snapshot fresco en READ COMMITTED.
  cotizacion := operativo_privado.promocion_cotizar_admin_validada(p_datos);
  firma_actual := operativo_privado.promocion_firmar_admin(
    jsonb_build_array(usuario, p_promocion, p_revision, p_solicitud, p_datos, cotizacion));
  if p_firma is distinct from firma_actual then
    return jsonb_build_object('cotizacion', cotizacion, 'solicitud', p_solicitud, 'firma', firma_actual);
  end if;

  if p_promocion is null then
    insert into public.promociones default values returning * into promocion;
  end if;
  select coalesce(max(numero), 0) + 1 into numero_nuevo from public.promocion_versiones
    where promocion_id = promocion.id;

  insert into public.promocion_versiones (
    promocion_id, numero, nombre, descripcion, modalidad, descuento_porcentaje,
    precio_final_configurado_clp, total_original_clp, total_promocional_clp
  ) values (
    promocion.id, numero_nuevo, btrim(p_datos->>'nombre'), nullif(btrim(p_datos->>'descripcion'), ''),
    cotizacion->>'modalidad', (cotizacion->>'descuento_porcentaje')::numeric,
    (cotizacion->>'precio_final_configurado_clp')::bigint,
    (cotizacion->>'total_original_clp')::bigint, (cotizacion->>'total_promocional_clp')::bigint
  ) returning id into version_nueva;

  insert into public.promocion_componentes (
    promocion_version_id, posicion, presentacion_producto_id, producto_id,
    nombre_producto_snapshot, nombre_presentacion_snapshot, unidad_snapshot, modo_cantidad_snapshot,
    cantidad_presentacion_snapshot, cantidad, precio_neto_unitario_original_clp,
    precio_final_unitario_original_clp, total_original_clp, total_promocional_clp
  )
  select version_nueva, c.posicion, c.presentacion_producto_id, c.producto_id,
    c.nombre_producto_snapshot, c.nombre_presentacion_snapshot, c.unidad_snapshot, c.modo_cantidad_snapshot,
    c.cantidad_presentacion_snapshot, c.cantidad, c.precio_neto_unitario_original_clp,
    c.precio_final_unitario_original_clp, c.total_original_clp, c.total_promocional_clp
  from jsonb_populate_recordset(null::public.promocion_componentes, cotizacion->'componentes') c;

  update public.promocion_versiones set publicada_en = statement_timestamp() where id = version_nueva;
  update public.promociones set revision_admin = revision_admin + 1,
    version_activa_id = case when promocion.version_activa_id is not null
      or (p_promocion is null and (p_datos->>'activar')::boolean) then version_nueva end
    where id = promocion.id;

  insert into operativo_privado.promocion_publicaciones_admin(actor, solicitud, huella, promocion_id, version_id)
    values (usuario, p_solicitud, huella_solicitud, promocion.id, version_nueva);

  return jsonb_build_object('id', promocion.id, 'versionId', version_nueva);
end;
$$;

create function public.cambiar_estado_promocion_admin(
  p_promocion uuid, p_revision bigint, p_version uuid, p_activar boolean
)
returns void language plpgsql security definer set search_path = pg_catalog set lock_timeout = '5s' as $$
declare
  promocion public.promociones%rowtype;
begin
  perform operativo_privado.promocion_exigir_admin();
  select * into promocion from public.promociones where id = p_promocion for update;
  if not found or promocion.revision_admin is distinct from p_revision
    or p_activar is null or p_version is null
    or (p_activar and (promocion.version_activa_id is not null or p_version is distinct from (
      select v.id from public.promocion_versiones v
      where v.promocion_id = promocion.id and v.publicada order by v.numero desc limit 1
    )))
    or (not p_activar and promocion.version_activa_id is distinct from p_version) then
    raise exception 'PROMOCION_REVISION_CAMBIO';
  end if;
  update public.promociones set revision_admin = revision_admin + 1,
    version_activa_id = case when p_activar then p_version end
    where id = promocion.id;
end;
$$;

-- Campo calculado PostgREST para reutilizar el resumen de Fase 04 en las tarjetas.
create function public.promocion_resumen_admin(p_version public.promocion_versiones)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  perform operativo_privado.promocion_exigir_admin();
  if p_version.total_original_clp > 0 and p_version.total_promocional_clp is not null then
    return operativo_privado.promocion_resumen_precio(
      p_version.total_original_clp::numeric, p_version.total_promocional_clp::numeric);
  end if;
  return null;
end;
$$;

create function public.detalle_promocion_admin(p_promocion uuid, p_version uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
  promocion public.promociones%rowtype;
  version_elegida public.promocion_versiones%rowtype;
begin
  perform operativo_privado.promocion_exigir_admin();
  select * into promocion from public.promociones where id = p_promocion;
  if not found then return null; end if;

  select * into version_elegida from public.promocion_versiones v
    where v.promocion_id = promocion.id and (p_version is null or v.id = p_version)
    order by (v.id is not distinct from promocion.version_activa_id) desc, v.publicada desc, v.numero desc
    limit 1;
  if not found and p_version is not null then return null; end if;

  return jsonb_build_object(
    'id', promocion.id, 'revision', promocion.revision_admin::text, 'activaId', promocion.version_activa_id,
    'version', case when version_elegida.id is not null then
      jsonb_build_object('id', version_elegida.id, 'numero', version_elegida.numero, 'nombre', version_elegida.nombre,
        'descripcion', version_elegida.descripcion, 'modalidad', version_elegida.modalidad,
        'valor', coalesce(version_elegida.descuento_porcentaje::text, version_elegida.precio_final_configurado_clp::text),
        'publicadaEn', version_elegida.publicada_en, 'resumen', public.promocion_resumen_admin(version_elegida))
    end,
    'componentes', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object(
      'cantidad', c.cantidad::text, 'precio_final_unitario_original_clp', c.precio_final_unitario_original_clp::text,
      'precio_neto_unitario_original_clp', c.precio_neto_unitario_original_clp::text,
      'total_original_clp', c.total_original_clp::text, 'total_promocional_clp', c.total_promocional_clp::text,
      'cantidad_presentacion_snapshot', c.cantidad_presentacion_snapshot::text
    ) order by c.posicion) from public.promocion_componentes c
      where c.promocion_version_id = version_elegida.id), '[]'::jsonb),
    'historial', coalesce((select jsonb_agg(jsonb_build_object(
      'id', v.id, 'numero', v.numero, 'nombre', v.nombre, 'publicadaEn', v.publicada_en,
      'precio', v.total_promocional_clp::text, 'creadaEn', v.creada_en) order by v.numero desc)
      from public.promocion_versiones v where v.promocion_id = promocion.id), '[]'::jsonb)
  );
end;
$$;

create function public.catalogo_promocion_admin(p_desde uuid)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
begin
  perform operativo_privado.promocion_exigir_admin();
  return coalesce((select jsonb_agg(to_jsonb(c) order by c.id) from (
    select pp.id, pr.id as producto_id, pr.nombre as producto, pr.ruta_imagen,
      pp.nombre, pp.unidad, pp.cantidad::text, pp.precio_final::text,
      public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) as fraccionable,
      lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' as cerrada
    from public.presentaciones_producto pp join public.productos pr on pr.id = pp.producto_id
    where pp.activa and pr.activo and pr.disponible and (p_desde is null or pp.id > p_desde)
    order by pp.id limit 200
  ) c), '[]'::jsonb);
end;
$$;

revoke all on function operativo_privado.promocion_exigir_admin(),
  operativo_privado.promocion_validar_entrada(jsonb), operativo_privado.promocion_cotizar_admin_validada(jsonb),
  operativo_privado.promocion_firmar_admin(jsonb)
  from public, anon, authenticated, service_role;

revoke all on function public.cotizar_promocion_admin(jsonb,uuid,bigint),
  public.publicar_promocion_admin(jsonb,uuid,bigint,uuid,text),
  public.cambiar_estado_promocion_admin(uuid,bigint,uuid,boolean),
  public.promocion_resumen_admin(public.promocion_versiones), public.detalle_promocion_admin(uuid,uuid),
  public.catalogo_promocion_admin(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.cotizar_promocion_admin(jsonb,uuid,bigint),
  public.publicar_promocion_admin(jsonb,uuid,bigint,uuid,text),
  public.cambiar_estado_promocion_admin(uuid,bigint,uuid,boolean),
  public.promocion_resumen_admin(public.promocion_versiones), public.detalle_promocion_admin(uuid,uuid),
  public.catalogo_promocion_admin(uuid) to authenticated;

do $permisos$
declare
  tabla text;
  rol text;
begin
  foreach tabla in array array['public.promociones', 'public.promocion_versiones', 'public.promocion_componentes'] loop
    foreach rol in array array['anon', 'authenticated', 'service_role'] loop
      if has_any_column_privilege(rol, tabla, 'INSERT, UPDATE')
        or has_table_privilege(rol, tabla, 'DELETE, TRUNCATE') then
        raise exception 'ACL_DIRECTA_INCOMPATIBLE: % sobre %', rol, tabla;
      end if;
    end loop;
  end loop;
end;
$permisos$;

notify pgrst, 'reload schema';
commit;
