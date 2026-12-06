-- Hidro Leufú · Fase 09.8.4 · gxmkrerhuuzeeupjliap
-- Aplicación manual posterior a 09.8.1 y 09.8.2.
begin;

do $compatibilidad$
begin
  if not exists (
    select 1 from pg_proc
    where oid=to_regprocedure('public.leer_contexto_entrega_admin(uuid)')
      and proowner='postgres'::regrole and prosecdef and provolatile='s'
      and prorettype='jsonb'::regtype
      and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='a3e6f2a0f4906535035f3f35ca4db018'
  ) then raise exception 'CONTRATO_CONTEXTO_ENTREGA_INCOMPATIBLE'; end if;

  if not exists (
    select 1 from pg_proc
    where oid=to_regprocedure('public.leer_evidencia_intentos_admin(date,uuid)')
      and proowner='postgres'::regrole and prosecdef
      and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='75ff4df59814589615d6dfa3bb8f0004'
  ) or not exists (
    select 1 from pg_proc
    where oid=to_regprocedure('operativo_privado.arreglo_evidencia_intento(jsonb)')
      and proowner='postgres'::regrole
      and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='beba17191fbe7d618bf83a694716c661'
  ) or not exists (
    select 1 from pg_class
    where oid=to_regclass('operativo_privado.evidencia_intentos_09_8_1')
      and relkind='v' and relowner='postgres'::regrole
  ) or to_regclass('operativo_privado.historial_cargas') is null
    or to_regclass('operativo_privado.ruta_multi_eventos') is null
  then raise exception 'CONTRATO_EVIDENCIA_INTENTOS_INCOMPATIBLE'; end if;

  if not has_function_privilege('authenticated','public.leer_contexto_entrega_admin(uuid)','EXECUTE')
    or has_function_privilege('anon','public.leer_contexto_entrega_admin(uuid)','EXECUTE')
    or has_function_privilege('service_role','public.leer_contexto_entrega_admin(uuid)','EXECUTE')
  then raise exception 'PERMISOS_CONTEXTO_ENTREGA_INCOMPATIBLES'; end if;
end;
$compatibilidad$;

create or replace view operativo_privado.evidencia_intentos_09_8_1 as
select h.pedido_id, h.id, h.version, h.fecha as instante, h.actor_id,
       h.clave_idempotencia as clave_evento, h.motivo,
       h.valores_nuevos->>'observaciones' as observaciones,
       h.valores_nuevos->>'origen' as origen,
       h.valores_nuevos->>'estado' as estado,
       coalesce(d.solicitud->>'fecha', r.fecha::text, d.resultado->>'fecha', resultado_ruta.solicitud->>'fecha', c.fecha,
         h.valores_nuevos->>'jornada_intento', h.valores_nuevos->>'carga_excluida', jornada_historica.fecha) as jornada,
       coalesce(d.resultado->>'ruta', resultado_ruta.ruta_id::text, d.valores_nuevos->>'ruta_legacy_intento', h.valores_nuevos->>'ruta_retirada') as ruta,
       d.id as evento_salida, d.clave_idempotencia as clave_salida,
       p.numero_pedido as numero,
       resultado_ruta.clave as clave_resultado_ruta,
       coalesce(c.clave::text, cierre_multi.clave::text) as clave_cierre,
       coalesce(c.cerrada_en,cierre_multi.instante) as cerrada_en,
       coalesce(nullif(h.valores_nuevos->'total_pactado_intento','null'::jsonb),
         c.intento->'pedido'->'total', d.valores_anteriores->'total') as total_pactado,
       h.valores_nuevos->'venta_definitiva'->'total' as total_efectivo,
       lineas.datos as lineas
from operativo_privado.historial_operativo h
left join public.pedidos p on p.id=h.pedido_id
left join lateral (
  select s.*
  from operativo_privado.historial_operativo s
  where s.pedido_id=h.pedido_id and s.version<h.version
    and s.operacion in ('ruta_multiple_salir','ruta_multiple_incorporar','carga_salir',
                        'entrega_fallida','entrega_todo_correcto','entrega_hubo_diferencias',
                        'reprogramar_no_entregado','cancelar_no_entregado','carga_reabrir')
  order by s.version desc limit 1
) d on d.operacion in ('ruta_multiple_salir','ruta_multiple_incorporar','carga_salir')
   and h.valores_nuevos->>'origen' is distinct from 'sin_stock_pre_despacho'
