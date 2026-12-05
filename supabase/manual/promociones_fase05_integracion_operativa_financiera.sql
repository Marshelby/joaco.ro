-- Hidro Leufú · Fase 05/14 · gxmkrerhuuzeeupjliap
-- Ejecutar como postgres en el SQL Editor del proyecto indicado, después de
-- las fases 03 y 04 y de la confirmación única de preparación. Sin backfill.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '5s';

do $requisitos$
declare
  requisito record;
  instalada pg_proc%rowtype;
begin
  if current_user <> 'postgres' then raise exception 'REQUIERE_POSTGRES'; end if;
  perform pg_advisory_xact_lock(42702, 20261108);
  if to_regclass('public.pedido_promociones') is null
    or to_regprocedure('operativo_privado.promocion_expandir_packs(uuid,numeric)') is null then
    raise exception 'REQUIERE_PROMOCIONES_FASES_03_Y_04';
  end if;
  lock table public.pedidos, public.items_pedido, public.preparacion_items_pedido,
    public.pedido_promociones in share row exclusive mode;
  if exists (select 1 from public.pedido_promociones) then
    raise exception 'PROMOCIONES_YA_ASIGNADAS_REQUIEREN_REVISION_PREVIA';
  end if;
  if exists (
    select 1 from pg_index idx
    where idx.indrelid='public.items_pedido'::regclass and idx.indisunique
      and pg_get_indexdef(idx.indexrelid) ~ '\m(producto_id|presentacion_producto_id)\M'
  ) then raise exception 'UNICIDAD_DE_CATALOGO_INCOMPATIBLE_CON_PEDIDOS_MIXTOS'; end if;

  for requisito in select * from (values
    ('public.items_pedido','promocion_proteger_alta_linea'),
    ('public.pedido_promociones','promocion_proteger_grupo_pedido'),
    ('operativo_privado.entregas_definitivas','entrega_exige_cobro'),
    ('public.items_pedido','promocion_proteger_cambio_linea'),
    ('public.items_pedido','promocion_proteger_baja_linea'),
    ('public.items_pedido','promocion_conciliar_alta_cambio_linea'),
    ('public.pedido_promociones','promocion_conciliar_grupo_pedido'),
    ('public.items_pedido','validar_total_linea_pedido_antes_de_guardar'),
    ('public.pedidos','proteger_venta_definitiva'),
    ('public.pedidos','proteger_entrega_fallida'),
    ('public.pedidos','otorgar_beneficio_pedido_entregado_despues_de_actualizar'),
    ('public.aplicaciones_pago','validar_aplicacion_pago_antes_de_guardar'),
    ('public.correcciones_venta_entregada','correcciones_venta_inmutables')
  ) as r(tabla, disparador) loop
    if not exists(select 1 from pg_trigger t where t.tgrelid=to_regclass(requisito.tabla)
      and t.tgname=requisito.disparador and t.tgenabled in ('O','A')) then
      raise exception 'TRIGGER_REQUERIDO: %.%',requisito.tabla,requisito.disparador;
    end if;
  end loop;

  for requisito in select * from (values
    ('public.confirmar_producto_preparado(uuid,numeric,bigint,bigint,uuid,text)', 'importe_preparacion_ruta'),
    ('public.confirmar_preparacion_ruta(jsonb)', 'importe_preparacion_ruta'),
    ('public.guardar_avance_producto_preparado(uuid,numeric,bigint,uuid)', 'completar_operacion'),
    ('public.cerrar_preparacion_autorizada(uuid,bigint,uuid,text,boolean)', 'PARCIAL_NO_AUTORIZADO'),
    ('public.resolver_pedido_sin_stock(uuid,bigint,uuid,text,boolean)', 'SIN_STOCK_NO_CONFIRMADO'),
    ('public.registrar_entrega_fallida(uuid,bigint,uuid,text,text)', 'entrega_fallida')
  ) as r(firma, ancla) loop
    select * into instalada from pg_proc where oid=to_regprocedure(requisito.firma);
    if not found or instalada.proowner<>'postgres'::regrole or not instalada.prosecdef
      or strpos(instalada.prosrc,requisito.ancla)=0 then
      raise exception 'CONTRATO_OPERATIVO_INCOMPATIBLE: %',requisito.firma;
    end if;
  end loop;
end;
$requisitos$;

