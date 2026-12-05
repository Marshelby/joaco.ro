-- FASE 04/14 · Motor privado de precios · gxmkrerhuuzeeupjliap
-- Requiere la estructura de Fase 03 y el esquema operativo_privado existente.
-- Instalar con el rol de mantenimiento que posee las tablas de promociones.
-- Las funciones de lectura se reservan a futuras operaciones de confianza.
begin;
set local search_path = pg_catalog;

-- Los importes y cantidades salen como texto para conservar su precisión en JSON.
-- La razón exacta se expresa en porcentaje; su versión decimal es informativa.
create function operativo_privado.promocion_resumen_precio(
  p_original numeric, p_promocional numeric
)
returns jsonb
language sql immutable strict set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'total_original_clp', p_original::text,
    'total_promocional_clp', p_promocional::text,
    'ahorro_clp', (p_original - p_promocional)::text,
    'descuento_efectivo_exacto', jsonb_build_object(
      'numerador', ((p_original - p_promocional) * 100)::text,
      'denominador', p_original::text
    ),
    'descuento_efectivo_porcentaje',
      (div(2 * (p_original - p_promocional) * 1000000 + p_original,
        2 * p_original) * 0.0001)::text
  );
$$;

-- p_componentes es un arreglo ordenado de {presentacion_id, cantidad}.
-- La posición empieza en 1. Enviar decimales como texto si pasan por JavaScript.
-- La cotización usa un snapshot de catálogo de la sentencia. La futura operación
-- de publicación deberá generar y guardar su cotización dentro de su transacción.
create function operativo_privado.promocion_cotizar_pack(
  p_componentes jsonb,
  p_modalidad text,
  p_descuento_porcentaje numeric default null,
  p_precio_final_configurado_clp numeric default null
)
returns jsonb
language plpgsql stable set search_path = pg_catalog
as $$
declare
  v_max_clp constant numeric := 9223372036854775807;
  v_max_cantidad constant numeric := 999999999.999;
  v_entrada record;
  v_presentacion record;
  v_componente public.promocion_componentes;
  v_componentes public.promocion_componentes[] := array[]::public.promocion_componentes[];
  v_original numeric := 0;
  v_original_componente numeric;
  v_promocional numeric;
  v_reparto jsonb;