left join operativo_privado.ruta_multi_eventos resultado_ruta
  on resultado_ruta.clave=h.clave_idempotencia and resultado_ruta.solicitud->>'pedido'=h.pedido_id::text
  and resultado_ruta.solicitud->>'version_pedido'=h.version_esperada::text
  and resultado_ruta.solicitud->>'accion'=case when h.operacion='entrega_fallida' then 'fallida' else 'entregar' end
left join operativo_privado.rutas_multi r on r.id::text=coalesce(d.resultado->>'ruta',resultado_ruta.ruta_id::text)
left join operativo_privado.ruta_multi_eventos re on re.clave=d.clave_idempotencia and re.ruta_id=r.id
  and re.actor=d.actor_id and re.solicitud=d.solicitud
  and re.solicitud->>'accion'=case d.operacion
    when 'ruta_multiple_salir' then 'salir' when 'ruta_multiple_incorporar' then 'incorporar' end
left join operativo_privado.historial_cargas ce on ce.clave=d.clave_idempotencia
  and d.operacion='carga_salir' and ce.fecha::text=d.resultado->>'fecha'
  and ce.actor=d.actor_id and ce.solicitud=d.solicitud and ce.solicitud->>'accion'='salir'
left join lateral (
  select min(k.fecha)::text as fecha, (array_agg(x.intento))[1] as intento,
    min(k.cerrada_en) as cerrada_en, (array_agg(cierre.clave))[1] as clave
  from operativo_privado.cargas k
  cross join lateral jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(k.resumen_cierre->'intentos')) x(intento)
  left join operativo_privado.historial_cargas cierre on cierre.fecha=k.fecha and cierre.version=k.version
    and cierre.solicitud->>'accion'='cerrar'
  where k.estado='cerrada' and x.intento->'pedido'->>'id'=h.pedido_id::text and (
    x.intento->'fallo'->>'id'=h.id::text or (
      h.operacion in ('entrega_todo_correcto','entrega_hubo_diferencias')
      and x.intento->'pedido'->'venta_definitiva_snapshot'=h.valores_nuevos->'venta_definitiva'
    )
  )
  having count(*)=1
) c on true
left join operativo_privado.ruta_multi_eventos cierre_multi on cierre_multi.ruta_id=r.id
  and cierre_multi.solicitud->>'accion'='cerrar'
  and exists (
    select 1 from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(cierre_multi.anterior->'pedidos')) x(pedido)
    cross join lateral jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(x.pedido->'historial')) y(evento)
    where x.pedido->'pedido'->>'id'=h.pedido_id::text and y.evento->>'id'=h.id::text
      and x.pedido->'pedido'->>'estado'=h.valores_nuevos->>'estado'
  )
