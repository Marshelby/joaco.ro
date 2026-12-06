-- Proyecto gxmkrerhuuzeeupjliap. Aplicación manual posterior a Fases 09.6 y 09.7.
begin;

do $compatibilidad$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'operativo_privado.historial_operativo'::regclass
      and tgname = 'congelar_lineas_intento_promocional' and tgenabled in ('O','A')
      and tgfoid = to_regprocedure('operativo_privado.congelar_lineas_intento_promocional()')
  ) or not exists (
    select 1 from pg_proc where oid=to_regprocedure('operativo_privado.congelar_lineas_intento_promocional()')
      and proowner='postgres'::regrole and prosecdef
      and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='8eca3f9ba744759bba4f724e58d27f2a'
  ) or to_regprocedure('public.leer_mi_reparto_promociones()') is null
    or to_regprocedure('public.leer_contexto_entrega_admin(uuid)') is null then
    raise exception 'CONTRATO_TRAZABILIDAD_INCOMPATIBLE';
  end if;
end;
$compatibilidad$;

-- Conserva el trigger, el payload de idempotencia y la respuesta de la operación.
-- La preparación del fallo se captura aquí. El envío se lee de su propia salida.
create or replace function operativo_privado.congelar_lineas_intento_promocional()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  new.valores_nuevos := new.valores_nuevos || jsonb_build_object(
    'jornada_intento', (select p.fecha_entrega from public.pedidos p where p.id=new.pedido_id),
    'total_pactado_intento', (select p.total from public.pedidos p where p.id=new.pedido_id),
    'ruta_legacy_intento', (
      select (array_agg(distinct a.ruta_id))[1] from operativo_privado.reparto_asignaciones a
      join public.paradas_ruta pr on pr.ruta_id=a.ruta_id and pr.pedido_id=new.pedido_id
      join public.pedidos p on p.id=new.pedido_id and p.fecha_entrega=a.fecha
      where new.operacion='carga_salir' having count(distinct a.ruta_id)=1
    ),
    case when new.operacion='entrega_fallida' then 'lineas_intento' else 'lineas_salida' end, (
      select jsonb_agg(operativo_privado.referencia_componente_promocional(i) || jsonb_build_object(
        'item_pedido_id', i.id, 'nombre_producto', i.nombre_producto_snapshot,
        'nombre_presentacion', i.nombre_presentacion_snapshot, 'unidad', i.unidad_snapshot,
        'modo_cantidad', i.modo_cantidad_snapshot, 'cantidad_pedida', i.cantidad,
        'cantidad_preparada', pi.cantidad_preparada,
        'cantidad_enviada', case when new.operacion<>'entrega_fallida' then pi.cantidad_preparada end,
        'importe_enviado', case when new.operacion<>'entrega_fallida' then pi.importe_linea_operativo end,
        'cantidad_entregada', case when new.operacion='entrega_fallida' then 0 end,
        'importe_pactado', i.total_linea
      ) order by i.id)
      from public.items_pedido i
      left join public.preparacion_items_pedido pi on pi.item_pedido_id=i.id and pi.pedido_id=i.pedido_id
      where i.pedido_id=new.pedido_id
    )
  );
  return new;
end;
$$;

create trigger congelar_lineas_salida_intento
before insert on operativo_privado.historial_operativo for each row
when (new.operacion in ('carga_salir','ruta_multiple_salir','ruta_multiple_incorporar'))
execute function operativo_privado.congelar_lineas_intento_promocional();

create function operativo_privado.arreglo_evidencia_intento(valor jsonb)
returns jsonb language sql immutable set search_path=pg_catalog as $$
  select case when jsonb_typeof(valor)='array' then valor else '[]'::jsonb end
$$;
alter function operativo_privado.arreglo_evidencia_intento(jsonb) owner to postgres;
revoke all on function operativo_privado.arreglo_evidencia_intento(jsonb) from public,anon,authenticated,service_role;

-- Cada resultado se vincula únicamente a un despacho anterior en el mismo
-- tramo de versiones. Un fallo previo o una reprogramación cierran ese tramo.
create view operativo_privado.evidencia_intentos_09_8_1 as
select h.pedido_id, h.id, h.version, h.fecha as instante, h.actor_id,
       h.clave_idempotencia as clave_evento, h.motivo,
       h.valores_nuevos->>'observaciones' as observaciones,
       h.valores_nuevos->>'origen' as origen,
       h.valores_nuevos->>'estado' as estado,
       coalesce(d.solicitud->>'fecha', r.fecha::text, d.resultado->>'fecha', resultado_ruta.solicitud->>'fecha', c.fecha,
         h.valores_nuevos->>'jornada_intento', h.valores_nuevos->>'carga_excluida') as jornada,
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
                        'entrega_fallida','reprogramar_no_entregado','carga_reabrir')
  order by s.version desc limit 1
) d on d.operacion in ('ruta_multiple_salir','ruta_multiple_incorporar','carga_salir')
   and h.valores_nuevos->>'origen' is distinct from 'sin_stock_pre_despacho'
