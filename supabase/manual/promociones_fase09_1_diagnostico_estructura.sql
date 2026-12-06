with tablas as (
  select 'public.' || nombre as tabla,
         to_regclass('public.' || nombre) as oid
  from unnest(array[
    'pedidos', 'items_pedido', 'pedido_promociones',
    'promociones', 'promocion_versiones', 'promocion_componentes',
    'creaciones_pedidos_administrativas',
    'auditoria_precios_pedido_administrativo', 'historial_estados_pedido',
    'clientes', 'direcciones_cliente', 'zonas_entrega', 'dias_entrega',
    'productos', 'presentaciones_producto', 'categorias',
    'perfiles', 'preparacion_items_pedido'
  ]) as t(nombre)
)
select t.tabla, t.oid is not null as instalada,
       pg_get_userbyid(c.relowner) as propietario,
       c.relacl as acl,
       c.relrowsecurity as rls,
       c.relforcerowsecurity as rls_forzado,
       (select jsonb_agg(jsonb_build_object(
          'nombre', a.attname,
          'tipo', format_type(a.atttypid, a.atttypmod),
          'not_null', a.attnotnull,
          'identidad', a.attidentity,
          'generada', a.attgenerated,
          'expresion', pg_get_expr(d.adbin, d.adrelid),
          'acl', a.attacl
        ) order by a.attnum)
        from pg_attribute a
        left join pg_attrdef d
          on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       ) as columnas,
       (select jsonb_agg(jsonb_build_object(
          'nombre', k.conname, 'definicion', pg_get_constraintdef(k.oid),
          'validada', k.convalidated, 'diferible', k.condeferrable,
          'inicialmente_diferida', k.condeferred
        ) order by k.conname)
        from pg_constraint k where k.conrelid = c.oid
       ) as restricciones,
       (select jsonb_agg(jsonb_build_object(
          'definicion', pg_get_indexdef(i.indexrelid), 'valido', i.indisvalid
        ) order by i.indexrelid)
        from pg_index i where i.indrelid = c.oid
       ) as indices,
       (select jsonb_agg(jsonb_build_object(
          'nombre', g.tgname, 'definicion', pg_get_triggerdef(g.oid),
          'habilitacion', g.tgenabled, 'diferible', g.tgdeferrable,
          'inicialmente_diferido', g.tginitdeferred
        ) order by g.tgname)
        from pg_trigger g where g.tgrelid = c.oid and not g.tgisinternal
       ) as triggers,
       (select jsonb_agg(to_jsonb(p) - 'schemaname' - 'tablename'
                        order by p.policyname)
        from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname
       ) as politicas
from tablas t
left join pg_class c on c.oid = t.oid
order by t.tabla;