-- El mismo cociente entero que el total administrativo proporcional autorizado.
-- Milésimas enteras, empate hacia arriba, con multiplicación en numeric.
create function operativo_privado.importe_componente_promocional(
  p_item public.items_pedido, p_cantidad numeric
) returns bigint language sql immutable strict set search_path=pg_catalog as $$
  select case when (p_item).pedido_promocion_id is not null
    and (p_item).total_linea between 0 and 9007199254740991
    and (p_item).cantidad between 0.001 and 999999999.999
    and p_cantidad between 0 and (p_item).cantidad
    and p_cantidad=trunc(p_cantidad,3)
    and (p_cantidad=trunc(p_cantidad) or (p_item).modo_cantidad_snapshot='kg_fraccionable')
  then div(2*trunc(p_cantidad*1000)*(p_item).total_linea+trunc((p_item).cantidad*1000),
           2*trunc((p_item).cantidad*1000))::bigint end;
$$;

create function operativo_privado.referencia_componente_promocional(p_item public.items_pedido)
returns jsonb language sql immutable strict set search_path=pg_catalog as $$
  select case when (p_item).pedido_promocion_id is null then '{}'::jsonb else
    jsonb_build_object('pedido_promocion_id',(p_item).pedido_promocion_id,
      'promocion_version_id',(p_item).promocion_version_id,
      'promocion_componente_id',(p_item).promocion_componente_id,
      'promocion_total_original_clp',(p_item).promocion_total_original_clp,
      'promocion_total_pactado_clp',(p_item).total_linea) end;
$$;

revoke all on function operativo_privado.importe_componente_promocional(public.items_pedido,numeric),
  operativo_privado.referencia_componente_promocional(public.items_pedido)
  from public,anon,authenticated,service_role;

-- Validar cada ancla y conservar el OID, configuración, permisos y resto del
-- cuerpo instalado. Una variante desconocida aborta la transacción completa.
do $parches$
declare
  cambio record;
  antes pg_proc%rowtype;
  despues pg_proc%rowtype;
  cuerpo text;
  definicion text;
  funciones oid[]:=array[]::oid[];
  cuerpos text[]:=array[]::text[];
  cuerpos_originales text[]:=array[]::text[];
  posicion integer;
  regla_entrega constant text := $rama$if i.pedido_promocion_id is not null then
     definitivo:=operativo_privado.importe_componente_promocional(i,cantidad);
     if definitivo is null or cantidad>pi.cantidad_preparada then
       raise exception 'CANTIDAD_PROMOCIONAL_NO_AUTORIZADA';
     end if;
     regla:='total_promocional_proporcional';
   elsif $rama$;
  regla_correccion constant text := $rama$if i.pedido_promocion_id is not null then
   importe:=operativo_privado.importe_componente_promocional(i,cantidad);
   if importe is null or cantidad>pi.cantidad_preparada then
     raise exception 'CANTIDAD_PROMOCIONAL_NO_AUTORIZADA';
   end if;
   regla:='total_promocional_proporcional';
 elsif $rama$;
