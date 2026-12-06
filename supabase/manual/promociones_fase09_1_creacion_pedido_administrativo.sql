-- Fase 09.1 · Creación administrativa de pedidos · gxmkrerhuuzeeupjliap
-- Aplicación manual como rol de mantenimiento tras aprobación.
-- Conserva los seis campos existentes. Para un pedido exclusivamente
-- promocional, enviar lineas: []. El campo opcional promociones admite
-- [{"promocionVersionId":"<uuid>","unidades":2}].
-- Cada entrada crea un grupo independiente. Max. 100 entradas entre ambos
-- arreglos. subtotal incluye los cargos normales y los importes promocionales.
-- La RPC usa READ COMMITTED para altas promocionales y los triggers de
-- conciliación de Fase 03 con su configuración inicialmente diferida.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;

-- Preservar la RPC instalada y sus permisos. Rechazar variantes desconocidas
-- del cuerpo y cambios de propietario respecto del diagnóstico revisado.
do $contrato$
begin
  if not exists (
    select 1 from pg_proc p
    join pg_class g on g.oid = 'public.pedido_promociones'::regclass
    where p.oid = 'public.crear_pedido_administrativo(uuid,jsonb)'::regprocedure
      and p.proowner = g.relowner and p.proowner = 'postgres'::regrole and p.prosecdef
      and encode(sha256(convert_to(replace(p.prosrc, chr(13) || chr(10), chr(10)), 'UTF8')), 'hex') in (
        'e318d59b603f7e44aa1b6337170ba4e490ed4608d243531e27c99e87a0f3e9c0',
        '7809a7505c010d3543c21bd13cf14a3f6ae24139a44080a091498f44ab9b4c19'
      )
  ) then
    raise exception 'CONTRATO_CREACION_ADMINISTRATIVA_INCOMPATIBLE';
  end if;
end;
$contrato$;

