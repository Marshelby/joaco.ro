-- Hidro Leufú · Fase 09.6 · gxmkrerhuuzeeupjliap
-- Propuesta manual transaccional. Requiere la entrega compartida y la Fase 05.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '5s';

do $revision$
declare
  firma text;
  antes pg_proc%rowtype;
  despues pg_proc%rowtype;
  cuerpo text;
  diferencias_usa_proporcional boolean;
  definicion text;
  ancla constant text := $p$jsonb_build_object\(\s*'id',i\.id,'cantidad',i\.cantidad,'total_linea',i\.total_linea,'total_final_administrativo',i\.total_final_administrativo,$p$;
  regla_normal constant text := $p$'total_proporcional_autorizado'\s*,\s*operativo_privado\.total_proporcional_autorizado\(i\.id\)\s*,$p$;
begin
  if current_user <> 'postgres' then raise exception 'REQUIERE_POSTGRES'; end if;
  foreach firma in array array[
    'public.confirmar_entrega_todo_correcto(uuid,bigint,uuid,jsonb,jsonb)',
    'public.confirmar_entrega_hubo_diferencias(uuid,bigint,uuid,jsonb,jsonb)'
  ] loop
    select * into antes from pg_proc where oid=to_regprocedure(firma);
    if not found or antes.proowner<>'postgres'::regrole or not antes.prosecdef
      or strpos(antes.prosrc,'operativo_privado.referencia_componente_promocional(i)')=0
      or (firma like '%hubo_diferencias%' and (
        strpos(antes.prosrc,'operativo_privado.importe_componente_promocional(i,cantidad)')=0
        or antes.prosrc !~ $p$cantidad\s*>\s*pi\.cantidad_preparada$p$)) then
      raise exception 'REQUIERE_PROTECCIONES_FASE05: %',firma;
    end if;
  end loop;
  select prosrc ~ $p$operativo_privado\.importe_preparacion_ruta\(i\.id,\s*cantidad\)$p$
    into diferencias_usa_proporcional from pg_proc
    where oid=to_regprocedure('public.confirmar_entrega_hubo_diferencias(uuid,bigint,uuid,jsonb,jsonb)');
  if not exists (
    select 1 from pg_trigger
    where tgrelid=to_regclass('operativo_privado.entregas_definitivas')
      and tgname='validar_venta_promocional' and tgenabled in ('O','A')
  ) or to_regprocedure('operativo_privado.importe_componente_promocional(public.items_pedido,numeric)') is null then
    raise exception 'REQUIERE_BARRERA_VENTA_FASE05';
  end if;

  select * into antes from pg_proc where oid=to_regprocedure('public.leer_mi_reparto()');
  if not found or antes.proowner<>'postgres'::regrole or not antes.prosecdef
    or antes.prorettype<>'jsonb'::regtype or antes.proretset or antes.provolatile<>'s'
    or strpos(antes.prosrc,'public.acceso_repartidor()')=0
    or strpos(antes.prosrc,'auth.uid()')=0 then
    raise exception 'LECTURA_REPARTO_INCOMPATIBLE';
  end if;

  select * into antes from pg_proc where oid=to_regprocedure('public.operar_entrega_asignada(jsonb,text,jsonb)');
  if not found or antes.proowner<>'postgres'::regrole or not antes.prosecdef
    or antes.prorettype<>'jsonb'::regtype or antes.proretset
    or strpos(antes.prosrc,'public.acceso_repartidor()')=0
    or strpos(antes.prosrc,'public.resolver_entrega_con_observacion(')=0
    or antes.prosrc !~ $p$if p_accion='vista' then return r;$p$
    or (select count(*) from regexp_matches(antes.prosrc,ancla,'g'))<>1 then
    raise exception 'CONTRATO_VISTA_ENTREGA_ASIGNADA_INCOMPATIBLE';
  end if;

  -- Fase 05 pudo omitir este wrapper si todavía no existía.
  -- Reconocer los dos parches publicados y preservar la regla normal instalada.
  cuerpo:=antes.prosrc;
  if cuerpo ~ regla_normal and (select count(*) from regexp_matches(cuerpo,regla_normal,'g'))=1 then
    cuerpo:=regexp_replace(cuerpo,regla_normal,
      $r$'total_proporcional_autorizado',(i.pedido_promocion_id is not null or operativo_privado.total_proporcional_autorizado(i.id)),$r$);
  elsif strpos(cuerpo,'''total_proporcional_autorizado''')=0 then
    if diferencias_usa_proporcional then
      if to_regprocedure('operativo_privado.total_proporcional_autorizado(uuid)') is null then
        raise exception 'REGLA_NORMAL_PROPORCIONAL_AUSENTE';
      end if;
      cuerpo:=regexp_replace(cuerpo,ancla,
        $r$\&'total_proporcional_autorizado',(i.pedido_promocion_id is not null or operativo_privado.total_proporcional_autorizado(i.id)),$r$);
    else
      cuerpo:=regexp_replace(cuerpo,ancla,
        $r$(case when i.pedido_promocion_id is not null then jsonb_build_object('total_proporcional_autorizado',true) else '{}'::jsonb end) || \&$r$);
    end if;
  elsif cuerpo !~ $p$'total_proporcional_autorizado'\s*,\s*true$p$
    and cuerpo !~ $p$\(i\.pedido_promocion_id is not null or operativo_privado\.total_proporcional_autorizado\(i\.id\)\)$p$ then
    raise exception 'REGLA_PROPORCIONAL_INSTALADA_DESCONOCIDA';
  end if;
  if diferencias_usa_proporcional is distinct from
     (strpos(cuerpo,'operativo_privado.total_proporcional_autorizado(i.id)')>0) then
    raise exception 'REGLAS_NORMALES_DE_VISTA_Y_ENTREGA_INCOMPATIBLES';
  end if;
  cuerpo:=regexp_replace(cuerpo,ancla,
    $r$\&'pedido_promocion_id',i.pedido_promocion_id,$r$);
  definicion:=pg_get_functiondef(antes.oid);
  if length(definicion)-length(replace(definicion,antes.prosrc,''))<>length(antes.prosrc) then
    raise exception 'DEFINICION_VISTA_NO_UNICA';
  end if;
  execute replace(definicion,antes.prosrc,cuerpo);
  select * into strict despues from pg_proc where oid=antes.oid;
  if despues.prosrc is distinct from cuerpo
    or (to_jsonb(antes)-'prosrc') is distinct from (to_jsonb(despues)-'prosrc') then
    raise exception 'CONTRATO_VISTA_MODIFICADO';
  end if;
end;
$revision$;

-- El historial del fallo es inmutable. Adjuntar la evidencia al insertar el
-- intento deja iguales la solicitud, el comprobante y la lógica de reintentos.
create function operativo_privado.congelar_lineas_intento_promocional()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if exists(select 1 from public.pedido_promociones where pedido_id=new.pedido_id) then
    new.valores_nuevos := new.valores_nuevos || jsonb_build_object(
      'lineas_intento', (
        select jsonb_agg(operativo_privado.referencia_componente_promocional(i) || jsonb_build_object(
          'item_pedido_id', i.id,
          'cantidad_pedida', i.cantidad,
          'cantidad_enviada', pi.cantidad_preparada,
          'cantidad_entregada', 0,
          'importe_pactado', i.total_linea,
          'importe_enviado', pi.importe_linea_operativo
        ) order by i.id)
        from public.items_pedido i
        left join public.preparacion_items_pedido pi on pi.item_pedido_id=i.id and pi.pedido_id=i.pedido_id
        where i.pedido_id=new.pedido_id
      )
    );
  end if;
  return new;
end;
$$;
alter function operativo_privado.congelar_lineas_intento_promocional() owner to postgres;
revoke all on function operativo_privado.congelar_lineas_intento_promocional() from public,anon,authenticated,service_role;
create trigger congelar_lineas_intento_promocional
before insert on operativo_privado.historial_operativo for each row
when (new.operacion='entrega_fallida')
execute function operativo_privado.congelar_lineas_intento_promocional();

-- La RPC vigente determina las jornadas, pedidos y orden. Esta proyección
-- toma los IDs únicamente de ese resultado, en la misma lectura, sin entradas.
create function public.leer_mi_reparto_promociones() returns jsonb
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
      'posicion', o.pedido->'posicion', 'productos', lineas.datos, 'promociones', grupos.datos
    ) order by o.pos), '[]'::jsonb) as datos
    from jsonb_array_elements(j.jornada->'pedidos') with ordinality o(pedido,pos)
    join public.pedidos p on p.id=(o.pedido->>'id')::uuid and p.fecha_entrega=(j.jornada->>'fecha')::date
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
      where i.pedido_id=p.id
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
alter function public.leer_mi_reparto_promociones() owner to postgres;
revoke all on function public.leer_mi_reparto_promociones() from public,anon,authenticated,service_role;
grant execute on function public.leer_mi_reparto_promociones() to authenticated;
notify pgrst,'reload schema';
commit;