-- Sólo se completa una jornada ausente cuando las fechas históricas coinciden.
-- Para reprogramaciones y cancelaciones se lee la fecha de origen del fallo exacto.
left join lateral (
  select min(fuentes.fecha) as fecha
  from (
    select d.valores_anteriores->>'fecha_entrega' as fecha
    union all
    select h.valores_anteriores->>'fecha_entrega'
    union all
    select fechas.fecha
    from operativo_privado.historial_operativo m
    cross join lateral (values
      (m.valores_anteriores#>>'{pedido,fecha_entrega}'),
      (m.valores_anteriores#>>'{seleccion,fecha}'),
      (m.valores_anteriores#>>'{evidencia,fecha}')
    ) fechas(fecha)
    where h.operacion='entrega_fallida'
      and m.pedido_id=h.pedido_id and m.version>h.version
      and m.operacion in ('reprogramar_no_entregado','cancelar_no_entregado')
      and m.valores_anteriores#>>'{pedido,id}'=h.pedido_id::text
      and (
        (m.valores_anteriores#>>'{fallo,id}'=h.id::text
          and m.valores_anteriores#>>'{fallo,version}'=h.version::text)
        or (m.valores_anteriores#>>'{evidencia,fallo,id}'=h.id::text
          and m.valores_anteriores#>>'{evidencia,fallo,version}'=h.version::text)
      )
  ) fuentes
  where fuentes.fecha is not null
  having count(distinct fuentes.fecha)=1
    and min(fuentes.fecha) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
) jornada_historica on true
left join lateral (
  select x.pedido from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(re.resultado->'snapshot'->'pedidos')) x(pedido)
  where x.pedido->'pedido'->>'id'=h.pedido_id::text
    and x.pedido->>'version'=d.version::text
    and x.pedido#>>'{pedido,estado}'='en_reparto'
) multi on true
left join lateral (
  select x.pedido
  from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(
    coalesce(nullif(ce.resultado->'snapshot'->'pedidos','null'::jsonb),ce.resultado->'pedidos'))) x(pedido)
  where x.pedido->>'id'=h.pedido_id::text and x.pedido->>'incluido'='true'
    and x.pedido->>'estado'='en_reparto'
) legado on true
cross join lateral (
  with fuentes as (
    select f->>'item_pedido_id' as id, f as fallo, null::jsonb as venta, null::jsonb as item,
      null::jsonb as salida, null::jsonb as cantidades, null::jsonb as preparada, null::jsonb as despacho
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(h.valores_nuevos->'lineas_intento')) f
    union all
    select v->>'item_pedido_id', null, v, null, null, null, null, null
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(h.valores_nuevos->'venta_definitiva'->'productos')) v
    union all
    select i->>'id', null, null, i, null, null, null, null
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(c.intento->'items')) i
    union all
    select s->>'item_pedido_id', null, null, null, s, null, null, null
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(multi.pedido->'preparacion')) s
    union all
    select s->>'id', null, null, null, jsonb_build_object(
      'cantidad_preparada',s->'cantidad','importe_linea_operativo',s->'importe','nombre_producto',s->'nombre'), null, null, null
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(legado.pedido->'productos')) s
    union all
    select s->>'item', null, null, null, null, s, null, null
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(multi.pedido->'cantidades')) s
    union all
    select s->>'item_pedido_id', null, null, null, null, null, s, null
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(c.intento->'preparacion')) s
    union all
    select s->>'item_pedido_id', null, null, null, null, null, null, s
    from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(d.valores_nuevos->'lineas_salida')) s
  ), reunidas as (
    select id, (array_agg(fallo) filter (where fallo is not null))[1] as f,
      (array_agg(venta) filter (where venta is not null))[1] as v,
      (array_agg(item) filter (where item is not null))[1] as i,
      (array_agg(salida) filter (where salida is not null))[1] as s,
      (array_agg(cantidades) filter (where cantidades is not null))[1] as a,
      (array_agg(preparada) filter (where preparada is not null))[1] as pr,
      (array_agg(despacho) filter (where despacho is not null))[1] as ds
    from fuentes where id is not null group by id
    having count(fallo)<=1 and count(venta)<=1 and count(item)<=1
      and count(salida)<=1 and count(cantidades)<=1 and count(preparada)<=1 and count(despacho)<=1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',id,
    'nombre',coalesce(f->>'nombre_producto',v->>'nombre_producto',i->>'nombre_producto_snapshot',ds->>'nombre_producto',s->>'nombre_producto'),
    'presentacion',coalesce(f->>'nombre_presentacion',v->>'nombre_presentacion',i->>'nombre_presentacion_snapshot',ds->>'nombre_presentacion'),
    'unidad',coalesce(f->>'unidad',v->>'unidad',i->>'unidad_snapshot',ds->>'unidad'),
    'pedida',coalesce(f->>'cantidad_pedida',v->>'cantidad_pedida',i->>'cantidad',ds->>'cantidad_pedida',a->>'solicitada'),
    'preparada',coalesce(f->>'cantidad_preparada',v->>'cantidad_preparada',pr->>'cantidad_preparada',ds->>'cantidad_preparada',s->>'cantidad_preparada'),
    'enviada',case when h.valores_nuevos->>'origen' is distinct from 'sin_stock_pre_despacho'
      then coalesce(ds->>'cantidad_enviada',s->>'cantidad_preparada',f->>'cantidad_enviada') end,
    'entregada',coalesce(f->>'cantidad_entregada',v->>'cantidad_entregada',
      case when h.operacion='entrega_fallida' then '0' end),
    'pactado',coalesce(f->>'importe_pactado',v->>'importe_original',i->>'total_linea',ds->>'importe_pactado'),
    'importe_enviado',case when h.valores_nuevos->>'origen' is distinct from 'sin_stock_pre_despacho'
      then coalesce(ds->>'importe_enviado',s->>'importe_linea_operativo',f->>'importe_enviado') end,
    'efectivo',v->>'importe_definitivo',
    'grupo',coalesce(f->>'pedido_promocion_id',v->>'pedido_promocion_id',i->>'pedido_promocion_id',ds->>'pedido_promocion_id'),
    'version_promocion',coalesce(f->>'promocion_version_id',v->>'promocion_version_id',i->>'promocion_version_id',ds->>'promocion_version_id'),
    'componente',coalesce(f->>'promocion_componente_id',v->>'promocion_componente_id',i->>'promocion_componente_id',ds->>'promocion_componente_id')
  ) order by id),'[]'::jsonb) as datos from reunidas
) lineas
where (h.operacion='entrega_fallida' and h.valores_nuevos->>'estado'='entrega_fallida')
   or (h.operacion in ('entrega_todo_correcto','entrega_hubo_diferencias') and h.valores_nuevos->>'estado'='entregado');

