-- Hidro Leufú · Fase 13.1 · Diagnóstico de solo lectura.
-- Seleccionar el proyecto gxmkrerhuuzeeupjliap en el panel de Supabase.
-- Exportar el resultado completo desde SQL Editor. Solo consulta metadatos.
with relaciones_esperadas(nombre) as (
  values ('pedidos'), ('items_pedido'), ('pedido_promociones'),
    ('promociones'), ('promocion_versiones'), ('promocion_componentes'),
    ('clientes'), ('direcciones_cliente'), ('zonas_entrega'), ('dias_entrega'),
    ('productos'), ('presentaciones_producto'), ('categorias'),
    ('historial_estados_pedido')
), relaciones as (
  select 'public.' || nombre as identidad, c.*
  from relaciones_esperadas r
  left join pg_catalog.pg_class c
    on c.oid = pg_catalog.to_regclass('public.' || r.nombre)
), rutinas_esperadas(esquema, nombre) as (
  values ('public', 'crear_pedido_desde_carrito'),
    ('public', 'crear_pedido_administrativo'),
    ('public', 'guardar_y_aceptar_pedido_recibido'),
    ('public', 'aceptar_pedido_administrativo'),
    ('operativo_privado', 'confirmar_pedido'),
    ('public', 'fecha_entrega_disponible'),
    ('public', 'guardar_dia_entrega_administrativo'),
    ('public', 'es_admin'),
    ('public', 'es_cantidad_pedido_valida'),
    ('public', 'es_presentacion_kg_fraccionable'),
    ('public', 'publicar_promocion_admin'),
    ('public', 'cambiar_estado_promocion_admin'),
    ('operativo_privado', 'promocion_expandir_packs'),
    ('operativo_privado', 'promocion_resumen_precio'),
    ('operativo_privado', 'listar_fichas_promocionales_publicas'),
    ('public', 'listar_promociones_publicas'),
    ('public', 'validar_versiones_publicas_carrito')
), disparadores as (
  select r.identidad as relacion, t.*
  from relaciones r
  join pg_catalog.pg_trigger t on t.tgrelid = r.oid
  where not t.tgisinternal
), rutinas as (
  select e.esquema || '.' || e.nombre as identidad, p.oid
  from rutinas_esperadas e
  left join pg_catalog.pg_namespace n on n.nspname = e.esquema
  left join pg_catalog.pg_proc p
    on p.pronamespace = n.oid and p.proname = e.nombre and p.prokind = 'f'
  union
  select n.nspname || '.' || p.proname, p.oid
  from disparadores t
  join pg_catalog.pg_proc p on p.oid = t.tgfoid
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
), resultado as (
  select 'funcion' as clase,
    r.identidad || coalesce('(' || pg_catalog.oidvectortypes(p.proargtypes) || ')', '') as objeto,
    jsonb_build_object(
      'existe', p.oid is not null,
      'propietario', pg_catalog.pg_get_userbyid(p.proowner),
      'acl', p.proacl,
      'acl_esquema', n.nspacl,
      'configuracion', p.proconfig,
      'security_definer', p.prosecdef,
      'definicion', pg_catalog.pg_get_functiondef(p.oid),
      'cuerpo_lf', replace(p.prosrc, E'\r\n', E'\n')
    ) as metadatos
  from rutinas r
  left join pg_catalog.pg_proc p on p.oid = r.oid
  left join pg_catalog.pg_namespace n on n.oid = p.pronamespace

  union all

  select 'relacion', r.identidad, jsonb_build_object(
    'existe', r.oid is not null,
    'propietario', pg_catalog.pg_get_userbyid(r.relowner),
    'acl', r.relacl,
    'rls', r.relrowsecurity,
    'rls_forzada', r.relforcerowsecurity,
    'columnas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', a.attname,
        'tipo', pg_catalog.format_type(a.atttypid, a.atttypmod),
        'obligatoria', a.attnotnull,
        'valor_predeterminado', pg_catalog.pg_get_expr(d.adbin, d.adrelid),
        'identidad', a.attidentity,
        'generada', a.attgenerated,
        'acl', a.attacl
      ) order by a.attnum)
      from pg_catalog.pg_attribute a
      left join pg_catalog.pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
    ), '[]'::jsonb),
    'restricciones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', c.conname, 'definicion', pg_catalog.pg_get_constraintdef(c.oid),
        'validada', c.convalidated
      ) order by c.conname)
      from pg_catalog.pg_constraint c where c.conrelid = r.oid
    ), '[]'::jsonb),
    'indices', coalesce((
      select jsonb_agg(jsonb_build_object(
        'definicion', pg_catalog.pg_get_indexdef(i.indexrelid), 'valido', i.indisvalid
      ) order by i.indexrelid::regclass::text)
      from pg_catalog.pg_index i where i.indrelid = r.oid
    ), '[]'::jsonb),
    'politicas', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.policyname)
      from pg_catalog.pg_policies p
      where p.schemaname = 'public' and r.identidad = 'public.' || p.tablename
    ), '[]'::jsonb)
  )
  from relaciones r

  union all

  select 'disparador', t.relacion || '.' || t.tgname, jsonb_build_object(
    'definicion', pg_catalog.pg_get_triggerdef(t.oid),
    'habilitacion', t.tgenabled
  )
  from disparadores t
)
select clase, objeto, metadatos
from resultado
order by clase, objeto;