left join operativo_privado.ruta_multi_eventos resultado_ruta
  on resultado_ruta.clave=h.clave_idempotencia and resultado_ruta.solicitud->>'pedido'=h.pedido_id::text
  and resultado_ruta.solicitud->>'version_pedido'=h.version_esperada::text
  and resultado_ruta.solicitud->>'accion'=case when h.operacion='entrega_fallida' then 'fallida' else 'entregar' end
left join operativo_privado.rutas_multi r on r.id::text=coalesce(d.resultado->>'ruta',resultado_ruta.ruta_id::text)
left join operativo_privado.ruta_multi_eventos re on re.clave=d.clave_idempotencia and re.ruta_id=r.id
  and re.solicitud->>'accion' in ('salir','incorporar')
left join operativo_privado.historial_cargas ce on ce.clave=d.clave_idempotencia
  and ce.fecha::text=d.resultado->>'fecha' and ce.solicitud->>'accion'='salir'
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
left join lateral (
  select x.pedido from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(re.resultado->'snapshot'->'pedidos')) x(pedido)
  where x.pedido->'pedido'->>'id'=h.pedido_id::text
    and x.pedido->>'version'=d.version::text
) multi on true
left join lateral (
  select x.pedido
  from jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(
    coalesce(nullif(ce.resultado->'snapshot'->'pedidos','null'::jsonb),ce.resultado->'pedidos'))) x(pedido)
  where x.pedido->>'id'=h.pedido_id::text and x.pedido->>'incluido'='true'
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

alter view operativo_privado.evidencia_intentos_09_8_1 owner to postgres;
revoke all on operativo_privado.evidencia_intentos_09_8_1 from public,anon,authenticated,service_role;

create function public.leer_evidencia_intentos_admin(p_fecha date, p_pedido_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog set timezone='UTC' set datestyle='ISO, YMD' as $$
begin
  if auth.uid() is null or not coalesce(public.es_admin(),false) then raise exception 'NO_AUTORIZADO'; end if;
  if (p_fecha is null and p_pedido_id is null) or (p_fecha is not null and not isfinite(p_fecha))
    then raise exception 'OPERACION_INVALIDA'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(e) order by e.instante,e.id)
    from operativo_privado.evidencia_intentos_09_8_1 e
    where (p_fecha is null or e.jornada=p_fecha::text) and (p_pedido_id is null or e.pedido_id=p_pedido_id)
  ),'[]'::jsonb);
end;
$$;
alter function public.leer_evidencia_intentos_admin(date,uuid) owner to postgres;
revoke all on function public.leer_evidencia_intentos_admin(date,uuid) from public,anon,authenticated,service_role;
grant execute on function public.leer_evidencia_intentos_admin(date,uuid) to authenticated;

-- Mantener el contrato de contexto del pedido y retirar la selección global
-- de salida. La jornada histórica se consulta por separado con su identidad.
do $contexto$
begin
  if not exists (
    select 1 from pg_proc where oid=to_regprocedure('public.leer_contexto_entrega_admin(uuid)')
      and proowner='postgres'::regrole and prosecdef
      and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='3b69a31577fc0d472a1606ae551427b3'
  ) then raise exception 'CONTRATO_CONTEXTO_ENTREGA_INCOMPATIBLE'; end if;
end;
$contexto$;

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
    -- La salida vigente sólo se acepta si es el último límite operativo.
    with limite as (
      select h.operacion,h.valores_nuevos
      from operativo_privado.historial_operativo h
      where h.pedido_id=p_pedido_id and h.operacion in (
        'carga_salir','ruta_multiple_salir','ruta_multiple_incorporar','carga_reabrir',
        'entrega_fallida','entrega_todo_correcto','entrega_hubo_diferencias','reprogramar_no_entregado'
      )
      order by h.version desc limit 1
    )
    select jsonb_agg(jsonb_build_object(
      'item_pedido_id',l->>'item_pedido_id','cantidad_preparada',l->'cantidad_enviada',
      'importe_linea_operativo',l->'importe_enviado'
    ) order by l->>'item_pedido_id') into salida
    from limite
    cross join lateral jsonb_array_elements(operativo_privado.arreglo_evidencia_intento(limite.valores_nuevos->'lineas_salida')) l
    where limite.operacion in ('carga_salir','ruta_multiple_salir','ruta_multiple_incorporar');
  end if;
  return jsonb_build_object('observacion',observacion,'salida',salida,'venta',venta,'salida_vinculada',true);
end;
$$;

-- Validar el cuerpo revisado de 09.6 antes de reemplazar la proyección.
do $reparto$
begin
  if not exists (
    select 1 from pg_proc where oid=to_regprocedure('public.leer_mi_reparto_promociones()')
      and proowner='postgres'::regrole and prosecdef
      and md5(replace(prosrc,chr(13)||chr(10),chr(10)))='35e03b3511b88936b4782ebd58c6feee'
  ) then raise exception 'CONTRATO_REPARTO_INCOMPATIBLE'; end if;
