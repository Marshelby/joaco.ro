-- FASE 03/14 · Diagnóstico de catálogo, exclusivamente de lectura.
-- Abrir el SQL Editor del proyecto gxmkrerhuuzeeupjliap y revisar los resultados.
-- La referencia del proyecto se confirmó por separado mediante MCP.
begin transaction read only;
set local search_path = pg_catalog;

select current_database() as base, current_user as rol,
       current_setting('server_version') as version_postgres;

-- Confirmar ausencia de objetos de fase 03 y cotejar columnas, tipos y ACL.
select n.nspname as esquema, c.relname as tabla, c.relrowsecurity as rls,
       c.relforcerowsecurity as rls_forzada, pg_get_userbyid(c.relowner) as propietario,
       c.relacl as permisos_tabla, a.attname as columna,
       format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull as obligatoria,
       a.attgenerated as generada, a.attacl as permisos_columna,
       pg_get_expr(d.adbin, d.adrelid) as expresion
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
where n.nspname = 'public' and c.relname in (
  'pedidos', 'items_pedido', 'productos', 'presentaciones_producto', 'clientes',
  'historial_estados_pedido', 'preparacion_items_pedido',
  'promociones', 'promocion_versiones', 'promocion_componentes', 'pedido_promociones'
)
order by c.relname, a.attnum;

select conrelid::regclass as tabla, conname, convalidated, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid in ('public.pedidos'::regclass, 'public.items_pedido'::regclass,
  'public.productos'::regclass, 'public.presentaciones_producto'::regclass)
   or confrelid = 'public.items_pedido'::regclass
order by 1, 2;

select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public' and tablename in (
  'items_pedido', 'pedidos', 'presentaciones_producto', 'historial_estados_pedido'
)
order by 1, 2;

select tablename, policyname, roles, cmd, qual, with_check from pg_policies
where schemaname = 'public' and tablename in ('pedidos', 'items_pedido', 'clientes', 'presentaciones_producto')
order by 1, 2;

-- Confirmar en especial el override exacto del total y las protecciones de ruta y TRUNCATE.
select tgrelid::regclass as tabla, tgname, tgenabled,
       pg_get_triggerdef(oid) as trigger, pg_get_functiondef(tgfoid) as funcion
from pg_trigger
where not tgisinternal and tgrelid in (
  'public.pedidos'::regclass, 'public.items_pedido'::regclass,
  'public.productos'::regclass, 'public.presentaciones_producto'::regclass,
  'public.historial_estados_pedido'::regclass, 'public.preparacion_items_pedido'::regclass
)
order by 1, 2;

-- Permisos efectivos, incluidos los heredados y los concedidos a PUBLIC.
-- La estructura conserva el ACL de items_pedido y añade una guarda TRUNCATE.
select r.rolname, r.rolbypassrls, c.oid::regclass as tabla,
       has_table_privilege(r.oid, c.oid, 'INSERT') as insertar,
       has_table_privilege(r.oid, c.oid, 'UPDATE') as actualizar,
       has_table_privilege(r.oid, c.oid, 'DELETE') as eliminar,
       has_table_privilege(r.oid, c.oid, 'TRUNCATE') as truncar,
       has_function_privilege(r.oid, to_regprocedure('public.es_admin()'), 'EXECUTE') as ejecutar_es_admin
from pg_roles r
cross join pg_class c
where (r.rolname in ('anon', 'authenticated', 'service_role', 'authenticator', current_user)
       or has_table_privilege(r.oid, c.oid, 'TRUNCATE'))
  and c.relnamespace = 'public'::regnamespace
  and c.relname in (
    'items_pedido', 'pedidos', 'historial_estados_pedido', 'preparacion_items_pedido',
    'promociones', 'promocion_versiones', 'promocion_componentes', 'pedido_promociones'
  )
order by 3, 1;

select pg_get_userbyid(d.defaclrole) as propietario, n.nspname as esquema,
       d.defaclobjtype as tipo_objeto, d.defaclacl as permisos_por_defecto
from pg_default_acl d
left join pg_namespace n on n.oid = d.defaclnamespace
where (d.defaclnamespace = 0 or n.nspname = 'public') and d.defaclobjtype in ('r', 'f')
order by 1, 2, 3;

select n.nspname as esquema, pg_get_userbyid(p.proowner) as propietario,
       p.oid::regprocedure as funcion, p.prosecdef as security_definer, p.proconfig as configuracion,
       p.proacl as permisos, pg_get_functiondef(p.oid) as definicion
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where p.prokind = 'f'
  and n.nspname in ('public', 'operativo_privado')
  and (
    p.proname in ('es_admin', 'es_cantidad_pedido_valida', 'validar_total_linea_pedido',
      'registrar_historial_estado_pedido', 'importe_preparacion_ruta')
    or p.proname like 'promocion_%'
    or p.prosrc ilike '%truncate%'
    or (p.prosrc ilike '%items_pedido%' and
      p.proname ~ '(pedido|preparacion|entrega|venta|ruta|contab|pago)')
  )
order by n.nspname, p.proname, p.oid;

rollback;
