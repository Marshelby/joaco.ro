-- Fase 09.8.2. Revisión y ejecución manual en gxmkrerhuuzeeupjliap.
begin;

do $compatibilidad$
begin
  if current_user <> 'postgres' then raise exception 'INSTALAR_COMO_POSTGRES'; end if;
  if to_regclass('operativo_privado.evidencia_intentos_09_8_1') is null
     or to_regclass('operativo_privado.entregas_definitivas') is null
     or to_regclass('operativo_privado.historial_operativo') is null
     or to_regclass('compras_dia_privado.lineas') is null
     or to_regclass('public.correcciones_venta_entregada') is null
     or to_regprocedure('public.leer_evidencia_intentos_admin(date,uuid)') is null
     or to_regprocedure('operativo_privado.arreglo_evidencia_intento(jsonb)') is null
     or not exists (
       select 1 from pg_proc
       where oid=to_regprocedure('public.leer_compras_productos_dia_v2(date)')
         and prorettype='jsonb'::regtype and provolatile='s'
         and strpos(prosrc, '''cantidad_entregada'',entregada,') > 0
         and strpos(prosrc, 'operativo_privado.entregas_definitivas') > 0
     )
     or exists (
       select 1 from pg_proc
       where oid=to_regprocedure('public.leer_compras_productos_dia_v3(date)')
         and (prorettype<>'jsonb'::regtype or provolatile<>'s'
           or strpos(prosrc, 'public.leer_compras_productos_dia_v2(p_fecha)') = 0)
     ) then
    raise exception 'CONTRATOS_FASES_09_7_Y_09_8_1_INCOMPATIBLES';
  end if;
end;
$compatibilidad$;

create function public.leer_compras_utilidad_09_8_2_admin(p_fecha date)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog set timezone='UTC' set datestyle='ISO, YMD' as $$
declare compras jsonb;
begin
  if auth.uid() is null or not coalesce(public.es_admin(), false) then
    raise exception 'NO_AUTORIZADO';
  end if;
  if p_fecha is null or not isfinite(p_fecha) then raise exception 'FECHA_INVALIDA'; end if;

  if to_regprocedure('public.leer_compras_productos_dia_v3(date)') is not null then
    compras := public.leer_compras_productos_dia_v3(p_fecha);
  else
    compras := public.leer_compras_productos_dia_v2(p_fecha);
  end if;
  if jsonb_typeof(compras->'productos') is distinct from 'array' then
    raise exception 'CONTRATO_COMPRAS_INCOMPATIBLE';
  end if;

  return (
    with pedidos_movidos as materialized (
      select p.id, p.numero_pedido, e.clave, e.version,
        case when c.version is null then e.snapshot
          when c.operacion_original=e.clave and c.version_original=e.version
            and c.version>e.version and c.cliente_id=p.cliente_id then c.nuevos
        end as venta
      from public.pedidos p
      left join operativo_privado.entregas_definitivas e on e.pedido_id=p.id
        and e.snapshot=p.venta_definitiva_snapshot and e.instante=p.venta_reconocida_en
      left join lateral (
        select c.version, c.operacion_original, c.version_original, c.cliente_id, c.nuevos
        from public.correcciones_venta_entregada c where c.pedido_id=p.id
        order by c.version desc limit 1
      ) c on true
      where p.fecha_entrega=p_fecha and p.estado='entregado' and exists (
        select 1 from operativo_privado.historial_operativo h
        where h.pedido_id=p.id and h.operacion='reprogramar_no_entregado'
      )
    ), pendientes as materialized (
      select distinct l.pedido_id, md5(l.grupo::text) as clave
      from pedidos_movidos p
      join compras_dia_privado.lineas l on l.pedido_id=p.id and l.fecha=p_fecha
      where not exists (
        -- Sólo una línea definitiva válida, con cantidad e importe cero, exime.
        select 1
        from jsonb_array_elements(
          operativo_privado.arreglo_evidencia_intento(p.venta->'productos')
        ) z(linea)
        where z.linea->>'item_pedido_id'=l.id::text
        having count(*)=1 and bool_and(
          z.linea->'cantidad_entregada'='0'::jsonb and z.linea->'importe_definitivo'='0'::jsonb
        )
      )
    ), trazas as (
      select p.id, p.numero_pedido, movimientos.fechas, entrega.jornada
      from pedidos_movidos p
      cross join lateral (
        select jsonb_agg(jsonb_build_object(
          'origen', coalesce(fallo.jornada, h.valores_anteriores#>>'{evidencia,fecha}',
            h.valores_anteriores#>>'{seleccion,fecha}', h.valores_anteriores#>>'{pedido,fecha_entrega}'),
          'destino', h.solicitud->>'fecha'
        ) order by h.version) as fechas
        from operativo_privado.historial_operativo h
        left join lateral (
          select min(i.jornada) as jornada
          from operativo_privado.evidencia_intentos_09_8_1 i
          where i.pedido_id=h.pedido_id and i.estado='entrega_fallida'
            and i.id::text=coalesce(h.valores_anteriores#>>'{fallo,id}',
              h.valores_anteriores#>>'{evidencia,fallo,id}')
            and i.version<h.version
          having count(distinct i.jornada)=1
        ) fallo on true
        where h.pedido_id=p.id and h.operacion='reprogramar_no_entregado'
      ) movimientos
      left join lateral (
        select min(i.jornada) as jornada
        from operativo_privado.evidencia_intentos_09_8_1 i
        where i.pedido_id=p.id and i.estado='entregado'
          and i.clave_evento=p.clave and i.version=p.version
        having count(distinct i.jornada)=1
      ) entrega on true
      where exists (select 1 from pendientes x where x.pedido_id=p.id)
    )
    select compras || jsonb_build_object(
      'productos', coalesce((
        select jsonb_agg(producto || jsonb_build_object('pendiente_reprogramacion',
          exists (select 1 from pendientes x where x.clave=producto->>'clave')
        ) order by posicion)
        from jsonb_array_elements(compras->'productos') with ordinality as t(producto,posicion)
      ), '[]'::jsonb),
      'reprogramaciones_pendientes', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'pedido', coalesce(numero_pedido::text,id::text), 'movimientos', fechas, 'entrega', jornada
        ) order by numero_pedido,id) from trazas
      ), '[]'::jsonb)
    )
  );
end;
$$;

alter function public.leer_compras_utilidad_09_8_2_admin(date) owner to postgres;
revoke all on function public.leer_compras_utilidad_09_8_2_admin(date) from public, anon, authenticated, service_role;
grant execute on function public.leer_compras_utilidad_09_8_2_admin(date) to authenticated;
commit;