end;
$reparto$;

create or replace function public.leer_mi_reparto_promociones() returns jsonb
language sql stable security definer set search_path=pg_catalog as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'fecha', j.jornada->'fecha',
    'asignacion', j.jornada->'asignacion', 'estado', j.jornada->'estado', 'pedidos', pedidos.datos
  ) || case when j.jornada ? 'ruta' then jsonb_build_object('ruta',j.jornada->'ruta','nombre',j.jornada->'nombre') else '{}'::jsonb end
    order by j.pos), '[]'::jsonb)
  from jsonb_array_elements(
    case when auth.uid() is not null and public.acceso_repartidor()
      then public.leer_mi_reparto() else '[]'::jsonb end
  ) with ordinality j(jornada,pos)
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'numero', o.pedido->'numero', 'cliente', o.pedido->'cliente',
      'direccion', o.pedido->'direccion', 'telefono', o.pedido->'telefono', 'referencia', o.pedido->'referencia',
      'preparacion', o.pedido->'preparacion', 'estado', o.pedido->'estado', 'version', o.pedido->'version',
      'posicion', o.pedido->'posicion', 'productos', case when p.estado in ('entregado','entrega_fallida') then evidencia.productos else lineas.datos end, 'promociones', grupos.datos
    ) order by o.pos), '[]'::jsonb) as datos
    from jsonb_array_elements(j.jornada->'pedidos') with ordinality o(pedido,pos)
    join public.pedidos p on p.id=(o.pedido->>'id')::uuid and p.fecha_entrega=(j.jornada->>'fecha')::date
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', l->>'id', 'nombre', coalesce(l->>'nombre',l->>'id'),
        'presentacion', l->>'presentacion', 'unidad', coalesce(l->>'unidad',''),
        'solicitada', case when l->>'pedida' ~ '^[0-9]+([.][0-9]+)?$' then (l->>'pedida')::numeric end, 'enviada', case when l->>'enviada' ~ '^[0-9]+([.][0-9]+)?$' then (l->>'enviada')::numeric end,
        'entregada', case when l->>'entregada' ~ '^[0-9]+([.][0-9]+)?$' then (l->>'entregada')::numeric end,
        'referencia', case when l->>'grupo' is not null and l->>'version_promocion' is not null
          and l->>'componente' is not null then jsonb_build_object(
          'grupoId',l->>'grupo','versionId',l->>'version_promocion','componenteId',l->>'componente'
        ) end
      ) order by l->>'id'),'[]'::jsonb) as productos
      from operativo_privado.evidencia_intentos_09_8_1 e
      cross join lateral jsonb_array_elements(e.lineas) l
      where e.pedido_id=p.id and e.jornada=j.jornada->>'fecha' and e.estado=p.estado::text
        and (not (j.jornada ? 'ruta') or e.ruta=j.jornada->>'ruta')
        and e.version=(
          select max(h.version) from operativo_privado.historial_operativo h
          where h.pedido_id=p.id and h.version<=(o.pedido->>'version')::bigint
            and h.operacion in ('entrega_fallida','entrega_todo_correcto','entrega_hubo_diferencias','reprogramar_no_entregado')
        )
    ) evidencia
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id, 'nombre', i.nombre_producto_snapshot,
        'presentacion', i.nombre_presentacion_snapshot, 'unidad', i.unidad_snapshot,
        'solicitada', i.cantidad,
        'enviada', coalesce((v.linea->>'cantidad_preparada')::numeric, pi.cantidad_preparada),
        'entregada', case when p.estado='entrega_fallida' then 0 else (v.linea->>'cantidad_entregada')::numeric end,
        'referencia', case when i.pedido_promocion_id is not null then jsonb_build_object(
          'grupoId', i.pedido_promocion_id, 'versionId', i.promocion_version_id,
          'componenteId', i.promocion_componente_id
        ) end
      ) order by i.id), '[]'::jsonb) as datos
      from public.items_pedido i
      left join public.preparacion_items_pedido pi on pi.item_pedido_id=i.id and pi.pedido_id=p.id
      left join lateral (
        select linea from jsonb_array_elements(case when jsonb_typeof(p.venta_definitiva_snapshot->'productos')='array'
          then p.venta_definitiva_snapshot->'productos' else '[]'::jsonb end) s(linea)
        where linea->>'item_pedido_id'=i.id::text
        limit 1
      ) v on true
      where i.pedido_id=p.id and p.estado not in ('entregado','entrega_fallida')
    ) lineas
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'versionId', g.promocion_version_id, 'numeroVersion', v.numero,
        'nombre', v.nombre, 'unidades', g.unidades
      ) order by g.id), '[]'::jsonb) as datos
      from public.pedido_promociones g
      join public.promocion_versiones v on v.id=g.promocion_version_id
      where g.pedido_id=p.id
    ) grupos
  ) pedidos;
$$;
notify pgrst, 'reload schema';
commit;