create or replace function public.leer_contexto_entrega_admin(p_pedido_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog set datestyle='ISO, YMD' as $$
declare salida jsonb; venta jsonb; observacion jsonb;
begin
  if auth.uid() is null or not coalesce(public.es_admin(),false) then raise exception 'NO_AUTORIZADO'; end if;
  select p.venta_definitiva_snapshot into venta from public.pedidos p where p.id=p_pedido_id;
  select jsonb_build_object('texto',o.observacion,'actor_id',o.actor_id,'fecha',o.fecha) into observacion
  from operativo_privado.observaciones_entrega o where o.pedido_id=p_pedido_id;
  select (
    select jsonb_agg(jsonb_build_object(
      'item_pedido_id',l->>'id','cantidad_preparada',case when l->>'enviada' ~ '^[0-9]+([.][0-9]+)?$' then (l->>'enviada')::numeric end,
      'importe_linea_operativo',case when l->>'importe_enviado' ~ '^[0-9]+([.][0-9]+)?$' then (l->>'importe_enviado')::numeric end
    ) order by l->>'id')
    from jsonb_array_elements(e.lineas) l where l->>'enviada' is not null
  ) into salida
  from operativo_privado.evidencia_intentos_09_8_1 e
  join public.pedidos p on p.id=e.pedido_id and p.fecha_entrega::text=e.jornada and p.estado::text=e.estado
  where e.pedido_id=p_pedido_id and e.version=(
    select max(h.version) from operativo_privado.historial_operativo h
    where h.pedido_id=p_pedido_id
      and h.operacion in ('entrega_fallida','entrega_todo_correcto','entrega_hubo_diferencias','reprogramar_no_entregado')
  );
  if salida is null and exists (
    select 1 from public.pedidos where id=p_pedido_id and estado='en_reparto'
  ) then
    -- Seleccionar primero el límite del pedido. Los snapshots sólo pueden
    -- aportar líneas para ese evento, incluso si hay otra salida en el historial.
    with limite as (
      select h.*
      from operativo_privado.historial_operativo h
      where h.pedido_id=p_pedido_id and h.operacion in (
        'carga_salir','ruta_multiple_salir','ruta_multiple_incorporar','carga_reabrir',
        'entrega_fallida','entrega_todo_correcto','entrega_hubo_diferencias',
        'reprogramar_no_entregado','cancelar_no_entregado'
      )
      order by h.version desc limit 1
    ), despacho as (
      select l.*, p.fecha_entrega
      from limite l
      join public.pedidos p on p.id=l.pedido_id and p.estado='en_reparto'
      where l.operacion in ('carga_salir','ruta_multiple_salir','ruta_multiple_incorporar')
        and l.valores_nuevos->>'estado'='en_reparto'
        and p.fecha_entrega::text=coalesce(l.valores_nuevos->>'jornada_intento',
          l.valores_anteriores->>'fecha_entrega')
    ), candidatos_historicos as (
      select d.operacion, x.pedido
      from despacho d
      join operativo_privado.historial_cargas c on c.clave=d.clave_idempotencia
        and c.fecha=d.fecha_entrega and c.fecha::text=d.resultado->>'fecha'
        and c.actor=d.actor_id and c.solicitud=d.solicitud and c.solicitud->>'accion'='salir'
      cross join lateral jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(
        coalesce(nullif(c.resultado#>'{snapshot,pedidos}','null'::jsonb),c.resultado->'pedidos')
      )) x(pedido)
      where d.operacion='carga_salir' and not (d.valores_nuevos ? 'lineas_salida')
        and x.pedido->>'id'=d.pedido_id::text and x.pedido->>'incluido'='true'
        and x.pedido->>'estado'='en_reparto'
      union all
      select d.operacion, x.pedido
      from despacho d
      join operativo_privado.ruta_multi_eventos r on r.clave=d.clave_idempotencia
        and r.ruta_id::text=d.resultado->>'ruta' and r.actor=d.actor_id and r.solicitud=d.solicitud
        and r.solicitud->>'fecha'=d.fecha_entrega::text
        and r.solicitud->>'accion'=case d.operacion
          when 'ruta_multiple_salir' then 'salir' when 'ruta_multiple_incorporar' then 'incorporar' end
      cross join lateral jsonb_array_elements(
        operativo_privado.arreglo_evidencia_intento(r.resultado#>'{snapshot,pedidos}')
      ) x(pedido)
      where not (d.valores_nuevos ? 'lineas_salida')
        and x.pedido#>>'{pedido,id}'=d.pedido_id::text and x.pedido->>'version'=d.version::text
        and x.pedido#>>'{pedido,estado}'='en_reparto'
        and x.pedido#>>'{pedido,fecha_entrega}'=d.fecha_entrega::text
    ), historico as (
      select min(operacion) as operacion, (array_agg(pedido))[1] as pedido
      from candidatos_historicos
      having count(*)=1
    ), lineas_historicas as (
      select l->'id' as item, l->'cantidad' as cantidad, l->'importe' as importe
      from historico
      cross join lateral jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(pedido->'productos')) l
      where operacion='carga_salir'
      union all
      select l->'item_pedido_id', l->'cantidad_preparada', l->'importe_linea_operativo'
      from historico
      cross join lateral jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(pedido->'preparacion')) l
      where operacion in ('ruta_multiple_salir','ruta_multiple_incorporar')
    )
    select coalesce((
      select jsonb_agg(jsonb_build_object(
        'item_pedido_id',l->>'item_pedido_id','cantidad_preparada',l->'cantidad_enviada',
        'importe_linea_operativo',l->'importe_enviado'
      ) order by l->>'item_pedido_id')
      from despacho d
      cross join lateral jsonb_array_elements(
        operativo_privado.arreglo_evidencia_intento(d.valores_nuevos->'lineas_salida')
      ) l
    ), (
      select jsonb_agg(jsonb_build_object(
        'item_pedido_id',item,'cantidad_preparada',cantidad,'importe_linea_operativo',importe
      ) order by item)
      from lineas_historicas
      having count(*)=count(distinct item)
        and bool_and(jsonb_typeof(item) is not distinct from 'string'
          and jsonb_typeof(cantidad) is not distinct from 'number'
          and jsonb_typeof(importe) is not distinct from 'number')
    )) into salida;
  end if;
  return jsonb_build_object('observacion',observacion,'salida',salida,'venta',venta,'salida_vinculada',true);
end;
$$;

commit;