begin
  for cambio in select firma, array_agg(patron order by paso) as patrones,
      array_agg(reemplazo order by paso) as reemplazos
    from (values
      ('operativo_privado.importe_preparacion_ruta(uuid,numeric)',1,
        $p$^(\s*select\s+)$p$,
        $r$\1case when i.pedido_promocion_id is not null
          then operativo_privado.importe_componente_promocional(i,p_cantidad) else $r$),
      ('operativo_privado.importe_preparacion_ruta(uuid,numeric)',2,
        $p$(\s+from public\.items_pedido i(?:\s+cross join lateral|\s+where i\.id=p_item))$p$,
        $r$ end\1$r$),
      ('public.confirmar_entrega_hubo_diferencias(uuid,bigint,uuid,jsonb,jsonb)',1,
        $p$\mif (cantidad\s*=\s*0 then\s+definitivo\s*:=\s*0)$p$,
        regla_entrega||$r$\1$r$),
      ('public.confirmar_entrega_hubo_diferencias(uuid,bigint,uuid,jsonb,jsonb)',2,
        $p$jsonb_build_object\(\s*'item_pedido_id',\s*i\.id,$p$,
        $r$operativo_privado.referencia_componente_promocional(i) || \&$r$),
      ('public.confirmar_entrega_todo_correcto(uuid,bigint,uuid,jsonb,jsonb)',1,
        $p$jsonb_build_object\(\s*'item_pedido_id',\s*i\.id,$p$,
        $r$operativo_privado.referencia_componente_promocional(i) || \&$r$),
      ('public.corregir_venta_entregada_administrativo(uuid,bigint,uuid,jsonb,text)',1,
        $p$\mif (cantidad\s*=\s*0 then\s+importe\s*:=\s*0)$p$,
        regla_correccion||$r$\1$r$),
      ('public.corregir_venta_entregada_administrativo(uuid,bigint,uuid,jsonb,text)',2,
        $p$\mdiferencia:=total::bigint-\(anterior->>'total'\)::bigint;$p$,
        $r$if exists(select 1 from public.pedido_promociones g where g.pedido_id=p.id)
          then
          if (subtotal>15000) is distinct from ((anterior->>'subtotal')::bigint>15000) then
            raise exception 'CORRECCION_PROMOCIONAL_CAMBIA_ELEGIBILIDAD_BENEFICIO';
          end if;
          if not exists(select 1 from jsonb_array_elements(lineas) j(linea)
            where (j.linea->>'cantidad_entregada')::numeric>0) then
            raise exception 'CORRECCION_PROMOCIONAL_SIN_ENTREGA_FISICA';
          end if;
        end if;
        \&$r$),
      ('public.procesar_beneficio_pedido_entregado(uuid)',1,
        $p$coalesce\(p\.subtotal_final, p\.subtotal\)$p$,
        $r$case when exists (select 1 from public.pedido_promociones g where g.pedido_id=p.id)
          then case when p.estado='entregado' and p.venta_reconocida_en is not null
            then (p.venta_definitiva_snapshot->>'subtotal')::bigint end
          else \& end$r$),
      ('public.operar_entrega_asignada(jsonb,text,jsonb)',1,
        $p$jsonb_build_object\(\s*'id',i\.id,'cantidad',i\.cantidad,'total_linea',i\.total_linea,'total_final_administrativo',i\.total_final_administrativo,$p$,
        $r$(case when i.pedido_promocion_id is not null
          then jsonb_build_object('total_proporcional_autorizado',true)
          else '{}'::jsonb end) || \&$r$)
    ) as r(firma,paso,patron,reemplazo) group by firma
  loop
    select * into antes from pg_proc where oid=to_regprocedure(cambio.firma);
    if not found and cambio.firma='public.operar_entrega_asignada(jsonb,text,jsonb)' then continue; end if;
    if not found or antes.proowner<>'postgres'::regrole or not antes.prosecdef
      or antes.prokind<>'f' or antes.proretset
      or (cambio.firma='public.procesar_beneficio_pedido_entregado(uuid)'
        and antes.prosrc !~ $p$v_monto_elegible\s*<=\s*15000\s+then$p$) then
      raise exception 'FUNCION_INCOMPATIBLE: %',cambio.firma;
    end if;
    cuerpo:=antes.prosrc;
    if cambio.firma='public.operar_entrega_asignada(jsonb,text,jsonb)'
      and cuerpo ~ $p$'total_proporcional_autorizado'\s*,\s*operativo_privado\.total_proporcional_autorizado\(i\.id\)\s*,$p$ then
      cambio.patrones:=array[$p$operativo_privado\.total_proporcional_autorizado\(i\.id\)$p$];
      cambio.reemplazos:=array[$r$(i.pedido_promocion_id is not null or \&)$r$];
    end if;
    for paso in 1..cardinality(cambio.patrones) loop
      if (select count(*) from regexp_matches(cuerpo,cambio.patrones[paso],'g'))<>1 then
        raise exception 'FRAGMENTO_INSTALADO_NO_UNICO: % (%)',cambio.firma,paso;
      end if;
      cuerpo:=regexp_replace(cuerpo,cambio.patrones[paso],cambio.reemplazos[paso]);
    end loop;
    if cambio.firma in (
      'public.confirmar_entrega_hubo_diferencias(uuid,bigint,uuid,jsonb,jsonb)',
      'public.corregir_venta_entregada_administrativo(uuid,bigint,uuid,jsonb,text)'
    ) then
      -- Evitar colisión del alias de validación con la variable PL/pgSQL i.
      cuerpo:=regexp_replace(cuerpo,
        $p$from public\.items_pedido\s+(?:as\s+)?i\s+where i\.pedido_id\s*=\s*p\.id and i\.id\s*=\s*\(x->>'item_pedido_id'\)::uuid$p$,
        $r$from public.items_pedido item_validacion where item_validacion.pedido_id=p.id
          and item_validacion.id=(x->>'item_pedido_id')::uuid$r$);
    end if;
    funciones:=array_append(funciones,antes.oid);
    cuerpos:=array_append(cuerpos,cuerpo);
    cuerpos_originales:=array_append(cuerpos_originales,antes.prosrc);
  end loop;

  for posicion in 1..cardinality(funciones) loop
    select * into strict antes from pg_proc where oid=funciones[posicion];
    if antes.prosrc is distinct from cuerpos_originales[posicion] then
      raise exception 'DEFINICION_CAMBIO_DURANTE_INSTALACION: %',antes.oid::regprocedure;
    end if;
    cuerpo:=cuerpos[posicion];
    definicion:=pg_get_functiondef(antes.oid);
    if length(definicion)-length(replace(definicion,antes.prosrc,''))<>length(antes.prosrc) then
      raise exception 'CUERPO_NO_UNICO_EN_DEFINICION: %',antes.oid::regprocedure;
    end if;
    execute replace(definicion,antes.prosrc,cuerpo);
    select * into strict despues from pg_proc where oid=antes.oid;
    if despues.prosrc is distinct from cuerpo
      or (to_jsonb(antes)-'prosrc') is distinct from (to_jsonb(despues)-'prosrc') then
      raise exception 'CONTRATO_MODIFICADO: %',antes.oid::regprocedure;
    end if;
  end loop;
end;
$parches$;

create function operativo_privado.validar_preparacion_promocional()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare
  item public.items_pedido%rowtype;
  importe bigint;
begin
  select * into item from public.items_pedido where id=new.item_pedido_id;
  if item.pedido_promocion_id is null then return new; end if;
  importe:=operativo_privado.importe_componente_promocional(item,new.cantidad_preparada);
  if new.pedido_id is distinct from item.pedido_id or importe is null
    or new.importe_linea_operativo is distinct from
      (case when new.confirmado_explicito then importe end) then
    raise exception 'PREPARACION_PROMOCIONAL_NO_AUTORIZADA';
  end if;
  return new;
end;
$$;

create trigger validar_preparacion_promocional
before insert or update on public.preparacion_items_pedido
for each row execute function operativo_privado.validar_preparacion_promocional();

create function operativo_privado.exigir_regimen_grupo_promocional()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if not exists(select 1 from public.pedidos p where p.id=new.pedido_id and p.regimen_contable='entrega_v1') then
    raise exception 'REGIMEN_PROMOCIONAL_NO_COMPATIBLE';
  end if;
  return new;
end;
$$;

-- AFTER deja intacto el control de identidad, propietario y lock de Fase 03.
create trigger exigir_regimen_grupo_promocional
after insert on public.pedido_promociones
for each row execute function operativo_privado.exigir_regimen_grupo_promocional();

-- La Fase 03 ya concilia componentes con cada grupo y congela sus datos
-- después de recibido. Aquí se concilia el encabezado antes de operar.
create function operativo_privado.validar_pedido_promocional_operativo()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare
  subtotal_pactado numeric;
  subtotal_efectivo numeric;
begin
  if not exists (select 1 from public.pedido_promociones g where g.pedido_id=new.id) then
    return new;
  end if;
  if new.regimen_contable is distinct from 'entrega_v1' then
    raise exception 'REGIMEN_PROMOCIONAL_NO_COMPATIBLE';
  end if;
  if old.estado<>'recibido' and
    row(new.subtotal,new.total,new.costo_entrega,new.descuento) is distinct from
    row(old.subtotal,old.total,old.costo_entrega,old.descuento) then
    raise exception 'TERMINOS_PROMOCIONALES_CONGELADOS';
  end if;
  if new.estado='recibido' then return new; end if;
  select sum(i.total_linea::numeric) into subtotal_pactado
  from public.items_pedido i where i.pedido_id=new.id;
  if new.subtotal is distinct from subtotal_pactado
    or new.total is distinct from (subtotal_pactado+new.costo_entrega-new.descuento)
    or new.total not between 0 and 9007199254740991 then
    raise exception 'TOTAL_PACTADO_PROMOCIONAL_INCONSISTENTE';
  end if;
  if new.estado='listo_despacho' and old.estado is distinct from new.estado then
    select sum(pi.importe_linea_operativo::numeric) into subtotal_efectivo
    from public.items_pedido i
    join public.preparacion_items_pedido pi on pi.item_pedido_id=i.id and pi.pedido_id=i.pedido_id
    where i.pedido_id=new.id;
    if new.total_operativo_preparacion is distinct from subtotal_efectivo+new.costo_entrega-new.descuento then
      raise exception 'TOTAL_PREPARADO_PROMOCIONAL_INCONSISTENTE';
    end if;
  end if;
  return new;
end;
$$;

create trigger validar_pedido_promocional_operativo
before update of estado, subtotal, total, costo_entrega, descuento on public.pedidos
for each row execute function operativo_privado.validar_pedido_promocional_operativo();

-- Barrera de reconocimiento. También cubre variantes de entrega que consumen
-- directamente la preparación. El registro definitivo existente sigue siendo
-- inmutable y conciliado con cobros e historial por sus propios triggers.
create function operativo_privado.validar_venta_promocional()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare
  pedido public.pedidos%rowtype;
  subtotal numeric;
begin
  if not exists (select 1 from public.pedido_promociones g where g.pedido_id=new.pedido_id) then
    return new;
  end if;
  select * into strict pedido from public.pedidos where id=new.pedido_id;
  if pedido.regimen_contable is distinct from 'entrega_v1'
    or jsonb_typeof(new.snapshot->'productos') is distinct from 'array' then
    raise exception 'VENTA_PROMOCIONAL_INCONSISTENTE';
  end if;
  if exists (
    select 1 from public.items_pedido i
    left join public.preparacion_items_pedido pi on pi.item_pedido_id=i.id and pi.pedido_id=i.pedido_id
    left join lateral (
      select count(*) as coincidencias, jsonb_agg(j.linea)->0 as linea
      from jsonb_array_elements(new.snapshot->'productos') j(linea)
      where j.linea->>'item_pedido_id'=i.id::text
    ) d on true
    where i.pedido_id=new.pedido_id and i.pedido_promocion_id is not null
    and (d.coincidencias<>1 or not coalesce(pi.confirmado_explicito,false)
      or not (d.linea @> operativo_privado.referencia_componente_promocional(i))
      or jsonb_typeof(d.linea->'cantidad_entregada') is distinct from 'number'
      or (d.linea->>'cantidad_pedida')::numeric is distinct from i.cantidad
      or (d.linea->>'cantidad_preparada')::numeric is distinct from pi.cantidad_preparada
      or (d.linea->>'cantidad_entregada')::numeric>pi.cantidad_preparada
      or operativo_privado.importe_componente_promocional(i,(d.linea->>'cantidad_entregada')::numeric) is null
      or jsonb_typeof(d.linea->'importe_definitivo') is distinct from 'number'
      or (d.linea->>'importe_definitivo')::numeric is distinct from
        operativo_privado.importe_componente_promocional(i,(d.linea->>'cantidad_entregada')::numeric))
  ) then raise exception 'LINEA_DE_VENTA_PROMOCIONAL_INCONSISTENTE'; end if;

  if not exists (
    select 1 from jsonb_array_elements(new.snapshot->'productos') j(linea)
    where (j.linea->>'cantidad_entregada')::numeric>0
  ) then raise exception 'PEDIDO_PROMOCIONAL_SIN_ENTREGA_FISICA'; end if;
  select sum((j.linea->>'importe_definitivo')::numeric) into subtotal
  from jsonb_array_elements(new.snapshot->'productos') j(linea);
  if (new.snapshot->>'subtotal')::numeric is distinct from subtotal
    or (new.snapshot->>'costo_entrega')::bigint is distinct from pedido.costo_entrega
    or (new.snapshot->>'descuento')::bigint is distinct from pedido.descuento
    or (new.snapshot->>'total')::numeric is distinct from subtotal+pedido.costo_entrega-pedido.descuento then
    raise exception 'TOTAL_DE_VENTA_PROMOCIONAL_INCONSISTENTE';
  end if;
  return new;
end;
$$;

create trigger validar_venta_promocional
before insert on operativo_privado.entregas_definitivas
for each row execute function operativo_privado.validar_venta_promocional();

revoke all on function operativo_privado.validar_preparacion_promocional(),
  operativo_privado.exigir_regimen_grupo_promocional(),
  operativo_privado.validar_pedido_promocional_operativo(),
  operativo_privado.validar_venta_promocional()
  from public,anon,authenticated,service_role;

commit;