CREATE OR REPLACE FUNCTION public.crear_pedido_administrativo(p_clave_idempotencia uuid, p_pedido jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
 SET "TimeZone" TO 'UTC'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_operacion public.creaciones_pedidos_administrativas%rowtype;
  v_promociones jsonb;
  v_pack jsonb;
  v_expansion jsonb;
  v_expansiones jsonb := '[]'::jsonb;
  v_versiones uuid[];
  v_promociones_bloqueadas uuid[];
  v_productos_bloqueados uuid[];
  v_presentaciones_bloqueadas uuid[];
  v_categorias_bloqueadas uuid[];
  v_version_id uuid;
  v_grupo_id uuid;
  v_unidades numeric;
  v_original_pack numeric;
  v_total_pack numeric;
  v_suma_original numeric;
  v_suma_promocional numeric;
  v_cliente public.clientes%rowtype;
  v_direccion public.direcciones_cliente%rowtype;
  v_producto public.productos%rowtype;
  v_presentacion public.presentaciones_producto%rowtype;
  v_pedido public.pedidos%rowtype;
  v_linea jsonb; v_k text; v_tipo text;
  v_cliente_id uuid; v_ubicacion_id uuid; v_producto_id uuid; v_presentacion_id uuid;
  v_ids uuid[] := array[]::uuid[];
  v_fecha date; v_momento timestamptz; v_hoy date;
  v_cantidad numeric; v_referencia numeric; v_precio numeric; v_total_linea numeric; v_total_original numeric;
  v_subtotal numeric := 0; v_despacho bigint;
  v_motivo text; v_modo text; v_zona text; v_nombre_ubicacion text;
  v_item_id uuid; v_huella bytea; v_resultado jsonb;
  v_metodos text[];
  v_capturas jsonb := '[]'::jsonb;
begin
  if v_actor is null or not coalesce(public.es_admin(), false) then
    raise exception 'NO_AUTORIZADO' using errcode = '42501';
  end if;
  if p_clave_idempotencia is null then raise exception 'CLAVE_IDEMPOTENCIA_REQUERIDA'; end if;
  if jsonb_typeof(p_pedido) is distinct from 'object' then raise exception 'PEDIDO_INVALIDO'; end if;
  if octet_length(p_pedido::text) > 262144 then raise exception 'LIMITE_SOLICITUD'; end if;

  -- Huella SHA-256 más comparación del documento completo (sin depender de
  -- colisiones). jsonb ignora orden de claves; el orden de líneas forma parte
  -- del contrato. No normalizar motivos ni eliminar campos antes de comparar.
  v_huella := sha256(convert_to(p_pedido::text, 'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended(
    'crear_pedido_administrativo:' || p_clave_idempotencia::text, 0));
  select o.* into v_operacion from public.creaciones_pedidos_administrativas o
    where o.clave_idempotencia = p_clave_idempotencia;
  if found then
    if v_operacion.administrador_id is distinct from v_actor
      or v_operacion.huella <> v_huella or v_operacion.solicitud is distinct from p_pedido then
      raise exception 'CLAVE_IDEMPOTENCIA_EN_USO' using errcode = '23505';
    end if;
    -- Comprobante original, aun después de cancelar/preparar o vencer la fecha.
    return v_operacion.resultado;
  end if;

  if (p_pedido - array['clienteId','ubicacionId','lineas','subtotal','fechaEntrega','metodosPagoPrevistos','promociones']) <> '{}'::jsonb
    or not (p_pedido ?& array['clienteId','ubicacionId','lineas','subtotal','fechaEntrega','metodosPagoPrevistos']) then
    raise exception 'CAMPOS_PEDIDO_INVALIDOS';
  end if;
  if jsonb_typeof(p_pedido -> 'clienteId') is distinct from 'string'
    or jsonb_typeof(p_pedido -> 'ubicacionId') is distinct from 'string'
    or jsonb_typeof(p_pedido -> 'fechaEntrega') is distinct from 'string'
    or jsonb_typeof(p_pedido -> 'subtotal') is distinct from 'number'
    or jsonb_typeof(p_pedido -> 'lineas') is distinct from 'array'
    or (p_pedido ? 'promociones' and jsonb_typeof(p_pedido -> 'promociones') is distinct from 'array')
    or jsonb_typeof(p_pedido -> 'metodosPagoPrevistos') is distinct from 'array' then
    raise exception 'TIPOS_PEDIDO_INVALIDOS';
  end if;
  if (p_pedido ->> 'clienteId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or (p_pedido ->> 'ubicacionId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    or (p_pedido ->> 'fechaEntrega') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'REFERENCIAS_PEDIDO_INVALIDAS';
  end if;
  v_cliente_id := (p_pedido ->> 'clienteId')::uuid;
  v_ubicacion_id := (p_pedido ->> 'ubicacionId')::uuid;
  v_fecha := (p_pedido ->> 'fechaEntrega')::date;
  v_promociones := coalesce(p_pedido -> 'promociones', '[]'::jsonb);
  if jsonb_array_length(p_pedido -> 'lineas') + jsonb_array_length(v_promociones) not between 1 and 100 then
    raise exception 'LIMITE_LINEAS';
  end if;
  if jsonb_array_length(v_promociones) > 0 and current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'PROMOCION_REQUIERE_READ_COMMITTED';
  end if;
  for v_pack in select value from jsonb_array_elements(v_promociones) loop
    if jsonb_typeof(v_pack) is distinct from 'object'
      or (v_pack - array['promocionVersionId','unidades']) <> '{}'::jsonb
      or jsonb_typeof(v_pack -> 'promocionVersionId') is distinct from 'string'
      or (v_pack ->> 'promocionVersionId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(v_pack -> 'unidades') is distinct from 'number' then
      raise exception 'PROMOCION_SOLICITUD_INVALIDA';
    end if;
    v_unidades := (v_pack ->> 'unidades')::numeric;
    if v_unidades not between 1 and 999999999999 or v_unidades <> trunc(v_unidades) then
      raise exception 'PROMOCION_UNIDADES_INVALIDAS';
    end if;
  end loop;
  v_versiones := array(
    select distinct (j ->> 'promocionVersionId')::uuid
    from jsonb_array_elements(v_promociones) j
  );
  if jsonb_array_length(p_pedido -> 'metodosPagoPrevistos') not between 1 and 3
    or exists (select 1 from jsonb_array_elements(p_pedido -> 'metodosPagoPrevistos') m
      where jsonb_typeof(m) <> 'string') then raise exception 'METODOS_PAGO_PREVISTOS_INVALIDOS'; end if;
  select array_agg(m order by m) into v_metodos
    from jsonb_array_elements_text(p_pedido -> 'metodosPagoPrevistos') m;
  if not (v_metodos <@ array['efectivo','transferencia','tarjeta']::text[])
    or (select count(distinct m) from unnest(v_metodos) m) <> cardinality(v_metodos) then
    raise exception 'METODOS_PAGO_PREVISTOS_INVALIDOS';
  end if;
  select array_agg(m order by n) into v_metodos from
    unnest(array['efectivo','transferencia','tarjeta']::text[]) with ordinality x(m,n)
    where m = any(v_metodos);

  -- Orden compatible con gestión comercial: cliente -> dirección -> zona.
  select c.* into v_cliente from public.clientes c where c.id = v_cliente_id for share;
  if not found or not v_cliente.activo then raise exception 'CLIENTE_INVALIDO'; end if;
  select d.* into v_direccion from public.direcciones_cliente d
    where d.id = v_ubicacion_id and d.cliente_id = v_cliente_id and d.ambito = 'comercial' for share;
  if not found or not v_direccion.activa then raise exception 'UBICACION_COMERCIAL_INVALIDA'; end if;
  if v_direccion.latitud is null or v_direccion.longitud is null
    or not (v_direccion.latitud between -90 and 90 and v_direccion.longitud between -180 and 180) then
    raise exception 'UBICACION_SIN_COORDENADAS';
  end if;
  -- También admite ubicaciones comerciales históricas sin nombre_ubicacion.
  v_nombre_ubicacion := coalesce(nullif(btrim(v_direccion.nombre_ubicacion), ''),
    nullif(btrim(v_direccion.nombre), ''), nullif(btrim(v_direccion.direccion), ''));
  if v_nombre_ubicacion is null then raise exception 'NOMBRE_UBICACION_REQUERIDO'; end if;
  if v_direccion.zona_entrega_id is not null then
    select z.nombre into v_zona from public.zonas_entrega z
      where z.id = v_direccion.zona_entrega_id and z.activa for share;
    if not found then raise exception 'ZONA_INVALIDA'; end if;
  end if;

  -- Fase 07 bloquea la promoción antes de tocar el catálogo.
  -- Una versión publicada y sus componentes ya son inmutables por Fase 03.
  v_promociones_bloqueadas := array(
    select p.id from public.promociones p
    where p.id in (select v.promocion_id from public.promocion_versiones v where v.id = any(v_versiones))
    order by p.id for share
  );
  if exists (
    select 1 from unnest(v_versiones) as solicitada(id)
    left join public.promocion_versiones v on v.id = solicitada.id
    left join public.promociones p on p.id = v.promocion_id
    where v.publicada is distinct from true
      or p.version_activa_id is distinct from solicitada.id
      or (p.id = any(v_promociones_bloqueadas)) is distinct from true
  ) then
    raise exception 'PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA' using errcode = '40001';
  end if;

  -- Bloquear la unión de referencias normales y promocionales antes de validar.
  -- El editor también toma productos antes de presentaciones.
  v_productos_bloqueados := array(
    select pr.id from public.productos pr where pr.id in (
      select (l ->> 'productoId')::uuid from jsonb_array_elements(p_pedido -> 'lineas') l
      union all
      select c.producto_id from public.promocion_componentes c where c.promocion_version_id = any(v_versiones)
    ) order by pr.id for share
  );
  v_presentaciones_bloqueadas := array(
    select pp.id from public.presentaciones_producto pp where pp.id in (
      select (l ->> 'presentacionId')::uuid from jsonb_array_elements(p_pedido -> 'lineas') l
      union all
      select c.presentacion_producto_id from public.promocion_componentes c where c.promocion_version_id = any(v_versiones)
    ) order by pp.id for share
  );
  v_categorias_bloqueadas := array(
    select ca.id from public.categorias ca where ca.id in (
      select pr.categoria_id from public.productos pr where pr.id = any(v_productos_bloqueados)
    ) order by ca.id for share
  );

  if exists (
    select 1 from public.promocion_componentes c
    left join public.productos pr on pr.id = c.producto_id
    left join public.presentaciones_producto pp
      on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
    left join public.categorias ca on ca.id = pr.categoria_id
    where c.promocion_version_id = any(v_versiones)
      and (pr.activo is distinct from true or pr.disponible is distinct from true
        or pp.activa is distinct from true or ca.activa is distinct from true
        or (pr.id = any(v_productos_bloqueados)) is distinct from true
        or (pp.id = any(v_presentaciones_bloqueadas)) is distinct from true
        or (ca.id = any(v_categorias_bloqueadas)) is distinct from true)
  ) then
    raise exception 'PROMOCION_COMPONENTE_NO_DISPONIBLE';
  end if;
  if exists (
    select 1 from public.promocion_componentes c
    join public.presentaciones_producto pp on pp.id = c.presentacion_producto_id
    where c.promocion_version_id = any(v_versiones)
      and (pp.cantidad is distinct from c.cantidad_presentacion_snapshot
        or pp.unidad is distinct from c.unidad_snapshot
        or c.modo_cantidad_snapshot is distinct from case
          when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
          when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
          else 'unidad'
        end)
  ) then
    raise exception 'PROMOCION_COMPONENTE_INCOMPATIBLE';
  end if;

  for v_linea in select value from jsonb_array_elements(p_pedido -> 'lineas')
    order by value ->> 'presentacionId' loop
    if jsonb_typeof(v_linea) is distinct from 'object'
      or (v_linea - array['productoId','presentacionId','cantidad','precioReferencia','totalFinal','motivoAjuste','totalOriginal']) <> '{}'::jsonb
      or not (v_linea ?& array['productoId','presentacionId','cantidad','precioReferencia','totalFinal','motivoAjuste','totalOriginal']) then
      raise exception 'CAMPOS_LINEA_INVALIDOS';
    end if;
    for v_k, v_tipo in select key, jsonb_typeof(value) from jsonb_each(v_linea) loop
      if (v_k in ('productoId','presentacionId') and v_tipo <> 'string')
        or (v_k in ('cantidad','precioReferencia','totalFinal','totalOriginal') and v_tipo <> 'number')
        or (v_k = 'motivoAjuste' and v_tipo not in ('string','null')) then
        raise exception 'TIPOS_LINEA_INVALIDOS';
      end if;
    end loop;
    v_producto_id := (v_linea ->> 'productoId')::uuid;
    v_presentacion_id := (v_linea ->> 'presentacionId')::uuid;
    if v_producto_id is null or v_presentacion_id is null then raise exception 'REFERENCIAS_LINEA_INVALIDAS'; end if;
    if v_presentacion_id = any(v_ids) then raise exception 'PRESENTACION_DUPLICADA'; end if;
    v_ids := array_append(v_ids, v_presentacion_id);
    v_cantidad := (v_linea ->> 'cantidad')::numeric;
    v_referencia := (v_linea ->> 'precioReferencia')::numeric;
    v_precio := (v_linea ->> 'totalFinal')::numeric;
    v_motivo := nullif(btrim(v_linea ->> 'motivoAjuste'), '');
    -- Barreras técnicas, no límites de stock. Inferiores a numeric(12,3),
    -- bigint y Number.MAX_SAFE_INTEGER; calcular en numeric antes de castear.
    if not (v_cantidad > 0 and v_cantidad <= 100000)
      or not (v_referencia > 0 and v_referencia <= 9000000000000 and v_referencia = trunc(v_referencia))
      or not (v_precio >= 0 and v_precio <= 9000000000000 and v_precio = trunc(v_precio))
      or length(coalesce(v_linea ->> 'motivoAjuste','')) > 1000 then raise exception 'CANTIDAD_O_PRECIO_INVALIDO'; end if;
    select pr.* into v_producto from public.productos pr where pr.id = v_producto_id and pr.id = any(v_productos_bloqueados);
    if not found or not v_producto.activo or not v_producto.disponible then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
    select pp.* into v_presentacion from public.presentaciones_producto pp where pp.id = v_presentacion_id and pp.id = any(v_presentaciones_bloqueadas);
    if not found or not v_presentacion.activa or v_presentacion.producto_id <> v_producto.id then
      raise exception 'PRESENTACION_NO_DISPONIBLE';
    end if;
    perform 1 from public.categorias c where c.id = v_producto.categoria_id and c.id = any(v_categorias_bloqueadas) and c.activa;
    if not found then raise exception 'CATEGORIA_NO_DISPONIBLE'; end if;
    if v_presentacion.precio_final <> v_referencia then raise exception 'PRECIO_REFERENCIA_DESACTUALIZADO' using errcode = '40001'; end if;
    if not public.es_cantidad_pedido_valida(v_presentacion.unidad, v_presentacion.cantidad,
      v_presentacion.nombre, v_cantidad) then raise exception 'CANTIDAD_INVALIDA'; end if;
    -- El único redondeo es el original de catálogo, igual al checkout.
    -- El total solicitado se conserva exactamente; nunca se divide por cantidad.
    v_total_original := round(v_cantidad * v_referencia);
    v_total_linea := v_precio;
    if v_total_original > 9000000000000 then raise exception 'LIMITE_IMPORTE'; end if;
    if (v_linea ->> 'totalOriginal')::numeric <> v_total_original then raise exception 'TOTAL_ORIGINAL_INCORRECTO'; end if;
    if v_total_linea <> v_total_original and v_motivo is null then raise exception 'MOTIVO_PRECIO_REQUERIDO'; end if;
    if v_total_linea = v_total_original and v_linea -> 'motivoAjuste' <> 'null'::jsonb then raise exception 'MOTIVO_SIN_AJUSTE'; end if;
    if v_total_linea > 9000000000000 then raise exception 'LIMITE_IMPORTE'; end if;
    v_subtotal := v_subtotal + v_total_linea;
    if v_subtotal > 9000000000000 then raise exception 'LIMITE_IMPORTE'; end if;
    v_modo := case when public.es_presentacion_kg_fraccionable(v_presentacion.unidad,
      v_presentacion.cantidad, v_presentacion.nombre) then 'kg_fraccionable'
      when lower(v_presentacion.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada' else 'unidad' end;
    v_capturas := v_capturas || jsonb_build_array(jsonb_build_object(
      'producto', v_producto.id, 'presentacion', v_presentacion.id,
      'nombre_producto', v_producto.nombre, 'nombre_presentacion', v_presentacion.nombre,
      'unidad', v_presentacion.unidad, 'cantidad', v_cantidad, 'modo', v_modo,
      -- Neto de catálogo como referencia histórica; no inventar una tasa fiscal
      -- ni neto autorizado que PedidoBorrador no contiene.
      'neto', v_presentacion.precio_neto, 'referencia', v_referencia,
      'original', v_total_original, 'total', v_total_linea, 'motivo', v_motivo));
  end loop;
  -- Usar el reparto publicado y la expansión de Fase 04. Los precios
  -- vigentes del catálogo pueden diferir de las referencias congeladas.
  for v_pack in select value from jsonb_array_elements(v_promociones) loop
    v_version_id := (v_pack ->> 'promocionVersionId')::uuid;
    v_unidades := (v_pack ->> 'unidades')::numeric;
    v_expansion := operativo_privado.promocion_expandir_packs(v_version_id, v_unidades);
    v_original_pack := (v_expansion ->> 'total_original_clp')::numeric;
    v_total_pack := (v_expansion ->> 'total_promocional_clp')::numeric;
    select sum(i.promocion_total_original_clp::numeric), sum(i.total_linea::numeric)
      into v_suma_original, v_suma_promocional
      from jsonb_populate_recordset(null::public.items_pedido, v_expansion -> 'lineas') i;
    if v_suma_original is distinct from v_original_pack
      or v_suma_promocional is distinct from v_total_pack then
      raise exception 'PROMOCION_IMPORTES_NO_CONCILIADOS';
    end if;
    v_subtotal := v_subtotal + v_total_pack;
    if v_subtotal > 9000000000000 then raise exception 'LIMITE_IMPORTE'; end if;
    v_expansiones := v_expansiones || jsonb_build_array(v_expansion);
  end loop;

  if (p_pedido ->> 'subtotal')::numeric <> v_subtotal then raise exception 'SUBTOTAL_INCORRECTO'; end if;
  v_despacho := case when v_subtotal < 25000 then 2000 else 0 end;

  -- Revalidar el corte DESPUÉS de las esperas por locks. Configuración bloqueada
  -- hasta el commit; fecha local, horizonte 14 días y corte exclusivo vigentes.
  perform d.id from public.dias_entrega d order by d.dia_semana for share;
  v_momento := clock_timestamp();
  v_hoy := (v_momento at time zone 'America/Santiago')::date;
  if not isfinite(v_fecha) or v_fecha < v_hoy or v_fecha > v_hoy + 14
    or not public.fecha_entrega_disponible(v_fecha, v_momento) then
    raise exception 'FECHA_ENTREGA_NO_DISPONIBLE';
  end if;

  insert into public.pedidos (regimen_contable, cliente_id, canal_origen, estado,
    nombre_cliente_snapshot, telefono_cliente_snapshot, email_cliente_snapshot,
    direccion_cliente_id, nombre_ubicacion_snapshot, direccion_snapshot, comuna_snapshot,
    region_snapshot, referencia_direccion_snapshot, destinatario_entrega_snapshot,
    telefono_contacto_entrega_snapshot, zona_entrega_snapshot, latitud_entrega_snapshot,
    longitud_entrega_snapshot, subtotal, costo_entrega, descuento, total,
    fecha_entrega, metodos_pago_previstos)
  values ('entrega_v1', v_cliente.id, 'manual', 'recibido', v_cliente.nombre, v_cliente.telefono, v_cliente.email,
    v_direccion.id, v_nombre_ubicacion, coalesce(v_direccion.direccion, v_nombre_ubicacion),
    v_direccion.comuna, v_direccion.region, v_direccion.referencia,
    coalesce(v_direccion.destinatario, v_direccion.nombre, v_cliente.nombre),
    coalesce(v_direccion.telefono_contacto, v_cliente.telefono), v_zona,
    v_direccion.latitud, v_direccion.longitud, v_subtotal::bigint, v_despacho, 0,
    v_subtotal::bigint + v_despacho, v_fecha, v_metodos) returning * into v_pedido;
  for v_linea in select value from jsonb_array_elements(v_capturas) loop
    insert into public.items_pedido (pedido_id, producto_id, presentacion_producto_id,
      nombre_producto_snapshot, nombre_presentacion_snapshot, unidad_snapshot, cantidad,
      precio_neto_unitario_snapshot, precio_final_unitario_snapshot, total_linea, modo_cantidad_snapshot, total_final_administrativo)
    values (v_pedido.id, (v_linea ->> 'producto')::uuid, (v_linea ->> 'presentacion')::uuid,
      v_linea ->> 'nombre_producto', v_linea ->> 'nombre_presentacion', v_linea ->> 'unidad',
      (v_linea ->> 'cantidad')::numeric, (v_linea ->> 'neto')::bigint,
      (v_linea ->> 'referencia')::bigint, (v_linea ->> 'total')::bigint, v_linea ->> 'modo',
      case when (v_linea ->> 'total')::bigint <> (v_linea ->> 'original')::bigint
        then (v_linea ->> 'total')::bigint end)
    returning id into v_item_id;
    if (v_linea ->> 'total')::bigint <> (v_linea ->> 'original')::bigint then
      insert into public.auditoria_precios_pedido_administrativo
        (item_pedido_id, precio_referencia, precio_aplicado, total_original, total_aplicado, motivo, administrador_id)
      values (v_item_id, (v_linea ->> 'referencia')::bigint,
        null, (v_linea ->> 'original')::bigint, (v_linea ->> 'total')::bigint, v_linea ->> 'motivo', v_actor);
    end if;
  end loop;
  for v_expansion in select value from jsonb_array_elements(v_expansiones) loop
    insert into public.pedido_promociones (
      pedido_id, promocion_version_id, unidades, total_original_clp, total_promocional_clp
    ) values (
      v_pedido.id, (v_expansion ->> 'promocion_version_id')::uuid,
      (v_expansion ->> 'unidades')::bigint, (v_expansion ->> 'total_original_clp')::bigint,
      (v_expansion ->> 'total_promocional_clp')::bigint
    ) returning id into v_grupo_id;

    insert into public.items_pedido (
      pedido_id, pedido_promocion_id, promocion_version_id, promocion_componente_id,
      producto_id, presentacion_producto_id, nombre_producto_snapshot, nombre_presentacion_snapshot,
      unidad_snapshot, cantidad, modo_cantidad_snapshot, precio_neto_unitario_snapshot,
      precio_final_unitario_snapshot, promocion_total_original_clp, total_linea, total_final_administrativo
    )
    select v_pedido.id, v_grupo_id, i.promocion_version_id, i.promocion_componente_id,
      i.producto_id, i.presentacion_producto_id, i.nombre_producto_snapshot, i.nombre_presentacion_snapshot,
      i.unidad_snapshot, i.cantidad, i.modo_cantidad_snapshot, i.precio_neto_unitario_snapshot,
      i.precio_final_unitario_snapshot, i.promocion_total_original_clp, i.total_linea, i.total_final_administrativo
    from jsonb_populate_recordset(null::public.items_pedido, v_expansion -> 'lineas') i;
  end loop;

  if cardinality(v_versiones) > 0 and v_pedido.subtotal is distinct from (
    select sum(i.total_linea::numeric) from public.items_pedido i where i.pedido_id = v_pedido.id
  ) then
    raise exception 'SUBTOTAL_PROMOCIONAL_NO_CONCILIADO';
  end if;

  -- Las vistas vigentes generan el único cargo desde pedidos; no insertar
  -- ajustes, pagos ni aplicaciones. Los triggers existentes generan historial.
  v_resultado := jsonb_build_object('pedido_id', v_pedido.id, 'numero_pedido', v_pedido.numero_pedido,
    'estado', v_pedido.estado, 'subtotal', v_pedido.subtotal, 'costo_entrega', v_pedido.costo_entrega,
    'descuento', v_pedido.descuento, 'total', v_pedido.total);
  insert into public.creaciones_pedidos_administrativas
    (clave_idempotencia, administrador_id, pedido_id, huella, solicitud, resultado)
  values (p_clave_idempotencia, v_actor, v_pedido.id, v_huella, p_pedido, v_resultado);
  return v_resultado;
end;
$function$;

commit;
