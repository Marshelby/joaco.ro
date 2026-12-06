with tablas as (
  select to_regclass('public.' || nombre) as oid
  from unnest(array[
    'pedidos', 'items_pedido', 'pedido_promociones',
    'promociones', 'promocion_versiones', 'promocion_componentes',
    'creaciones_pedidos_administrativas',
    'auditoria_precios_pedido_administrativo', 'historial_estados_pedido',
    'clientes', 'direcciones_cliente', 'zonas_entrega', 'dias_entrega',
    'productos', 'presentaciones_producto', 'categorias',
    'preparacion_items_pedido'
  ]) as t(nombre)
), firmas as (
  select firma, to_regprocedure(firma) as oid
  from unnest(array[
    'public.crear_pedido_administrativo(uuid,jsonb)',
    'auth.uid()',
    'public.es_admin()',
    'public.es_presentacion_kg_fraccionable(text,numeric,text)',
    'public.es_cantidad_pedido_valida(text,numeric,text,numeric)',
    'public.fecha_entrega_disponible(date,timestamptz)',
    'public.publicar_promocion_admin(jsonb,uuid,bigint,uuid,text)',
    'public.cambiar_estado_promocion_admin(uuid,bigint,uuid,boolean)',
    'operativo_privado.promocion_exigir_admin()',
    'operativo_privado.promocion_exigir_pedido_editable(uuid)',
    'public.promocion_exigir_pedido_editable(uuid)',
    'operativo_privado.promocion_expandir_packs(uuid,numeric)',
    'operativo_privado.promocion_resumen_precio(numeric,numeric)',
    'operativo_privado.importe_componente_promocional(public.items_pedido,numeric)',
    'operativo_privado.importe_preparacion_ruta(uuid,numeric)'
  ]) as f(firma)
  where firma <> 'operativo_privado.promocion_exigir_pedido_editable(uuid)'
), rutinas as (
  select firma, oid from firmas
  union
  select t.tgfoid::regprocedure::text, t.tgfoid
  from pg_trigger t
  where t.tgrelid in (select oid from tablas) and not t.tgisinternal
  union
  select p.oid::regprocedure::text, p.oid
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f'
    and p.proname in ('guardar_producto_administrativo', 'guardar_producto_admin')
)
select r.firma,
       pg_get_userbyid(p.proowner) as propietario,
       p.proacl as acl_funcion,
       n.nspacl as acl_esquema,
       p.prosecdef as security_definer,
       p.proconfig as configuracion,
       pg_get_functiondef(p.oid) as definicion,
       coalesce((
         select jsonb_agg(jsonb_build_object(
           'tipo', d.deptype,
           'objeto', pg_describe_object(d.refclassid, d.refobjid, d.refobjsubid)
         ))
         from pg_depend d
         where d.classid = 'pg_proc'::regclass and d.objid = p.oid
       ), '[]'::jsonb) as dependencias
from rutinas r
left join pg_proc p on p.oid = r.oid
left join pg_namespace n on n.oid = p.pronamespace
order by r.firma;
