-- Hidro Leufú (gxmkrerhuuzeeupjliap). Fase 10.2. Requiere la Fase 09.3.1 instalada.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '5s';

do $prechequeo$
declare
  esperada record;
  instalada record;
  huella text;
begin
  if current_user <> 'postgres' or not exists (
    select 1 from pg_roles r where r.rolname = current_user and (r.rolsuper or r.rolbypassrls)
  ) then raise exception 'REQUIERE_POSTGRES_BYPASSRLS'; end if;

  for esperada in
    select * from (values
      ('public.aceptar_pedido_administrativo(uuid)',
       'e3cf419097c7fc9b87f3deb8ed33243c39e4d221fce11db94dcbcb3cbd941e25'),
      ('public.guardar_y_aceptar_pedido_recibido(uuid,timestamptz,jsonb)',
       'caa29207fb8bf4b0e1d995362f1a39a5f2a06644d018b986233606bdf8aef703')
    ) as firmas(firma, sha256)
  loop
    select p.oid, p.prosrc, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prorettype, p.proargnames
      into instalada
      from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure(esperada.firma);
    if not found then
      raise exception 'Falta la RPC %', esperada.firma;
    end if;
    huella := pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.replace(instalada.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex');
    if huella is distinct from esperada.sha256 then
      raise exception 'Huella inesperada para %: % (esperada %)', esperada.firma, huella, esperada.sha256;
    end if;
    if pg_catalog.pg_get_userbyid(instalada.proowner) <> 'postgres'
      or not instalada.prosecdef
      or (esperada.firma like 'public.guardar_y_aceptar%' and (
        instalada.proconfig is distinct from array['search_path=pg_catalog']
        or instalada.prorettype <> 'void'::regtype
        or instalada.proargnames is distinct from array['p_pedido_id', 'p_version', 'p_pedido']
      )) or (
      select array_agg(distinct r.rolname::text order by r.rolname::text)
      from pg_catalog.aclexplode(coalesce(instalada.proacl, pg_catalog.acldefault('f', instalada.proowner))) a
      left join pg_catalog.pg_roles r on r.oid = a.grantee
      where a.privilege_type = 'EXECUTE'
    ) is distinct from array['authenticated', 'postgres']::text[]
    or exists (
      select 1 from pg_catalog.aclexplode(coalesce(instalada.proacl, pg_catalog.acldefault('f', instalada.proowner))) a
      where a.grantee = 0 and a.privilege_type = 'EXECUTE'
    ) then
      raise exception 'Propietario o permisos inesperados para %', esperada.firma;
    end if;
  end loop;
  for esperada in
    select * from (values
      ('operativo_privado.promocion_expandir_packs(uuid,numeric)', '69bf24bc404bb85aac8374d83cd71733ebe5651611a3d67d633ccf4c18e3d0e5'),
      ('operativo_privado.promocion_resumen_precio(numeric,numeric)', '98026e462f5395ecda85390a1bad6f5f2440c6f3fc0dee45fe29e3deb2ce31cd'),
      ('public.promocion_exigir_pedido_editable(uuid)', '1e5dc84d1b0a7dd290d5f57970c76e016afb6d81916643d4966f8114c390ad2c'),
      ('public.promocion_proteger_grupo_pedido()', '0099ee416b12540b0a2c2b7f0f35af9a554d34c6b5d5225ebf0d01f5631899aa'),
      ('public.promocion_proteger_linea_pedido()', 'f04d0951157d228ee9ea5c5963e1a1242c4c4a924da536a8e2150a9ad92963d9'),
      ('public.promocion_conciliar_grupo_pedido()', 'd0752d20f830084d65e2e36aac0056497c0ad9f4441acfeadf902008ec200197'),
      ('public.validar_total_linea_pedido()', '6353a15049a63560f0837c69605757d98e4062c501900faab85612347892dfa1')
    ) as dependencias(firma, sha256)
  loop
    select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      pg_catalog.replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') into huella
    from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure(esperada.firma);
    if huella is distinct from esperada.sha256 then
      raise exception 'Dependencia incompatible: % (%)', esperada.firma, huella;
    end if;
  end loop;

  for esperada in
    select * from (values
      ('public.pedido_promociones', 'promocion_proteger_grupo_pedido', 'public.promocion_proteger_grupo_pedido()', 31, false),
      ('public.items_pedido', 'promocion_proteger_alta_linea', 'public.promocion_proteger_linea_pedido()', 5, false),
      ('public.items_pedido', 'promocion_proteger_cambio_linea', 'public.promocion_proteger_linea_pedido()', 17, false),
      ('public.items_pedido', 'promocion_proteger_baja_linea', 'public.promocion_proteger_linea_pedido()', 9, false),
      ('public.pedido_promociones', 'promocion_conciliar_grupo_pedido', 'public.promocion_conciliar_grupo_pedido()', 21, true),
      ('public.items_pedido', 'promocion_conciliar_alta_cambio_linea', 'public.promocion_conciliar_grupo_pedido()', 21, true),
      ('public.items_pedido', 'promocion_conciliar_baja_linea', 'public.promocion_conciliar_grupo_pedido()', 9, true),
      ('public.items_pedido', 'validar_total_linea_pedido_antes_de_guardar', 'public.validar_total_linea_pedido()', 23, false),
      ('public.pedido_promociones', 'exigir_regimen_grupo_promocional', 'operativo_privado.exigir_regimen_grupo_promocional()', 5, false),
      ('public.pedidos', 'validar_pedido_promocional_operativo', 'operativo_privado.validar_pedido_promocional_operativo()', 19, false)
    ) as disparadores(tabla, nombre, firma, eventos, diferido)
  loop
    if not exists (
      select 1 from pg_trigger t where t.tgrelid = to_regclass(esperada.tabla)
        and t.tgname = esperada.nombre and t.tgfoid = to_regprocedure(esperada.firma)
        and t.tgenabled in ('O', 'A') and t.tgtype = esperada.eventos
        and t.tgdeferrable = esperada.diferido and t.tginitdeferred = esperada.diferido
    ) then raise exception 'Disparador incompatible: %.%', esperada.tabla, esperada.nombre; end if;
  end loop;

  if exists (
    select 1 from pg_index i where i.indrelid = 'public.items_pedido'::regclass and i.indisunique
      and pg_get_indexdef(i.indexrelid) ~ '\m(producto_id|presentacion_producto_id)\M'
  ) then raise exception 'UNICIDAD_DE_CATALOGO_INCOMPATIBLE_CON_PEDIDOS_MIXTOS'; end if;

  if (select pg_get_userbyid(c.relowner) from pg_class c
      where c.oid = 'public.pedido_promociones'::regclass) is distinct from 'postgres' then
    raise exception 'Propietario incompatible de pedido_promociones';
  end if;
end;
$prechequeo$;

-- Un recibo por versión de entrada. Los cambios se registran en la misma transacción.
create table operativo_privado.ediciones_pedidos_recibidos (
  pedido_id uuid not null references public.pedidos(id) on delete cascade,
  version_recibida timestamptz not null,
  administrador_id uuid not null,
  huella bytea not null,
  solicitud jsonb not null,
  cambios jsonb,
  registrada_en timestamptz not null default clock_timestamp(),
  primary key (pedido_id, version_recibida)
);
alter table operativo_privado.ediciones_pedidos_recibidos enable row level security;
alter table operativo_privado.ediciones_pedidos_recibidos force row level security;
revoke all on operativo_privado.ediciones_pedidos_recibidos from public, anon, authenticated, service_role;


create function operativo_privado.capturar_edicion_pedido_recibido(p_pedido_id uuid)
returns jsonb language sql stable set search_path = pg_catalog as $captura$
  select jsonb_build_object(
    'estado', p.estado, 'version', p.fecha_actualizacion, 'clienteId', p.cliente_id, 'ubicacionId', p.direccion_cliente_id,
    'fechaEntrega', p.fecha_entrega, 'metodosPagoPrevistos', p.metodos_pago_previstos,
    'subtotal', p.subtotal, 'despacho', p.costo_entrega, 'descuento', p.descuento, 'total', p.total,
    'grupos', coalesce((select jsonb_agg(to_jsonb(g) order by g.id)
      from public.pedido_promociones g where g.pedido_id = p.id), '[]'::jsonb),
    'lineas', coalesce((select jsonb_agg(to_jsonb(i) order by i.id)
      from public.items_pedido i where i.pedido_id = p.id), '[]'::jsonb)
  )
  from public.pedidos p where p.id = p_pedido_id;
$captura$;
revoke all on function operativo_privado.capturar_edicion_pedido_recibido(uuid)
  from public, anon, authenticated, service_role;

-- CREATE OR REPLACE conserva el propietario y los permisos de la RPC.
create or replace function public.guardar_y_aceptar_pedido_recibido(
  p_pedido_id uuid, p_version timestamptz, p_pedido jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  actor uuid := auth.uid();
  pedido public.pedidos%rowtype;
  cliente public.clientes%rowtype;
  direccion public.direcciones_cliente%rowtype;
  item public.items_pedido%rowtype;
  linea record;
  catalogo record;
  item_id uuid;
  ids_conservados uuid[];
  cantidad_lineas integer;
  solicitud_grupos jsonb;
  grupo public.pedido_promociones%rowtype;
  pack record;
  grupo_id uuid;
  expansion jsonb;
  versiones_vigentes uuid[];
  tabla_referencia text;
  referencia_operativa boolean;
  grupos_modificados boolean := false;
  composicion_modificada boolean;
  huella_solicitud bytea;
  cambios jsonb;
  productos_bloqueados uuid[];
  presentaciones_bloqueadas uuid[];
  categorias_bloqueadas uuid[];
  cliente_id_original uuid;
  cliente_id_nuevo uuid;
  direccion_id_nueva uuid;
  cambiar_cliente boolean;
  cambiar_ubicacion boolean;
  tiene_promociones boolean;
  sin_cambios constant boolean := p_pedido is null or p_pedido = 'null'::jsonb;
  fecha date;
  metodos text[];
  momento timestamptz;
  hoy date;
  nombre_ubicacion text;
  zona text;
  modo text;
  referencia bigint;
  total_original numeric;
  motivo text;
  subtotal_nuevo numeric;
  despacho bigint;
  total_nuevo numeric;
  limite constant bigint := 9000000000000;
begin
  if actor is null or not coalesce(public.es_admin(), false) then
    raise exception 'NO_AUTORIZADO';
  end if;
  -- NULL es la aceptación sin cambios. Comparte los bloqueos y p_version.
  if not sin_cambios then
    if p_pedido ?| array['pedidoPromociones', 'pedido_promociones', 'componentes'] then
      raise exception 'COMPONENTE_PROMOCIONAL_PROTEGIDO';
    end if;
    if jsonb_typeof(p_pedido) is distinct from 'object'
      or octet_length(p_pedido::text) > 262144
      or not (p_pedido ?& array['clienteId', 'ubicacionId', 'fechaEntrega', 'metodosPagoPrevistos', 'lineas',
        'subtotal', 'costoEntrega', 'total'])
      or jsonb_typeof(p_pedido -> 'clienteId') not in ('string', 'null')
      or jsonb_typeof(p_pedido -> 'ubicacionId') not in ('string', 'null')
      or jsonb_typeof(p_pedido -> 'fechaEntrega') not in ('string', 'null')
      or jsonb_typeof(p_pedido -> 'subtotal') is distinct from 'number'
      or jsonb_typeof(p_pedido -> 'costoEntrega') is distinct from 'number'
      or jsonb_typeof(p_pedido -> 'total') is distinct from 'number'
      or jsonb_typeof(p_pedido -> 'lineas') is distinct from 'array'
      or jsonb_typeof(p_pedido -> 'metodosPagoPrevistos') is distinct from 'array' then
      raise exception 'ENTREGA_INVALIDA';
    end if;

    if (p_pedido ->> 'fechaEntrega') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or exists (select 1 from jsonb_array_elements(p_pedido -> 'metodosPagoPrevistos') m
        where jsonb_typeof(m) is distinct from 'string') then
      raise exception 'ENTREGA_INVALIDA';
    end if;

    cliente_id_nuevo := (p_pedido ->> 'clienteId')::uuid;
    direccion_id_nueva := (p_pedido ->> 'ubicacionId')::uuid;
    fecha := (p_pedido ->> 'fechaEntrega')::date;
  end if;

  -- Pagos y entrega toman primero el cliente. Si cambia el titular,
  -- proteger ambos clientes en el mismo orden antes de bloquear el pedido.
  select p.cliente_id into cliente_id_original from public.pedidos p where p.id = p_pedido_id;
  perform c.id from public.clientes c
    where c.id in (cliente_id_original, cliente_id_nuevo) order by c.id for share;
  huella_solicitud := sha256(convert_to(coalesce(p_pedido, 'null'::jsonb)::text, 'UTF8'));
  select p.* into pedido from public.pedidos p where p.id = p_pedido_id for update;
  if found and exists (
    select 1 from operativo_privado.ediciones_pedidos_recibidos e
    where e.pedido_id = pedido.id and e.version_recibida = p_version and e.administrador_id = actor
      and e.huella = huella_solicitud and e.solicitud = coalesce(p_pedido, 'null'::jsonb)
  ) then return; end if;
  if not found or pedido.estado <> 'recibido' or pedido.fecha_actualizacion is distinct from p_version
    or pedido.cliente_id is distinct from cliente_id_original then
    raise exception 'PEDIDO_MODIFICADO';
  end if;

  select exists (select 1 from public.pedido_promociones g where g.pedido_id = pedido.id)
    into tiene_promociones;
  if tiene_promociones and pedido.regimen_contable is distinct from 'entrega_v1' then
    raise exception 'REGIMEN_PROMOCIONAL_NO_COMPATIBLE';
  end if;

  perform g.id from public.pedido_promociones g where g.pedido_id = pedido.id order by g.id for update;
  perform i.id from public.items_pedido i where i.pedido_id = pedido.id order by i.id for update;
  if sin_cambios then
    select sum(i.total_linea) into subtotal_nuevo from public.items_pedido i where i.pedido_id = pedido.id;
    if subtotal_nuevo is distinct from pedido.subtotal
      or pedido.total is distinct from (subtotal_nuevo + pedido.costo_entrega - pedido.descuento) then
      raise exception 'TOTALES_INVALIDOS';
    end if;
    perform public.aceptar_pedido_administrativo(pedido.id);
    insert into operativo_privado.ediciones_pedidos_recibidos
      (pedido_id, version_recibida, administrador_id, huella, solicitud)
    values (pedido.id, p_version, actor, huella_solicitud, coalesce(p_pedido, 'null'::jsonb));
    return;
  end if;

  cambiar_cliente := cliente_id_nuevo is distinct from pedido.cliente_id;
  cambiar_ubicacion := cambiar_cliente or direccion_id_nueva is distinct from pedido.direccion_cliente_id;
  select array_agg(m.valor order by m.orden) into metodos
    from jsonb_array_elements_text(p_pedido -> 'metodosPagoPrevistos') with ordinality m(valor, orden);
  if metodos is distinct from pedido.metodos_pago_previstos then
    if metodos @> pedido.metodos_pago_previstos and metodos <@ pedido.metodos_pago_previstos
      and cardinality(metodos) = cardinality(pedido.metodos_pago_previstos) then
      metodos := pedido.metodos_pago_previstos;
    elsif metodos is null or cardinality(metodos) not between 1 and 3
      or array_position(metodos, null) is not null
      or not (metodos <@ array['efectivo', 'transferencia', 'tarjeta']::text[])
      or cardinality(metodos) <> (select count(distinct m) from unnest(metodos) m) then
      raise exception 'ENTREGA_INVALIDA';
    end if;
  end if;

  cantidad_lineas := jsonb_array_length(p_pedido -> 'lineas');
  solicitud_grupos := p_pedido -> 'promociones';
  if solicitud_grupos is null then
    select coalesce(jsonb_agg(jsonb_build_object('grupoId', g.id,
        'promocionVersionId', g.promocion_version_id, 'unidades', g.unidades)), '[]'::jsonb)
    into solicitud_grupos from public.pedido_promociones g where g.pedido_id = pedido.id;
  elsif jsonb_typeof(solicitud_grupos) is distinct from 'array' then
    raise exception 'GRUPOS_PROMOCIONALES_INVALIDOS';
  end if;

  if cantidad_lineas + jsonb_array_length(solicitud_grupos) not between 1 and 100 or exists (
    select 1 from jsonb_array_elements(solicitud_grupos) g
    where jsonb_typeof(g) is distinct from 'object'
      or (g - array['grupoId', 'promocionVersionId', 'unidades']) <> '{}'::jsonb
      or not (g ?& array['grupoId', 'promocionVersionId', 'unidades'])
      or jsonb_typeof(g -> 'grupoId') not in ('string', 'null')
      or jsonb_typeof(g -> 'promocionVersionId') is distinct from 'string'
      or jsonb_typeof(g -> 'unidades') is distinct from 'number'
  ) then raise exception 'GRUPOS_PROMOCIONALES_INVALIDOS'; end if;

  if exists (
    select 1 from jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid, "promocionVersionId" uuid, unidades numeric)
    left join public.pedido_promociones g on g.id = r."grupoId" and g.pedido_id = pedido.id
    where r.unidades not between 1 and 999999999999 or r.unidades <> trunc(r.unidades)
      or (r."grupoId" is not null and g.promocion_version_id is distinct from r."promocionVersionId")
  ) or exists (
    select 1 from jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid)
    where r."grupoId" is not null group by r."grupoId" having count(*) > 1
  ) then raise exception 'GRUPOS_PROMOCIONALES_INVALIDOS'; end if;

  select exists (
    select 1 from (select * from public.pedido_promociones where pedido_id = pedido.id) g
    full join jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid, unidades numeric) on r."grupoId" = g.id
    where g.unidades is distinct from r.unidades
  ) into grupos_modificados;

  if jsonb_array_length(solicitud_grupos) > 0 and pedido.regimen_contable is distinct from 'entrega_v1' then
    raise exception 'REGIMEN_PROMOCIONAL_NO_COMPATIBLE';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_pedido -> 'lineas') l
    where jsonb_typeof(l) is distinct from 'object'
      or not (l ? 'itemId')
      or jsonb_typeof(l -> 'itemId') not in ('string', 'null')
  ) then raise exception 'LINEAS_INVALIDAS'; end if;
  select coalesce(array_agg((l ->> 'itemId')::uuid), array[]::uuid[]) into ids_conservados
    from jsonb_array_elements(p_pedido -> 'lineas') l where l ->> 'itemId' is not null;
  if exists (
    select 1 from public.items_pedido i
    where i.pedido_id = pedido.id and i.pedido_promocion_id is not null and i.id = any(ids_conservados)
  ) or exists (
    select 1 from jsonb_array_elements(p_pedido -> 'lineas') l
    where l ?| array['pedidoPromocionId', 'promocionVersionId', 'promocionComponenteId',
      'pedido_promocion_id', 'promocion_version_id', 'promocion_componente_id',
      'promocionTotalOriginalClp', 'promocion_total_original_clp', 'componentes', 'promociones']
  ) then
    raise exception 'COMPONENTE_PROMOCIONAL_PROTEGIDO';
  end if;
  if (select count(*) from public.items_pedido i
      where i.pedido_id = pedido.id and i.pedido_promocion_id is null and i.id = any(ids_conservados))
     <> cardinality(ids_conservados) then
    raise exception 'LINEAS_INVALIDAS';
  end if;

  composicion_modificada := grupos_modificados or not (cantidad_lineas = (select count(*) from public.items_pedido i
      where i.pedido_id = pedido.id and i.pedido_promocion_id is null)
    and not exists (
      select 1 from jsonb_array_elements(p_pedido -> 'lineas') l
      where l ->> 'itemId' is null or l <> jsonb_build_object('itemId', l ->> 'itemId')
    ));

  if not composicion_modificada and not cambiar_ubicacion and fecha is not distinct from pedido.fecha_entrega
    and metodos is not distinct from pedido.metodos_pago_previstos then
    select sum(i.total_linea) into subtotal_nuevo from public.items_pedido i where i.pedido_id = pedido.id;
    if subtotal_nuevo is distinct from pedido.subtotal
      or pedido.total is distinct from (subtotal_nuevo + pedido.costo_entrega - pedido.descuento)
      or subtotal_nuevo is distinct from (p_pedido ->> 'subtotal')::numeric
      or pedido.costo_entrega is distinct from (p_pedido ->> 'costoEntrega')::numeric
      or pedido.total is distinct from (p_pedido ->> 'total')::numeric then
      raise exception 'TOTALES_INVALIDOS';
    end if;
    perform public.aceptar_pedido_administrativo(pedido.id);
    insert into operativo_privado.ediciones_pedidos_recibidos
      (pedido_id, version_recibida, administrador_id, huella, solicitud)
    values (pedido.id, p_version, actor, huella_solicitud, coalesce(p_pedido, 'null'::jsonb));
    return;
  end if;

  if pedido.venta_reconocida_en is not null or pedido.total_final is not null
    or pedido.preparacion_finalizada_en is not null or pedido.total_operativo_preparacion is not null
    or exists (select 1 from public.aplicaciones_pago a where a.pedido_id = pedido.id)
    or exists (select 1 from public.preparacion_items_pedido i where i.pedido_id = pedido.id)
    or exists (select 1 from public.paradas_ruta r where r.pedido_id = pedido.id)
    or exists (select 1 from operativo_privado.carga_pedidos c where c.pedido_id = pedido.id)
    or exists (select 1 from operativo_privado.entregas_definitivas e where e.pedido_id = pedido.id)
    or (composicion_modificada and (
      pedido.descuento <> 0
      or exists (select 1 from public.cupones_cliente c where c.pedido_usado_id = pedido.id)
      or exists (select 1 from public.beneficios_stacks b where b.pedido_id = pedido.id)
    ))
    or (cambiar_cliente and (
      exists (select 1 from public.mensajes_conversacion m where m.pedido_id = pedido.id)
      or exists (select 1 from public.posibles_pedidos p where p.pedido_oficial_id = pedido.id)
      or exists (select 1 from public.cupones_cliente c where c.pedido_usado_id = pedido.id)
      or exists (select 1 from public.beneficios_stacks b where b.pedido_id = pedido.id)
    )) then
    raise exception 'PEDIDO_CON_REFERENCIAS';
  end if;

  -- Estas referencias pertenecen a módulos que se instalan por separado.
  foreach tabla_referencia in array array[
    'operativo_privado.ruta_multi_pedidos', 'operativo_privado.ruta_multi_autorizaciones',
    'operativo_privado.observaciones_entrega', 'public.correcciones_venta_entregada'
  ] loop
    if to_regclass(tabla_referencia) is not null then
      execute format('select exists (select 1 from %s where pedido_id = $1)', to_regclass(tabla_referencia))
        into referencia_operativa using pedido.id;
      if referencia_operativa then raise exception 'PEDIDO_CON_REFERENCIAS'; end if;
    end if;
  end loop;

  if cambiar_ubicacion then
    select c.* into cliente from public.clientes c where c.id = cliente_id_nuevo and c.activo;
    if not found then raise exception 'CLIENTE_INVALIDO'; end if;
    select d.* into direccion from public.direcciones_cliente d
      where d.id = direccion_id_nueva and d.cliente_id = cliente.id and d.activa
        and d.ambito = 'comercial' for share;
    if not found or direccion.latitud is null or direccion.longitud is null
      or not (direccion.latitud between -90 and 90 and direccion.longitud between -180 and 180) then
      raise exception 'UBICACION_COMERCIAL_INVALIDA';
    end if;
    nombre_ubicacion := coalesce(nullif(btrim(direccion.nombre_ubicacion), ''),
      nullif(btrim(direccion.nombre), ''), nullif(btrim(direccion.direccion), ''));
    if nombre_ubicacion is null then raise exception 'UBICACION_COMERCIAL_INVALIDA'; end if;
    if (cambiar_cliente and cliente.nombre is distinct from (p_pedido ->> 'clienteNombre'))
      or concat_ws(' · ', nombre_ubicacion, nullif(coalesce(direccion.direccion, nombre_ubicacion), ''),
        nullif(direccion.comuna, ''), nullif(direccion.region, ''))
        is distinct from (p_pedido ->> 'ubicacionResumen') then
      raise exception 'DATOS_ENTREGA_MODIFICADOS';
    end if;
    if direccion.zona_entrega_id is not null then
      select z.nombre into zona from public.zonas_entrega z
        where z.id = direccion.zona_entrega_id and z.activa for share;
      if not found then raise exception 'UBICACION_COMERCIAL_INVALIDA'; end if;
    end if;
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_pedido -> 'lineas') l
    where (l ->> 'itemId' is null or l is distinct from jsonb_build_object('itemId', l ->> 'itemId'))
        and (not (l ?& array['productoId', 'presentacionId', 'cantidad', 'precioReferencia', 'totalOriginal', 'totalFinal', 'motivoAjuste'])
          or jsonb_typeof(l -> 'productoId') not in ('string', 'null')
          or jsonb_typeof(l -> 'presentacionId') not in ('string', 'null')
          or jsonb_typeof(l -> 'cantidad') is distinct from 'number'
          or jsonb_typeof(l -> 'precioReferencia') is distinct from 'number'
          or jsonb_typeof(l -> 'totalOriginal') is distinct from 'number'
          or jsonb_typeof(l -> 'totalFinal') is distinct from 'number'
          or jsonb_typeof(l -> 'motivoAjuste') not in ('null', 'string'))
  ) then raise exception 'LINEAS_INVALIDAS'; end if;
  if exists (
    select 1 from public.items_pedido i
    where i.pedido_id = pedido.id and i.pedido_promocion_id is null
      and (not (i.id = any(ids_conservados)) or exists (
        select 1 from jsonb_array_elements(p_pedido -> 'lineas') l
        where (l ->> 'itemId')::uuid = i.id and l ? 'cantidad'
      ))
      and (exists (select 1 from public.auditoria_precios_pedido_administrativo a where a.item_pedido_id = i.id)
        or exists (select 1 from public.vinculos_items_posible_pedido v where v.item_pedido_id = i.id))
  ) then raise exception 'LINEA_CON_HISTORIAL'; end if;

  if grupos_modificados and exists (
    select 1 from public.items_pedido i
    join public.pedido_promociones g on g.id = i.pedido_promocion_id
    where g.pedido_id = pedido.id and not exists (
      select 1 from jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid, unidades numeric)
      where r."grupoId" = g.id and r.unidades = g.unidades
    ) and (
      exists (select 1 from public.auditoria_precios_pedido_administrativo a where a.item_pedido_id = i.id)
      or exists (select 1 from public.vinculos_items_posible_pedido v where v.item_pedido_id = i.id)
    )
  ) then raise exception 'LINEA_CON_HISTORIAL'; end if;

  -- Solo altas y aumentos exigen vigencia. Bloquear en el orden del creador.
  versiones_vigentes := array(
    select distinct r."promocionVersionId"
    from jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid, "promocionVersionId" uuid, unidades numeric)
    left join public.pedido_promociones g on g.id = r."grupoId"
    where g.id is null or r.unidades > g.unidades
  );
  perform p.id from public.promociones p where p.id in (
    select v.promocion_id from public.promocion_versiones v where v.id = any(versiones_vigentes)
  ) order by p.id for share;
  if exists (
    select 1 from unnest(versiones_vigentes) r(id)
    left join public.promocion_versiones v on v.id = r.id
    left join public.promociones p on p.id = v.promocion_id
    where v.publicada is distinct from true or p.version_activa_id is distinct from r.id
  ) then raise exception 'PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA'; end if;

  productos_bloqueados := array(
    select pr.id from public.productos pr where pr.id in (
      select (l ->> 'productoId')::uuid from jsonb_array_elements(p_pedido -> 'lineas') l
        where l ->> 'itemId' is null
      union
      select c.producto_id from public.promocion_componentes c where c.promocion_version_id = any(versiones_vigentes)
    ) order by pr.id for share
  );
  presentaciones_bloqueadas := array(
    select pp.id from public.presentaciones_producto pp where pp.id in (
      select (l ->> 'presentacionId')::uuid from jsonb_array_elements(p_pedido -> 'lineas') l
        where l ->> 'itemId' is null
      union
      select c.presentacion_producto_id from public.promocion_componentes c where c.promocion_version_id = any(versiones_vigentes)
    ) order by pp.id for share
  );
  categorias_bloqueadas := array(
    select ca.id from public.categorias ca where ca.id in (
      select pr.categoria_id from public.productos pr where pr.id = any(productos_bloqueados)
    ) order by ca.id for share
  );

  if exists (
    select 1 from public.promocion_componentes c
    left join public.productos pr on pr.id = c.producto_id
    left join public.presentaciones_producto pp on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
    left join public.categorias ca on ca.id = pr.categoria_id
    where c.promocion_version_id = any(versiones_vigentes)
      and (pr.activo is distinct from true or pr.disponible is distinct from true
        or pp.activa is distinct from true or ca.activa is distinct from true
        or (pr.id = any(productos_bloqueados)) is distinct from true
        or (pp.id = any(presentaciones_bloqueadas)) is distinct from true
        or (ca.id = any(categorias_bloqueadas)) is distinct from true
        or pp.cantidad is distinct from c.cantidad_presentacion_snapshot
        or pp.unidad is distinct from c.unidad_snapshot
        or c.modo_cantidad_snapshot is distinct from case
          when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
          when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
          else 'unidad' end)
  ) then raise exception 'PROMOCION_COMPONENTE_NO_DISPONIBLE'; end if;

  cambios := jsonb_build_object('antes', operativo_privado.capturar_edicion_pedido_recibido(pedido.id));

  delete from public.items_pedido i
    where i.pedido_id = pedido.id and i.pedido_promocion_id is null and not (i.id = any(ids_conservados));
  for linea in
    select l.* from jsonb_to_recordset(p_pedido -> 'lineas') as l(
      "itemId" uuid, "productoId" uuid, "presentacionId" uuid, cantidad numeric,
      "precioReferencia" numeric, "totalOriginal" numeric, "totalFinal" numeric, "motivoAjuste" text
    )
    order by l."presentacionId", l."itemId"
  loop
    if linea."itemId" is not null then
      if linea.cantidad is null then continue; end if;
      select i.* into strict item from public.items_pedido i where i.id = linea."itemId"
        and i.pedido_id = pedido.id and i.pedido_promocion_id is null;
      if linea."productoId" is distinct from item.producto_id
        or linea."presentacionId" is distinct from item.presentacion_producto_id then
        raise exception 'LINEAS_INVALIDAS';
      end if;
      referencia := item.precio_final_unitario_snapshot;
      modo := coalesce(item.modo_cantidad_snapshot, case
        when lower(coalesce(item.nombre_presentacion_snapshot, '')) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
        when upper(btrim(item.unidad_snapshot)) = 'KG' then 'kg_fraccionable'
        else 'unidad' end);
      if linea.cantidad is distinct from item.cantidad
        and not public.es_cantidad_pedido_valida(
          case when modo = 'kg_fraccionable' then 'KG' else 'UN' end, 1, '', linea.cantidad
        ) then raise exception 'LINEAS_INVALIDAS'; end if;
    else
      select pr.nombre as producto, pp.nombre as presentacion, pp.unidad, pp.cantidad,
        pp.precio_neto, pp.precio_final into catalogo
      from public.productos pr
      join public.categorias c on c.id = pr.categoria_id and c.activa
      join public.presentaciones_producto pp on pp.producto_id = pr.id and pp.activa
      where pr.id = linea."productoId" and pr.activo and pr.disponible and pp.id = linea."presentacionId"
      for share of pr, c, pp;
      if not found or catalogo.precio_final <= 0
        or not public.es_cantidad_pedido_valida(catalogo.unidad, catalogo.cantidad, catalogo.presentacion, linea.cantidad)
        or exists (select 1 from public.items_pedido i where i.pedido_id = pedido.id
          and i.pedido_promocion_id is null and i.presentacion_producto_id = linea."presentacionId") then
        raise exception 'LINEAS_INVALIDAS';
      end if;
      referencia := catalogo.precio_final;
      if linea."precioReferencia" is distinct from referencia then
        raise exception 'PRECIO_REFERENCIA_DESACTUALIZADO';
      end if;
      modo := case
        when public.es_presentacion_kg_fraccionable(catalogo.unidad, catalogo.cantidad, catalogo.presentacion) then 'kg_fraccionable'
        when lower(catalogo.presentacion) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
        else 'unidad' end;
    end if;

    total_original := round(linea.cantidad * referencia);
    motivo := nullif(btrim(linea."motivoAjuste"), '');
    if linea.cantidad is null or linea.cantidad not between 0.001 and 100000
      or linea.cantidad <> round(linea.cantidad, 3)
      or referencia not between 0 and limite or linea."precioReferencia" is distinct from referencia
      or total_original not between 0 and limite or linea."totalOriginal" is distinct from total_original
      or linea."totalFinal" is null or linea."totalFinal" not between 0 and limite
      or linea."totalFinal" <> trunc(linea."totalFinal")
      or length(linea."motivoAjuste") > 1000
      or (linea."totalFinal" <> total_original and (motivo is null or referencia = 0))
      or (linea."totalFinal" = total_original and linea."motivoAjuste" is not null) then
      raise exception 'LINEAS_INVALIDAS';
    end if;

    -- El BEFORE valida los dos totales sobre la misma fila NEW. La autorización
    -- se escribe después de la línea por su FK y antes de aceptar la cabecera.
    item_id := linea."itemId";
    if item_id is null then
      insert into public.items_pedido (
        pedido_id, producto_id, presentacion_producto_id, nombre_producto_snapshot, nombre_presentacion_snapshot,
        unidad_snapshot, cantidad, precio_neto_unitario_snapshot, precio_final_unitario_snapshot,
        total_linea, modo_cantidad_snapshot, total_final_administrativo
      ) values (
        pedido.id, linea."productoId", linea."presentacionId", catalogo.producto, catalogo.presentacion,
        catalogo.unidad, linea.cantidad, catalogo.precio_neto, referencia, linea."totalFinal",
        modo, case when motivo is not null then linea."totalFinal" end
      ) returning id into item_id;
    elsif (item.cantidad, item.total_linea) is distinct from (linea.cantidad, linea."totalFinal") then
      update public.items_pedido
      set cantidad = linea.cantidad, total_linea = linea."totalFinal",
          total_final_administrativo = case when motivo is not null then linea."totalFinal" end
      where id = item_id and pedido_id = pedido.id and pedido_promocion_id is null;
    else
      continue;
    end if;

    if motivo is not null then
      insert into public.auditoria_precios_pedido_administrativo
        (item_pedido_id, precio_referencia, precio_aplicado, total_original, total_aplicado, motivo, administrador_id)
      values (item_id, referencia, null, total_original, linea."totalFinal", motivo, actor);
    end if;
  end loop;

  if grupos_modificados then
    delete from public.items_pedido i using public.pedido_promociones g
    where i.pedido_promocion_id = g.id and g.pedido_id = pedido.id and not exists (
      select 1 from jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid) where r."grupoId" = g.id
    );
    delete from public.pedido_promociones g where g.pedido_id = pedido.id and not exists (
      select 1 from jsonb_to_recordset(solicitud_grupos) r("grupoId" uuid) where r."grupoId" = g.id
    );

    for pack in
      select * from jsonb_to_recordset(solicitud_grupos)
        r("grupoId" uuid, "promocionVersionId" uuid, unidades numeric)
    loop
      grupo_id := pack."grupoId";
      if grupo_id is not null then
        select g.* into strict grupo from public.pedido_promociones g where g.id = grupo_id;
        if grupo.unidades = pack.unidades then continue; end if;
      end if;
      -- Expandir siempre la versión publicada pactada, incluso al reducir una retirada.
      expansion := operativo_privado.promocion_expandir_packs(pack."promocionVersionId", pack.unidades);
      if grupo_id is null then
        insert into public.pedido_promociones (
          pedido_id, promocion_version_id, unidades, total_original_clp, total_promocional_clp
        ) values (
          pedido.id, pack."promocionVersionId", pack.unidades,
          (expansion ->> 'total_original_clp')::bigint, (expansion ->> 'total_promocional_clp')::bigint
        ) returning id into grupo_id;

        insert into public.items_pedido (
          pedido_id, pedido_promocion_id, promocion_version_id, promocion_componente_id,
          producto_id, presentacion_producto_id, nombre_producto_snapshot, nombre_presentacion_snapshot,
          unidad_snapshot, cantidad, modo_cantidad_snapshot, precio_neto_unitario_snapshot,
          precio_final_unitario_snapshot, promocion_total_original_clp, total_linea, total_final_administrativo
        )
        select pedido.id, grupo_id, i.promocion_version_id, i.promocion_componente_id,
          i.producto_id, i.presentacion_producto_id, i.nombre_producto_snapshot, i.nombre_presentacion_snapshot,
          i.unidad_snapshot, i.cantidad, i.modo_cantidad_snapshot, i.precio_neto_unitario_snapshot,
          i.precio_final_unitario_snapshot, i.promocion_total_original_clp, i.total_linea, i.total_final_administrativo
        from jsonb_populate_recordset(null::public.items_pedido, expansion -> 'lineas') i;
      else
        update public.pedido_promociones set unidades = pack.unidades,
          total_original_clp = (expansion ->> 'total_original_clp')::bigint,
          total_promocional_clp = (expansion ->> 'total_promocional_clp')::bigint
        where id = grupo_id;

        update public.items_pedido i set cantidad = e.cantidad,
          promocion_total_original_clp = e.promocion_total_original_clp,
          total_linea = e.total_linea, total_final_administrativo = e.total_final_administrativo
        from jsonb_populate_recordset(null::public.items_pedido, expansion -> 'lineas') e
        where i.pedido_promocion_id = grupo_id and i.promocion_componente_id = e.promocion_componente_id;
      end if;
    end loop;
  end if;

  -- Cada fila física aporta su total una vez, incluidos los componentes históricos.
  select sum(i.total_linea) into subtotal_nuevo from public.items_pedido i where i.pedido_id = pedido.id;
  -- La tarifa vigente depende del subtotal. Con la misma base se conserva
  -- el despacho registrado, incluso si se editó la dirección o la fecha.
  despacho := case when subtotal_nuevo = pedido.subtotal then pedido.costo_entrega
    when subtotal_nuevo < 25000 then 2000 else 0 end;
  total_nuevo := subtotal_nuevo + despacho - pedido.descuento;
  if subtotal_nuevo is null or subtotal_nuevo not between 0 and limite or despacho not between 0 and limite
    or pedido.descuento not between 0 and limite or total_nuevo not between 0 and limite
    or subtotal_nuevo is distinct from (p_pedido ->> 'subtotal')::numeric
    or despacho is distinct from (p_pedido ->> 'costoEntrega')::numeric
    or total_nuevo is distinct from (p_pedido ->> 'total')::numeric then
    raise exception 'TOTALES_INVALIDOS';
  end if;

  if fecha is distinct from pedido.fecha_entrega then
    perform d.id from public.dias_entrega d order by d.dia_semana for share;
    momento := clock_timestamp();
    hoy := (momento at time zone 'America/Santiago')::date;
    if fecha is null or fecha not between hoy and hoy + 14 or not public.fecha_entrega_disponible(fecha, momento) then
      raise exception 'FECHA_ENTREGA_NO_DISPONIBLE';
    end if;
  end if;

  update public.pedidos
  set cliente_id = cliente_id_nuevo, direccion_cliente_id = direccion_id_nueva,
      nombre_cliente_snapshot = case when cambiar_cliente then cliente.nombre else pedido.nombre_cliente_snapshot end,
      telefono_cliente_snapshot = case when cambiar_cliente then cliente.telefono else pedido.telefono_cliente_snapshot end,
      email_cliente_snapshot = case when cambiar_cliente then cliente.email else pedido.email_cliente_snapshot end,
      nombre_ubicacion_snapshot = case when cambiar_ubicacion then nombre_ubicacion else pedido.nombre_ubicacion_snapshot end,
      direccion_snapshot = case when cambiar_ubicacion then coalesce(direccion.direccion, nombre_ubicacion) else pedido.direccion_snapshot end,
      comuna_snapshot = case when cambiar_ubicacion then direccion.comuna else pedido.comuna_snapshot end,
      region_snapshot = case when cambiar_ubicacion then direccion.region else pedido.region_snapshot end,
      referencia_direccion_snapshot = case when cambiar_ubicacion then direccion.referencia else pedido.referencia_direccion_snapshot end,
      destinatario_entrega_snapshot = case when cambiar_ubicacion then coalesce(direccion.destinatario, direccion.nombre, cliente.nombre) else pedido.destinatario_entrega_snapshot end,
      telefono_contacto_entrega_snapshot = case when cambiar_ubicacion then coalesce(direccion.telefono_contacto, cliente.telefono) else pedido.telefono_contacto_entrega_snapshot end,
      latitud_entrega_snapshot = case when cambiar_ubicacion then direccion.latitud else pedido.latitud_entrega_snapshot end,
      longitud_entrega_snapshot = case when cambiar_ubicacion then direccion.longitud else pedido.longitud_entrega_snapshot end,
      zona_entrega_snapshot = case when cambiar_ubicacion then zona else pedido.zona_entrega_snapshot end,
      fecha_entrega = fecha, metodos_pago_previstos = metodos,
      subtotal = subtotal_nuevo, costo_entrega = despacho, total = total_nuevo
  where id = pedido.id and (
    cambiar_ubicacion or fecha is distinct from pedido.fecha_entrega
    or metodos is distinct from pedido.metodos_pago_previstos
    or subtotal_nuevo is distinct from pedido.subtotal
  );

  perform public.aceptar_pedido_administrativo(pedido.id);
  cambios := cambios || jsonb_build_object('despues', operativo_privado.capturar_edicion_pedido_recibido(pedido.id));
  insert into operativo_privado.ediciones_pedidos_recibidos
    (pedido_id, version_recibida, administrador_id, huella, solicitud, cambios)
  values (pedido.id, p_version, actor, huella_solicitud, p_pedido, cambios);
end;
$$;

commit;