begin
  if jsonb_typeof(p_componentes) is distinct from 'array' then
    raise exception 'PROMOCION_COMPONENTES_INVALIDOS';
  end if;
  if jsonb_array_length(p_componentes) = 0 then
    raise exception 'PROMOCION_COMPONENTES_INVALIDOS';
  end if;

  if p_modalidad = 'porcentaje' then
    if p_descuento_porcentaje is null or not (p_descuento_porcentaje > 0 and p_descuento_porcentaje < 100)
      or p_precio_final_configurado_clp is not null then
      raise exception 'PROMOCION_PORCENTAJE_INVALIDO';
    end if;
  elsif p_modalidad = 'precio_final' then
    if p_descuento_porcentaje is not null or p_precio_final_configurado_clp is null
      or not (p_precio_final_configurado_clp between 1 and v_max_clp)
      or p_precio_final_configurado_clp <> trunc(p_precio_final_configurado_clp) then
      raise exception 'PROMOCION_PRECIO_CONFIGURADO_INVALIDO';
    end if;
  else
    raise exception 'PROMOCION_MODALIDAD_INVALIDA';
  end if;

  for v_entrada in
    select entrada.value as datos, entrada.ordinality as posicion
    from jsonb_array_elements(p_componentes) with ordinality as entrada
  loop
    if jsonb_typeof(v_entrada.datos) is distinct from 'object'
      or (v_entrada.datos ->> 'presentacion_id') is null
      or (v_entrada.datos ->> 'presentacion_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'PROMOCION_PRESENTACION_INVALIDA en posición %', v_entrada.posicion;
    end if;
    if coalesce(jsonb_typeof(v_entrada.datos -> 'cantidad'), '') not in ('string', 'number') then
      raise exception 'PROMOCION_CANTIDAD_INVALIDA en posición %', v_entrada.posicion;
    end if;

    select pp.id, pp.producto_id, pp.nombre, pp.cantidad, pp.unidad,
      pp.precio_neto, pp.precio_final, pr.nombre as producto_nombre
    into v_presentacion
    from public.presentaciones_producto pp
    join public.productos pr on pr.id = pp.producto_id
    where pp.id = (v_entrada.datos ->> 'presentacion_id')::uuid
      and pp.activa and pr.activo and pr.disponible;

    if not found then
      raise exception 'PROMOCION_PRESENTACION_NO_DISPONIBLE en posición %', v_entrada.posicion;
    end if;
    if not (v_presentacion.cantidad between 0.001 and v_max_cantidad)
      or v_presentacion.cantidad <> trunc(v_presentacion.cantidad, 3)
      or btrim(v_presentacion.nombre) = '' or btrim(v_presentacion.producto_nombre) = ''
      or btrim(v_presentacion.unidad) = '' then
      raise exception 'PROMOCION_PRESENTACION_INVALIDA en posición %', v_entrada.posicion;
    end if;
    if v_presentacion.precio_neto < 0 or v_presentacion.precio_final < v_presentacion.precio_neto then
      raise exception 'PROMOCION_PRECIO_CATALOGO_INVALIDO en posición %', v_entrada.posicion;
    end if;

    v_componente.posicion := v_entrada.posicion;
    v_componente.presentacion_producto_id := v_presentacion.id;
    v_componente.producto_id := v_presentacion.producto_id;
    v_componente.nombre_producto_snapshot := v_presentacion.producto_nombre;
    v_componente.nombre_presentacion_snapshot := v_presentacion.nombre;
    v_componente.unidad_snapshot := v_presentacion.unidad;
    v_componente.cantidad_presentacion_snapshot := v_presentacion.cantidad;
    v_componente.modo_cantidad_snapshot := case
      when public.es_presentacion_kg_fraccionable(v_presentacion.unidad, v_presentacion.cantidad,
        v_presentacion.nombre) then 'kg_fraccionable'
      when lower(v_presentacion.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
      else 'unidad'
    end;

    -- Sin el rango comercial del carrito normal. La Fase 03 admite milésimas.
    v_componente.cantidad := (v_entrada.datos ->> 'cantidad')::numeric;
    if not (v_componente.cantidad between 0.001 and v_max_cantidad)
      or v_componente.cantidad <> trunc(v_componente.cantidad, 3)
      or (v_componente.modo_cantidad_snapshot <> 'kg_fraccionable'
        and v_componente.cantidad <> trunc(v_componente.cantidad)) then
      raise exception 'PROMOCION_CANTIDAD_INVALIDA en posición %', v_entrada.posicion;
    end if;
    v_componente.cantidad := trunc(v_componente.cantidad, 3);
    v_componente.precio_neto_unitario_original_clp := v_presentacion.precio_neto;
    v_componente.precio_final_unitario_original_clp := v_presentacion.precio_final;
    v_original_componente := round(v_componente.cantidad * v_presentacion.precio_final);
    v_original := v_original + v_original_componente;
    if v_original > v_max_clp then
      raise exception 'PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO';
    end if;
    v_componente.total_original_clp := v_original_componente::bigint;
    v_componentes := array_append(v_componentes, v_componente);
  end loop;

  v_promocional := case p_modalidad
    when 'porcentaje' then round(v_original * (100 - p_descuento_porcentaje) * 0.01)
    else trunc(p_precio_final_configurado_clp)
  end;
  if v_promocional <= 0 or v_promocional >= v_original then
    raise exception 'PROMOCION_PRECIO_DEBE_SER_MENOR_AL_ORIGINAL_Y_MAYOR_A_CERO';
  end if;

  -- div y mod evitan redondear cuotas proporcionales antes de ordenar residuos.
  -- Las cuotas suman el precio final. La suma de sus partes enteras deja
  -- menos pesos pendientes que componentes con residuo positivo.
  with cuotas as (
    select c.*, div(c.total_original_clp::numeric * v_promocional, v_original) as base,
      mod(c.total_original_clp::numeric * v_promocional, v_original) as residuo
    from unnest(v_componentes) c
  ), prioridades as (
    select cuotas.*, row_number() over (order by residuo desc, posicion asc) as prioridad,
      v_promocional - sum(base) over () as pesos_pendientes
    from cuotas
  )
  select jsonb_agg(jsonb_build_object(
    'posicion', posicion,
    'presentacion_producto_id', presentacion_producto_id,
    'producto_id', producto_id,
    'nombre_producto_snapshot', nombre_producto_snapshot,
    'nombre_presentacion_snapshot', nombre_presentacion_snapshot,
    'unidad_snapshot', unidad_snapshot,
    'modo_cantidad_snapshot', modo_cantidad_snapshot,
    'cantidad_presentacion_snapshot', cantidad_presentacion_snapshot::text,
    'cantidad', cantidad::text,
    'precio_neto_unitario_original_clp', precio_neto_unitario_original_clp::text,
    'precio_final_unitario_original_clp', precio_final_unitario_original_clp::text,
    'total_original_clp', total_original_clp::text,
    'total_promocional_clp', (base + case when prioridad <= pesos_pendientes then 1 else 0 end)::text
  ) order by posicion) into v_reparto
  from prioridades;

  return operativo_privado.promocion_resumen_precio(v_original, v_promocional)
    || jsonb_build_object(
      'modalidad', p_modalidad,
      'descuento_porcentaje', p_descuento_porcentaje::text,
      'precio_final_configurado_clp', trunc(p_precio_final_configurado_clp)::text,
      'componentes', v_reparto
    );
end;
$$;

-- Proyecta los campos monetarios y físicos del grupo y sus futuras líneas.
-- La operación llamadora decide qué versión publicada puede usar el actor.
-- Los importes efectivos de preparación y entrega se determinarán en sus fases.
create function operativo_privado.promocion_expandir_packs(
  p_promocion_version_id uuid, p_unidades numeric
)
returns jsonb
language plpgsql stable set search_path = pg_catalog
as $$
declare
  v_max_clp constant numeric := 9223372036854775807;
  v_version public.promocion_versiones;
  v_unidades numeric;
  v_original numeric;
  v_promocional numeric;
  v_lineas jsonb;
begin
  if p_unidades is null or not (p_unidades between 1 and 999999999999)
    or p_unidades <> trunc(p_unidades) then
    raise exception 'PROMOCION_UNIDADES_INVALIDAS';
  end if;
  v_unidades := trunc(p_unidades);

  select v.* into v_version from public.promocion_versiones v
  where v.id = p_promocion_version_id and v.publicada;

  if not found then
    raise exception 'PROMOCION_VERSION_NO_PUBLICADA';
  end if;
  if v_version.total_promocional_clp <= 0
    or v_version.total_promocional_clp >= v_version.total_original_clp then
    raise exception 'PROMOCION_PRECIO_DEBE_SER_MENOR_AL_ORIGINAL_Y_MAYOR_A_CERO';
  end if;

  v_original := v_version.total_original_clp::numeric * v_unidades;
  v_promocional := v_version.total_promocional_clp::numeric * v_unidades;
  -- La publicación concilia ambos totales y acota cada cargo por su original.
  -- Por ello el original del grupo también acota cada importe de sus líneas.
  if v_original > v_max_clp then
    raise exception 'PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO';
  end if;
  if exists (
    select 1 from public.promocion_componentes c
    where c.promocion_version_id = v_version.id and c.cantidad * v_unidades > 999999999.999
  ) then
    raise exception 'PROMOCION_CANTIDAD_EXPANDIDA_FUERA_DE_RANGO';
  end if;

  select jsonb_agg(jsonb_build_object(
    'promocion_version_id', c.promocion_version_id,
    'promocion_componente_id', c.id,
    'producto_id', c.producto_id,
    'presentacion_producto_id', c.presentacion_producto_id,
    'nombre_producto_snapshot', c.nombre_producto_snapshot,
    'nombre_presentacion_snapshot', c.nombre_presentacion_snapshot,
    'unidad_snapshot', c.unidad_snapshot,
    'modo_cantidad_snapshot', c.modo_cantidad_snapshot,
    'cantidad', (c.cantidad * v_unidades)::text,
    'precio_neto_unitario_snapshot', c.precio_neto_unitario_original_clp::text,
    'precio_final_unitario_snapshot', c.precio_final_unitario_original_clp::text,
    'promocion_total_original_clp', (c.total_original_clp::numeric * v_unidades)::text,
    'total_linea', (c.total_promocional_clp::numeric * v_unidades)::text,
    'total_final_administrativo', (c.total_promocional_clp::numeric * v_unidades)::text
  ) order by c.posicion) into v_lineas
  from public.promocion_componentes c
  where c.promocion_version_id = v_version.id;

  return operativo_privado.promocion_resumen_precio(v_original, v_promocional)
    || jsonb_build_object(
      'promocion_version_id', v_version.id,
      'unidades', v_unidades::text,
      'lineas', v_lineas
    );
end;
$$;

revoke all on function operativo_privado.promocion_resumen_precio(numeric, numeric),
  operativo_privado.promocion_cotizar_pack(jsonb, text, numeric, numeric),
  operativo_privado.promocion_expandir_packs(uuid, numeric)
from public, anon, authenticated, service_role;

commit;
