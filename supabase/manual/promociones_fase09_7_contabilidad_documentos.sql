-- Fase 09.7. Revisión y ejecución manual en gxmkrerhuuzeeupjliap.
-- Conserva contratos v2/v3, costos y permisos. Agrega cantidad_entregada al JSON.
begin;
do $instalar$
declare
  lector pg_catalog.pg_proc%rowtype;
  definicion text;
  cuerpo text;
begin
  if current_user <> 'postgres' then raise exception 'INSTALAR_COMO_POSTGRES'; end if;
  select * into lector from pg_catalog.pg_proc
  where oid=to_regprocedure('public.leer_compras_productos_dia_v2(date)');
  if not found or lector.proowner<>'postgres'::regrole or not lector.prosecdef then
    raise exception 'LECTOR_COMPRAS_INCOMPATIBLE';
  end if;
  if btrim(lector.prosrc)<>btrim($verificado$
declare resultado jsonb;
begin
 if auth.uid() is null or not coalesce(public.es_admin(),false) then raise exception 'NO_AUTORIZADO'; end if;
 if p_fecha is null or not isfinite(p_fecha) then raise exception 'FECHA_INVALIDA'; end if;
 -- Una sentencia: demanda, compras, ventas y correcciones comparten snapshot.
 with demanda as (
 select r.*, jsonb_build_array(r.identidad,r.modo) as firma
 from compras_dia_privado.requerimientos r where fecha=p_fecha
 ), claves as (
 select clave from demanda union select clave from compras_dia_privado.compras where fecha=p_fecha
 ), ventas as (
 select md5(l.grupo::text) as clave,sum(i.total_linea) as proyectada,
 sum(case when p.venta_reconocida_en is not null then (x.linea->>'importe_definitivo')::numeric end) as reconocida,
 count(*) filter(where p.venta_reconocida_en is not null and x.linea is null) as sin_desglose
 from compras_dia_privado.lineas l join public.items_pedido i on i.id=l.id
 join public.pedidos p on p.id=l.pedido_id
 left join lateral (
 select z as linea from jsonb_array_elements(coalesce(
 (select c.nuevos from public.correcciones_venta_entregada c where c.pedido_id=p.id order by c.version desc limit 1),
 p.venta_definitiva_snapshot)->'productos') z where z->>'item_pedido_id'=i.id::text
 ) x on true where l.fecha=p_fecha group by md5(l.grupo::text)
 ), filas as (
 select k.clave,r.identidad,r.producto,r.presentacion,r.unidad,coalesce(r.modo,'sin_verificar') as modo,
 coalesce(r.requerida,0) as requerida,r.revision,
 coalesce(c.compras,'[]'::jsonb) as compras,coalesce(c.total,0) as comprada,
 coalesce(c.valida,0) as valida,c.costo,c.promedio,
 coalesce(c.ajuste,false) or r.clave is null or coalesce(c.total,0)>coalesce(r.requerida,0) as requiere_ajuste,
 coalesce(v.proyectada,0) as venta, v.reconocida,coalesce(v.sin_desglose,0) as sin_desglose
 from claves k left join demanda r using(clave) left join ventas v using(clave)
 left join lateral (
 select jsonb_agg(to_jsonb(c) order by c.actualizado_en,c.id) as compras,
 sum(c.cantidad_asignada) as total,
 sum(case when c.identidad=r.firma and r.modo<>'sin_verificar' then c.cantidad_asignada else 0 end) as valida,
 sum(c.cantidad_asignada*c.precio_compra) as costo,
 sum(c.cantidad_asignada*c.precio_compra)/nullif(sum(c.cantidad_asignada),0) as promedio,
 bool_or(c.cantidad_asignada>0 and (c.revision_demanda is distinct from r.revision or c.identidad is distinct from r.firma)) as ajuste
 from compras_dia_privado.compras c where c.fecha=p_fecha and c.clave=k.clave
 ) c on true
 ) select coalesce(jsonb_agg(jsonb_build_object(
 'clave',clave,'clave_operativa',(identidad->>0)||'|'||(identidad->>1)||'|'||(identidad->>2),
 'producto',coalesce(producto,compras->0->>'producto_snapshot','Compra histórica sin demanda actual'),
 'presentacion',coalesce(presentacion,compras->0->>'presentacion_snapshot'),'unidad',coalesce(unidad,compras->0->'identidad'->0->>2,''),'modo',modo,'requerida',requerida,
 'revision',coalesce(revision,md5('sin demanda')),'asignada',case when valida=comprada then least(valida,requerida) else 0 end,
 'precio',case when valida=comprada then promedio end,'version',1,'actualizado',null,
 'requiere_ajuste',requiere_ajuste,'compras',compras,'comprada',comprada,'costo_total',costo,
 'venta',venta,'venta_reconocida',reconocida,'sin_desglose',sin_desglose
 ) order by producto,presentacion,clave),'[]'::jsonb) into resultado from filas;
 return jsonb_build_object('contrato',2,'productos',resultado);
end $verificado$) then
    raise exception 'DEFINICION_COMPRAS_NO_VERIFICADA';
  end if;
  cuerpo:=lector.prosrc;
  cuerpo:=replace(cuerpo,$ancla$ select md5(l.grupo::text) as clave,sum(i.total_linea) as proyectada,
 sum(case when p.venta_reconocida_en is not null then (x.linea->>'importe_definitivo')::numeric end) as reconocida,
 count(*) filter(where p.venta_reconocida_en is not null and x.linea is null) as sin_desglose
 from compras_dia_privado.lineas l join public.items_pedido i on i.id=l.id
 join public.pedidos p on p.id=l.pedido_id
 left join lateral (
 select z as linea from jsonb_array_elements(coalesce(
 (select c.nuevos from public.correcciones_venta_entregada c where c.pedido_id=p.id order by c.version desc limit 1),
 p.venta_definitiva_snapshot)->'productos') z where z->>'item_pedido_id'=i.id::text
 ) x on true where l.fecha=p_fecha group by md5(l.grupo::text)$ancla$,$nuevo$ select md5(l.grupo::text) as clave, sum(i.total_linea) as proyectada,
 sum(x.importe) as reconocida, sum(x.cantidad) as entregada,
 count(*) filter(where p.estado='entregado' and x.importe is null) as sin_desglose
 from compras_dia_privado.lineas l join public.items_pedido i on i.id=l.id
 join public.pedidos p on p.id=l.pedido_id
 left join operativo_privado.entregas_definitivas e on e.pedido_id=p.id
   and e.snapshot=p.venta_definitiva_snapshot and e.instante=p.venta_reconocida_en
 left join lateral (
 select c.version, c.nuevos, c.operacion_original=e.clave and c.version_original=e.version
   and c.version>e.version and c.cliente_id=p.cliente_id as vinculada
 from public.correcciones_venta_entregada c where c.pedido_id=p.id order by c.version desc limit 1
 ) c on true
 cross join lateral (select (case when c.version is null then e.snapshot
   when c.vinculada then c.nuevos end)->'productos' as productos) v
 left join lateral (
 select sum(d.importe) as importe, sum(d.cantidad) as cantidad
 from jsonb_array_elements(case when jsonb_typeof(v.productos)='array' then v.productos else '[]'::jsonb end) z(linea)
 cross join lateral (select
 case when jsonb_typeof(z.linea->'importe_definitivo')='number' then (z.linea->>'importe_definitivo')::numeric end as importe,
 case when jsonb_typeof(z.linea->'cantidad_entregada')='number' then (z.linea->>'cantidad_entregada')::numeric end as cantidad
 ) d
 where z.linea->>'item_pedido_id'=i.id::text
 having count(*)=1 and bool_and(d.importe between 0 and 9007199254740991 and d.importe=trunc(d.importe)
   and d.cantidad between 0 and 999999999.999 and d.cantidad=trunc(d.cantidad,3)
   and (d.cantidad>0 or d.importe=0))
 ) x on p.estado='entregado' and p.venta_reconocida_en is not null and e.pedido_id is not null
 where l.fecha=p_fecha group by md5(l.grupo::text)$nuevo$);
  cuerpo:=replace(cuerpo,$ancla$v.reconocida,coalesce(v.sin_desglose,0)$ancla$,$nuevo$v.reconocida,v.entregada,coalesce(v.sin_desglose,0)$nuevo$);
  cuerpo:=replace(cuerpo,$ancla$'venta_reconocida',reconocida,'sin_desglose'$ancla$,$nuevo$'venta_reconocida',reconocida,'cantidad_entregada',entregada,'sin_desglose'$nuevo$);
  definicion:=pg_get_functiondef(lector.oid);
  if strpos(definicion,lector.prosrc)=0 or cuerpo=lector.prosrc then
    raise exception 'NO_SE_PUDO_REEMPLAZAR_LECTOR_COMPRAS';
  end if;
  execute replace(definicion,lector.prosrc,cuerpo);
end;
$instalar$;
commit;
