-- Hidro Leufú · Fase 13.1 · Proyecto gxmkrerhuuzeeupjliap.
-- Instalar manualmente como postgres tras aprobar. Despliegue atómico.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '10s';
lock table public.pedidos in share row exclusive mode;

-- Las huellas de definiciones y cuerpos usan UTF-8 y LF en ambos lados,
-- con CRLF convertido a LF. Otros metadatos se comparan como JSONB.
do $preflight$
declare
  v_diferencias text;
begin
  if current_user <> 'postgres' then
    raise exception 'PREFLIGHT_REQUIERE_POSTGRES';
  end if;
  if to_regclass('operativo_privado.checkout_web_intentos') is not null
    or to_regclass('operativo_privado.checkout_web_claves_historicas') is not null
    or to_regclass('operativo_privado.checkout_web_configuracion') is not null
    or to_regprocedure('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)') is not null
    or to_regprocedure('operativo_privado.checkout_web_crear(uuid,uuid,jsonb,text,uuid,date,text[],jsonb,boolean)') is not null
    or to_regprocedure('operativo_privado.checkout_web_exigir_intento()') is not null then
    raise exception 'PREFLIGHT_OBJETOS_CHECKOUT_YA_EXISTEN';
  end if;
  -- pg_get_* debe ver el mismo esquema visible que en la auditoría.
  perform set_config('search_path', 'public', true);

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
      'definicion', encode(sha256(convert_to(replace(pg_catalog.pg_get_functiondef(p.oid), E'\r\n', E'\n'), 'UTF8')), 'hex'),
      'cuerpo_lf', encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex')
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

, esperado as (
  select * from jsonb_to_recordset($evidencia$
[
{"clase":"disparador","objeto":"public.categorias.actualizar_categorias_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_categorias_fecha_actualizacion BEFORE UPDATE ON public.categorias FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.clientes.actualizar_clientes_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_clientes_fecha_actualizacion BEFORE UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.dias_entrega.actualizar_dias_entrega_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_dias_entrega_fecha_actualizacion BEFORE UPDATE ON public.dias_entrega FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.direcciones_cliente.actualizar_direcciones_cliente_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_direcciones_cliente_fecha_actualizacion BEFORE UPDATE ON public.direcciones_cliente FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.direcciones_cliente.validar_ubicacion_comercial","metadatos":{"definicion":"CREATE TRIGGER validar_ubicacion_comercial BEFORE INSERT OR UPDATE ON public.direcciones_cliente FOR EACH ROW EXECUTE FUNCTION validar_ubicacion_comercial()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.fase2_no_truncable","metadatos":{"definicion":"CREATE TRIGGER fase2_no_truncable BEFORE TRUNCATE ON public.items_pedido FOR EACH STATEMENT EXECUTE FUNCTION operativo_privado.impedir_truncado_fase2()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.items_pedido_promocion_no_truncar","metadatos":{"definicion":"CREATE TRIGGER items_pedido_promocion_no_truncar BEFORE TRUNCATE ON public.items_pedido FOR EACH STATEMENT EXECUTE FUNCTION promocion_proteger_truncate()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.multi_proteger_items","metadatos":{"definicion":"CREATE TRIGGER multi_proteger_items BEFORE INSERT OR DELETE OR UPDATE ON public.items_pedido FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_ruta_multi()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.promocion_conciliar_alta_cambio_linea","metadatos":{"definicion":"CREATE CONSTRAINT TRIGGER promocion_conciliar_alta_cambio_linea AFTER INSERT OR UPDATE ON public.items_pedido DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.pedido_promocion_id IS NOT NULL)) EXECUTE FUNCTION promocion_conciliar_grupo_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.promocion_conciliar_baja_linea","metadatos":{"definicion":"CREATE CONSTRAINT TRIGGER promocion_conciliar_baja_linea AFTER DELETE ON public.items_pedido DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.pedido_promocion_id IS NOT NULL)) EXECUTE FUNCTION promocion_conciliar_grupo_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.promocion_proteger_alta_linea","metadatos":{"definicion":"CREATE TRIGGER promocion_proteger_alta_linea AFTER INSERT ON public.items_pedido FOR EACH ROW WHEN ((new.pedido_promocion_id IS NOT NULL)) EXECUTE FUNCTION promocion_proteger_linea_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.promocion_proteger_baja_linea","metadatos":{"definicion":"CREATE TRIGGER promocion_proteger_baja_linea AFTER DELETE ON public.items_pedido FOR EACH ROW WHEN ((old.pedido_promocion_id IS NOT NULL)) EXECUTE FUNCTION promocion_proteger_linea_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.promocion_proteger_cambio_linea","metadatos":{"definicion":"CREATE TRIGGER promocion_proteger_cambio_linea AFTER UPDATE ON public.items_pedido FOR EACH ROW WHEN (((old.pedido_promocion_id IS NOT NULL) OR (new.pedido_promocion_id IS NOT NULL))) EXECUTE FUNCTION promocion_proteger_linea_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.proteger_items_ruta_cerrada","metadatos":{"definicion":"CREATE TRIGGER proteger_items_ruta_cerrada BEFORE INSERT OR DELETE OR UPDATE ON public.items_pedido FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_linea_ruta_cerrada()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.validar_categoria_item_pedido_web_antes_de_insertar","metadatos":{"definicion":"CREATE TRIGGER validar_categoria_item_pedido_web_antes_de_insertar BEFORE INSERT ON public.items_pedido FOR EACH ROW EXECUTE FUNCTION validar_categoria_item_pedido_web()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.items_pedido.validar_total_linea_pedido_antes_de_guardar","metadatos":{"definicion":"CREATE TRIGGER validar_total_linea_pedido_antes_de_guardar BEFORE INSERT OR UPDATE OF cantidad, precio_final_unitario_snapshot, total_linea, total_final_administrativo ON public.items_pedido FOR EACH ROW EXECUTE FUNCTION validar_total_linea_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedido_promociones.exigir_regimen_grupo_promocional","metadatos":{"definicion":"CREATE TRIGGER exigir_regimen_grupo_promocional AFTER INSERT ON public.pedido_promociones FOR EACH ROW EXECUTE FUNCTION operativo_privado.exigir_regimen_grupo_promocional()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedido_promociones.pedido_promociones_no_truncar","metadatos":{"definicion":"CREATE TRIGGER pedido_promociones_no_truncar BEFORE TRUNCATE ON public.pedido_promociones FOR EACH STATEMENT EXECUTE FUNCTION promocion_proteger_truncate()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedido_promociones.promocion_conciliar_grupo_pedido","metadatos":{"definicion":"CREATE CONSTRAINT TRIGGER promocion_conciliar_grupo_pedido AFTER INSERT OR UPDATE ON public.pedido_promociones DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION promocion_conciliar_grupo_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedido_promociones.promocion_proteger_grupo_pedido","metadatos":{"definicion":"CREATE TRIGGER promocion_proteger_grupo_pedido BEFORE INSERT OR DELETE OR UPDATE ON public.pedido_promociones FOR EACH ROW EXECUTE FUNCTION promocion_proteger_grupo_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.actualizar_pedidos_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_pedidos_fecha_actualizacion BEFORE UPDATE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.fase2_no_truncable","metadatos":{"definicion":"CREATE TRIGGER fase2_no_truncable BEFORE TRUNCATE ON public.pedidos FOR EACH STATEMENT EXECUTE FUNCTION operativo_privado.impedir_truncado_fase2()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.multi_proteger_pedido","metadatos":{"definicion":"CREATE TRIGGER multi_proteger_pedido BEFORE DELETE OR UPDATE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_ruta_multi()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.otorgar_beneficio_pedido_entregado_despues_de_actualizar","metadatos":{"definicion":"CREATE TRIGGER otorgar_beneficio_pedido_entregado_despues_de_actualizar AFTER UPDATE OF estado ON public.pedidos FOR EACH ROW EXECUTE FUNCTION otorgar_beneficio_al_entregar_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.proteger_entrega_fallida","metadatos":{"definicion":"CREATE TRIGGER proteger_entrega_fallida BEFORE INSERT OR UPDATE OF estado ON public.pedidos FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_entrega_fallida()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.proteger_pedido_cargado","metadatos":{"definicion":"CREATE TRIGGER proteger_pedido_cargado BEFORE UPDATE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_pedido_cargado()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.proteger_pedido_con_constancia","metadatos":{"definicion":"CREATE TRIGGER proteger_pedido_con_constancia BEFORE DELETE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION proteger_pedido_con_constancia()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.proteger_pedido_ruta_cerrada","metadatos":{"definicion":"CREATE TRIGGER proteger_pedido_ruta_cerrada BEFORE DELETE OR UPDATE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_pedido_ruta_cerrada()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.proteger_regimen_contable_pedido_antes_de_actualizar","metadatos":{"definicion":"CREATE TRIGGER proteger_regimen_contable_pedido_antes_de_actualizar BEFORE UPDATE OF regimen_contable ON public.pedidos FOR EACH ROW EXECUTE FUNCTION proteger_regimen_contable_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.proteger_venta_definitiva","metadatos":{"definicion":"CREATE TRIGGER proteger_venta_definitiva BEFORE INSERT OR UPDATE ON public.pedidos FOR EACH ROW EXECUTE FUNCTION operativo_privado.proteger_venta_definitiva()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.registrar_historial_estado_pedido_despues_de_guardar","metadatos":{"definicion":"CREATE TRIGGER registrar_historial_estado_pedido_despues_de_guardar AFTER INSERT OR UPDATE OF estado ON public.pedidos FOR EACH ROW EXECUTE FUNCTION registrar_historial_estado_pedido()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.pedidos.validar_pedido_promocional_operativo","metadatos":{"definicion":"CREATE TRIGGER validar_pedido_promocional_operativo BEFORE UPDATE OF estado, subtotal, total, costo_entrega, descuento ON public.pedidos FOR EACH ROW EXECUTE FUNCTION operativo_privado.validar_pedido_promocional_operativo()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.presentaciones_producto.actualizar_presentaciones_producto_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_presentaciones_producto_fecha_actualizacion BEFORE UPDATE ON public.presentaciones_producto FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.productos.actualizar_productos_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_productos_fecha_actualizacion BEFORE UPDATE ON public.productos FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.productos.validar_imagen_producto_storage","metadatos":{"definicion":"CREATE TRIGGER validar_imagen_producto_storage BEFORE INSERT OR UPDATE OF id, ruta_imagen ON public.productos FOR EACH ROW EXECUTE FUNCTION validar_imagen_producto_storage()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.promocion_componentes.promocion_componentes_no_truncar","metadatos":{"definicion":"CREATE TRIGGER promocion_componentes_no_truncar BEFORE TRUNCATE ON public.promocion_componentes FOR EACH STATEMENT EXECUTE FUNCTION promocion_proteger_truncate()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.promocion_componentes.promocion_proteger_componente","metadatos":{"definicion":"CREATE TRIGGER promocion_proteger_componente BEFORE INSERT OR DELETE OR UPDATE ON public.promocion_componentes FOR EACH ROW EXECUTE FUNCTION promocion_proteger_componente()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.promocion_versiones.promocion_proteger_version","metadatos":{"definicion":"CREATE TRIGGER promocion_proteger_version BEFORE INSERT OR DELETE OR UPDATE ON public.promocion_versiones FOR EACH ROW EXECUTE FUNCTION promocion_proteger_version()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.promocion_versiones.promocion_versiones_no_truncar","metadatos":{"definicion":"CREATE TRIGGER promocion_versiones_no_truncar BEFORE TRUNCATE ON public.promocion_versiones FOR EACH STATEMENT EXECUTE FUNCTION promocion_proteger_truncate()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.promociones.promociones_no_truncar","metadatos":{"definicion":"CREATE TRIGGER promociones_no_truncar BEFORE TRUNCATE ON public.promociones FOR EACH STATEMENT EXECUTE FUNCTION promocion_proteger_truncate()","habilitacion":"O"}},
{"clase":"disparador","objeto":"public.zonas_entrega.actualizar_zonas_entrega_fecha_actualizacion","metadatos":{"definicion":"CREATE TRIGGER actualizar_zonas_entrega_fecha_actualizacion BEFORE UPDATE ON public.zonas_entrega FOR EACH ROW EXECUTE FUNCTION actualizar_fecha_actualizacion()","habilitacion":"O"}},
{"clase":"funcion","objeto":"operativo_privado.confirmar_pedido","metadatos":{"acl":null,"existe":false,"cuerpo_lf":null,"definicion":null,"acl_esquema":null,"propietario":null,"configuracion":null,"security_definer":null}},
{"clase":"funcion","objeto":"operativo_privado.exigir_regimen_grupo_promocional()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"9c1c7e94eaf83c6dd3271341d2efb0ee0c4c6519db6aeee2efbbf5865911a0e5","definicion":"c65e17119913ee1984626ef57c631fd8f1fb1d4eb338adfa72cb7e99804a7ea6","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.impedir_truncado_fase2()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"a79e9151a9c93b1c21f42fa9a795ae8f394f08df5f8ecbcb192344ad2b157158","definicion":"a0544ddb36f04cce5041695254a861644c9e2f57b81ac7c75c0124e4ccfc1783","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog","TimeZone=UTC","DateStyle=ISO, YMD"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.listar_fichas_promocionales_publicas(uuid[])","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"94f2831b3a3b980b4d1301194d92811ca7217ea87b6fb483e746facfee3e098b","definicion":"6cc6c25aa9da8bf5902c9cf64ecbf87c153b3fa31b55d5086eaa666aaf1c3636","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=\"\""],"security_definer":false}},
{"clase":"funcion","objeto":"operativo_privado.promocion_expandir_packs(uuid, numeric)","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"69bf24bc404bb85aac8374d83cd71733ebe5651611a3d67d633ccf4c18e3d0e5","definicion":"42b1521f0cc6aeb3e73867e681dca73703d6fef560c27b7a3f8640c917128eb4","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"operativo_privado.promocion_resumen_precio(numeric, numeric)","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"98026e462f5395ecda85390a1bad6f5f2440c6f3fc0dee45fe29e3deb2ce31cd","definicion":"a351cc709a2831de3fa0efc97c5ff994c0cda1e956314e9534349abc80bcb1fd","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"operativo_privado.proteger_entrega_fallida()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"fab7518fd63bc518ae1ec17550f795e75b2f04030dc142bded57274199a54640","definicion":"a0e4b9920004c9298a217d673606d90f2fec20b19bf7cb7e3145e6c2c8651d45","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog","TimeZone=UTC","DateStyle=ISO, YMD"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.proteger_linea_ruta_cerrada()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"0fd0113da4b40976e5dd8fcf8e46e7a9330c169ae475931eb1211793887ed21c","definicion":"bac64f8cd28ef4841b953adc29247df5763e6c98bf62200e2593b8c0d1308e25","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog","TimeZone=UTC","DateStyle=ISO, YMD"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.proteger_pedido_cargado()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"0e1513a00f57cb9b44f30c37ff5c338111f37135e460fa9548d8634c14e7a38e","definicion":"32aa0892a1b66ebc2cb0eb6f03ec919834d67089908dbb2e6847943a4fb3b6d1","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.proteger_pedido_ruta_cerrada()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"a188303f9a3f8089fb312027b29d40b9b9928f6366f478c156c9b0a9508d8acc","definicion":"6d64c2879ada6a509d51bfac64a558ebf185bb33e1525c0328f19a1abb399733","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog","TimeZone=UTC","DateStyle=ISO, YMD"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.proteger_ruta_multi()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"cf0662095112c0ebefccb361f635b9d0b74b20887a1503c6613bb2bf8d53d4d5","definicion":"3e2d8188f62a5226f2c1ce5380989702f4193eb86e1cbd89a2f9e73ed737bb51","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.proteger_venta_definitiva()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"0678997590a7ab7fb76ddc7accfbc1482f60c157aeabe1e11827578dadec7c61","definicion":"95479a5a0a50166f29cc51b293a700656eeb0fc7cb6e6e341863a337e7bd745b","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"operativo_privado.validar_pedido_promocional_operativo()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"4bd6fd0c7efb6555812c705c4b3a0df10ccdd514e48c29260610384ffbbd6a54","definicion":"ecfb576dacc170913a03df2dc9fe7f26cb281462ca5c6499f970b8f7cbb4d8c1","acl_esquema":["postgres=UC/postgres"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"public.aceptar_pedido_administrativo(uuid)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"e3cf419097c7fc9b87f3deb8ed33243c39e4d221fce11db94dcbcb3cbd941e25","definicion":"d9f3444dc6bfc1e2fa55c18dbaa3bf3689dd84e0769752c08e4d5f9350738be8","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":true}},
{"clase":"funcion","objeto":"public.actualizar_fecha_actualizacion()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"5ce6547dc1b732b4d5bcce11c21bfcc7ea47274ddfb12df0e7c052b46fcf193c","definicion":"6c60e4ebd492a8867bf2a343eeae8565ab8061517ffd0ac72d545b6dfab74c72","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":false}},
{"clase":"funcion","objeto":"public.cambiar_estado_promocion_admin(uuid, bigint, uuid, boolean)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"848eacf42b6d815e56777f7a4ed2a0ac4660b07f4ed9065a880c40fd7850203d","definicion":"2e3a4fb036aea6d0c7e28ec1c65f0fce085068a5ea366e253cc3919ee6968717","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog","lock_timeout=5s"],"security_definer":true}},
{"clase":"funcion","objeto":"public.crear_pedido_administrativo(uuid, jsonb)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"7809a7505c010d3543c21bd13cf14a3f6ae24139a44080a091498f44ab9b4c19","definicion":"6dd00f67b417a134a2298acf79677ff0ba7fb5db3aea6a703e438efb6bc4ba19","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog","TimeZone=UTC"],"security_definer":true}},
{"clase":"funcion","objeto":"public.crear_pedido_desde_carrito(uuid, uuid, jsonb, text, uuid, date, text[])","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"7036abd503f7c689cf37743c56d9a8607d46127b2c40bb42cdd9a69e25527315","definicion":"2abbd1e8dfdb5f16a1c50a48be6d18a7d224ea2c0c8f4c510b717b5c307fd320","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"public.es_admin()","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"2bfc7af8e3fbca226d408efc58a3c279cdeacf6b8060d759c62cdd72fd03dbcf","definicion":"e904d7a716f66e63f9410e18e5222e424dce86bbb3858073286d1da2b8105eac","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":true}},
{"clase":"funcion","objeto":"public.es_cantidad_pedido_valida(text, numeric, text, numeric)","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"f0483db6f2a0df4b15b2a5a210e186a08680f3c04aa512b3de89ae8c0f1022ba","definicion":"a503e301cff368e655b915f4db2dc0a6659a0addc550793d182464ee73b45d4e","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":false}},
{"clase":"funcion","objeto":"public.es_presentacion_kg_fraccionable(text, numeric, text)","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"a3316825b4d6f665a8469529688bdd0793d44c524a35115ac0eff8e517af610b","definicion":"00b52203c40b06d2ba63f139641c00d089b8eb6d7af4d18a64e83c258387a4f0","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":false}},
{"clase":"funcion","objeto":"public.fecha_entrega_disponible(date, timestamp with time zone)","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"f034d2c0c79d7ad0d086bed475932c6cb8e8e932fbd4323d9b4825d7c4f566d7","definicion":"1b5076b2998ac4d8edf686967851af68bcff87a50fbd2f556f46be80f3164d58","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":true}},
{"clase":"funcion","objeto":"public.guardar_dia_entrega_administrativo(smallint, boolean, time without time zone)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"33922aa1460fe265b5d08435915a62ce7c0f4bf7740f442a5c7c2b0431ebc9cb","definicion":"96614eb98436ee275af98c8bf54e1d694e58378e2e5ef282f94bed45912eb378","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"public.guardar_dia_entrega_administrativo(smallint, boolean, time without time zone, smallint)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"7096c45dba2dbd330e5b97cdc28a07bef64b761ef438b1da57dcbe496700df19","definicion":"e58bce8817b00c651f0ead70a482bcb9e1c559c60ba0c1abc15c051683e41431","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"public.guardar_y_aceptar_pedido_recibido(uuid, timestamp with time zone, jsonb)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"b2a543f034a70dd11d72b9ae90b4feb67c904be6ddf0b2988678c68501bcc8ac","definicion":"62d8617faa4b26a2e50f0b9e2f8748e4541d68295a26a5e3dcfd73e8cb1f00c5","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"public.listar_promociones_publicas()","metadatos":{"acl":["postgres=X/postgres","anon=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"385f2d49cf566476078489917511f932a75068963a4d39a463d95444716aa907","definicion":"8f47c5f48e7fedceb925d0b6e704fddbc948d8fae0d8c2feb3ab815efec4b10d","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=\"\""],"security_definer":true}},
{"clase":"funcion","objeto":"public.otorgar_beneficio_al_entregar_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"364eac89b936546d580ff9641a5aabb3f18b8bcc25d42be25d37fd266319ca56","definicion":"60c41f931d93ef695629548f879ee725ee38076ce756b3da97800e8a99f1d614","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":true}},
{"clase":"funcion","objeto":"public.promocion_conciliar_grupo_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"d0752d20f830084d65e2e36aac0056497c0ad9f4441acfeadf902008ec200197","definicion":"948164a6c70709ea3cceaa736d3e1cf7d4f22db64eeccfd326dbf9b5a161f96d","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog","row_security=off"],"security_definer":true}},
{"clase":"funcion","objeto":"public.promocion_proteger_componente()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"6187bf5b8bb127f2c066ac0aa0248e7819c2a2227bdf7ce8b21f68244ccdd57d","definicion":"a0a7c1ec8da201e194e89b127b0da14e71032c93090a7d807e1fdf3bd668ce80","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.promocion_proteger_grupo_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"0099ee416b12540b0a2c2b7f0f35af9a554d34c6b5d5225ebf0d01f5631899aa","definicion":"edb5b8b571f9fb82c27e6b1d33f02484d4187a6b417dd9eb766d4aa5cc728247","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.promocion_proteger_linea_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"f04d0951157d228ee9ea5c5963e1a1242c4c4a924da536a8e2150a9ad92963d9","definicion":"7701235efc93be3a5a72892ab428d2e0d3c6343516b8c83c8aba33c012a4fc25","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.promocion_proteger_truncate()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"0f003874504c6819a8655d123e6475799fae1c3f5012921ac87fc119bf3d1cfc","definicion":"a57cd1df00d91592d55c205c9253b641dfeee4f22b2e0be8909d58c4c4a32a55","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog","row_security=off"],"security_definer":true}},
{"clase":"funcion","objeto":"public.promocion_proteger_version()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"cca28f979ebdb73664db37d6d1b7687f307cbfda7b961c67ef644cc077780c60","definicion":"a61ab57542a8a30d47e7227b85260ac4a7a87539294e9d7bef403bffa6bb77e1","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog","row_security=off"],"security_definer":true}},
{"clase":"funcion","objeto":"public.proteger_pedido_con_constancia()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"24200363de45160a2710505c2d5719c626d83aa4922fbeb0ad7be4ea0a21c5e8","definicion":"11860681978781b667d903bc5318ab5d6293ada805032c76dd515886902f1369","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":true}},
{"clase":"funcion","objeto":"public.proteger_regimen_contable_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"5bea367504cf798425e14a3901856f5b90904170eae7a1fcc864ef380fd2062f","definicion":"775e1c934b29bdf7b7482e3db7ef9b43ffd187aac1062b0fa414d30c112d82d0","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.publicar_promocion_admin(jsonb, uuid, bigint, uuid, text)","metadatos":{"acl":["postgres=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"c96c30bbc78e86ae7291fe961b9bfc52e869812961af7e0817c0d566c40d5abe","definicion":"5f7f112e1229e96dad9f41d7e1bcd83a67672272e865fb9db2b8811546d075b5","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog","lock_timeout=5s"],"security_definer":true}},
{"clase":"funcion","objeto":"public.registrar_historial_estado_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"e063b75eff1c92eb35241c7362736c6975eb62d511b9d47fca744452e7d63c3f","definicion":"6b4b0f233b99948193cebd771daa6b6d5e2157a6821b6dbcca04efd2729535af","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=public"],"security_definer":true}},
{"clase":"funcion","objeto":"public.validar_categoria_item_pedido_web()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"234b5bdcea79e88ce4c697d8d88527334f9f2ec63f8ec8dad6876025298754fc","definicion":"cf47dad1654726729d91949a6c05761dbc478b7aef51163044ac550c1ef45da1","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.validar_imagen_producto_storage()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"025e555dbb0875102e15faf583b9c77d60223be862192071d48d16f80ece2a0d","definicion":"b36e6daa15191b538ddd207d779ba099046d0d1d6dada937ba5806acc0446c3a","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog, pg_temp"],"security_definer":true}},
{"clase":"funcion","objeto":"public.validar_total_linea_pedido()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"6353a15049a63560f0837c69605757d98e4062c501900faab85612347892dfa1","definicion":"e0fba938beda5aa1adaf047bae6c74703d8a869768bf083e8f77913822aff3f5","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.validar_ubicacion_comercial()","metadatos":{"acl":["postgres=X/postgres"],"existe":true,"cuerpo_lf":"d1f2f73e2af67dacdd21f74205c8323bb2a993870a1dc1d4861e0095091eea85","definicion":"c50c470336b69a5096b7fa7f17994ec0a25bb69446e9f063d82fec122540bea6","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=pg_catalog"],"security_definer":false}},
{"clase":"funcion","objeto":"public.validar_versiones_publicas_carrito(uuid[])","metadatos":{"acl":["postgres=X/postgres","anon=X/postgres","authenticated=X/postgres"],"existe":true,"cuerpo_lf":"29fd9b84392139d44a8b5bc57c4fc8e9d9d3695bf8bdc3c0e605ab118f79f66f","definicion":"8ce2fe433fcbbe4a2566d35cd78e6b60cd9f5c45c830c4b3a4fc29f9222b977f","acl_esquema":["pg_database_owner=UC/pg_database_owner","=U/pg_database_owner","postgres=U/pg_database_owner","anon=U/pg_database_owner","authenticated=U/pg_database_owner","service_role=U/pg_database_owner"],"propietario":"postgres","configuracion":["search_path=\"\""],"security_definer":true}},
{"clase":"relacion","objeto":"public.categorias","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","anon=r/postgres","authenticated=arwd/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX categorias_pkey ON public.categorias USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX categorias_slug_key ON public.categorias USING btree (slug)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"slug","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"descripcion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"activa","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"integer","nombre":"orden","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"categorias","permissive":"PERMISSIVE","policyname":"categorias_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"activa","roles":["anon","authenticated"],"tablename":"categorias","permissive":"PERMISSIVE","policyname":"categorias_lectura_publica_activas","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"categorias_nombre_check","validada":true,"definicion":"CHECK ((btrim(nombre) <> ''::text))"},{"nombre":"categorias_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"categorias_slug_check","validada":true,"definicion":"CHECK (((slug = lower(slug)) AND (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text)))"},{"nombre":"categorias_slug_key","validada":true,"definicion":"UNIQUE (slug)"}]}},
{"clase":"relacion","objeto":"public.clientes","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","authenticated=arwd/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE INDEX clientes_email_idx ON public.clientes USING btree (email) WHERE (email IS NOT NULL)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX clientes_pkey ON public.clientes USING btree (id)"},{"valido":true,"definicion":"CREATE INDEX clientes_telefono_idx ON public.clientes USING btree (telefono) WHERE (telefono IS NOT NULL)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX clientes_usuario_id_key ON public.clientes USING btree (usuario_id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"usuario_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"telefono","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"email","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"activo","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"text","nombre":"observaciones","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"clientes_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"((usuario_id = auth.uid()) OR es_admin())","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"clientes_lectura_propia","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"clientes_nombre_check","validada":true,"definicion":"CHECK ((btrim(nombre) <> ''::text))"},{"nombre":"clientes_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"clientes_usuario_id_fkey","validada":true,"definicion":"FOREIGN KEY (usuario_id) REFERENCES auth.users(id) ON DELETE SET NULL"},{"nombre":"clientes_usuario_id_key","validada":true,"definicion":"UNIQUE (usuario_id)"}]}},
{"clase":"relacion","objeto":"public.dias_entrega","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX dias_entrega_dia_semana_key ON public.dias_entrega USING btree (dia_semana)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX dias_entrega_pkey ON public.dias_entrega USING btree (id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"smallint","nombre":"dia_semana","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"activo","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"false"},{"acl":null,"tipo":"smallint","nombre":"dias_anticipacion_corte","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"time without time zone","nombre":"hora_corte","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"'16:00:00'::time without time zone"},{"acl":null,"tipo":"smallint","nombre":"orden","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"SELECT","qual":"es_admin()","roles":["authenticated"],"tablename":"dias_entrega","permissive":"PERMISSIVE","policyname":"dias_entrega_lectura_administrativa","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"dias_entrega_dia_semana_check","validada":true,"definicion":"CHECK (((dia_semana >= 1) AND (dia_semana <= 7)))"},{"nombre":"dias_entrega_dia_semana_key","validada":true,"definicion":"UNIQUE (dia_semana)"},{"nombre":"dias_entrega_dias_anticipacion_corte_check","validada":true,"definicion":"CHECK ((dias_anticipacion_corte = 0))"},{"nombre":"dias_entrega_hora_corte_minutos_check","validada":true,"definicion":"CHECK (((hora_corte < '24:00:00'::time without time zone) AND (EXTRACT(second FROM hora_corte) = (0)::numeric)))"},{"nombre":"dias_entrega_pkey","validada":true,"definicion":"PRIMARY KEY (id)"}]}},
{"clase":"relacion","objeto":"public.direcciones_cliente","metadatos":{"acl":["postgres=arwdDxtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE INDEX direcciones_cliente_cliente_id_idx ON public.direcciones_cliente USING btree (cliente_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX direcciones_cliente_nombre_ubicacion_unico ON public.direcciones_cliente USING btree (cliente_id, lower(btrim(nombre_ubicacion))) WHERE ((ambito = 'comercial'::text) AND (nombre_ubicacion IS NOT NULL))"},{"valido":true,"definicion":"CREATE UNIQUE INDEX direcciones_cliente_pkey ON public.direcciones_cliente USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX direcciones_cliente_una_principal_por_ambito ON public.direcciones_cliente USING btree (cliente_id, ambito) WHERE (es_principal AND activa)"},{"valido":true,"definicion":"CREATE INDEX direcciones_cliente_zona_entrega_id_idx ON public.direcciones_cliente USING btree (zona_entrega_id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"cliente_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"destinatario","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"telefono_contacto","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"direccion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"comuna","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"region","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"referencia","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"numeric(9,6)","nombre":"latitud","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"numeric(9,6)","nombre":"longitud","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"es_principal","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"false"},{"acl":null,"tipo":"boolean","nombre":"activa","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"uuid","nombre":"zona_entrega_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"ambito","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre_ubicacion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null}],"politicas":[{"cmd":"SELECT","qual":"es_admin()","roles":["authenticated"],"tablename":"direcciones_cliente","permissive":"PERMISSIVE","policyname":"direcciones_cliente_lectura_operativa_admin","schemaname":"public","with_check":null},{"cmd":"SELECT","qual":"((ambito = 'personal'::text) AND (EXISTS ( SELECT 1\n   FROM clientes c\n  WHERE ((c.id = direcciones_cliente.cliente_id) AND (c.usuario_id = auth.uid())))))","roles":["authenticated"],"tablename":"direcciones_cliente","permissive":"PERMISSIVE","policyname":"direcciones_cliente_lectura_personal","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"direcciones_cliente_ambito_valido","validada":true,"definicion":"CHECK ((ambito = ANY (ARRAY['personal'::text, 'comercial'::text])))"},{"nombre":"direcciones_cliente_cliente_id_fkey","validada":true,"definicion":"FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT"},{"nombre":"direcciones_cliente_comuna_check","validada":true,"definicion":"CHECK ((btrim(comuna) <> ''::text))"},{"nombre":"direcciones_cliente_direccion_check","validada":true,"definicion":"CHECK ((btrim(direccion) <> ''::text))"},{"nombre":"direcciones_cliente_latitud_valida","validada":true,"definicion":"CHECK (((latitud IS NULL) OR ((latitud >= ('-90'::integer)::numeric) AND (latitud <= (90)::numeric))))"},{"nombre":"direcciones_cliente_longitud_valida","validada":true,"definicion":"CHECK (((longitud IS NULL) OR ((longitud >= ('-180'::integer)::numeric) AND (longitud <= (180)::numeric))))"},{"nombre":"direcciones_cliente_nombre_ubicacion_valido","validada":true,"definicion":"CHECK (((nombre_ubicacion IS NULL) OR ((ambito = 'comercial'::text) AND (btrim(nombre_ubicacion) <> ''::text) AND (length(nombre_ubicacion) <= 1000))))"},{"nombre":"direcciones_cliente_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"direcciones_cliente_region_check","validada":true,"definicion":"CHECK ((btrim(region) <> ''::text))"},{"nombre":"direcciones_cliente_texto_o_ubicacion","validada":true,"definicion":"CHECK ((((direccion IS NOT NULL) AND (comuna IS NOT NULL)) OR ((ambito = 'comercial'::text) AND (NULLIF(btrim(nombre_ubicacion), ''::text) IS NOT NULL) AND (latitud IS NOT NULL) AND (longitud IS NOT NULL))))"},{"nombre":"direcciones_cliente_zona_entrega_id_fkey","validada":true,"definicion":"FOREIGN KEY (zona_entrega_id) REFERENCES zonas_entrega(id) ON DELETE RESTRICT"}]}},
{"clase":"relacion","objeto":"public.historial_estados_pedido","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","authenticated=arwd/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE INDEX historial_estados_pedido_pedido_id_idx ON public.historial_estados_pedido USING btree (pedido_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX historial_estados_pedido_pkey ON public.historial_estados_pedido USING btree (id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"pedido_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"estado_pedido","nombre":"estado_anterior","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"estado_pedido","nombre":"estado_nuevo","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"cambiado_por","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"observacion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"historial_estados_pedido","permissive":"PERMISSIVE","policyname":"historial_estados_pedido_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"(es_admin() OR (EXISTS ( SELECT 1\n   FROM (pedidos p\n     JOIN clientes c ON ((c.id = p.cliente_id)))\n  WHERE ((p.id = historial_estados_pedido.pedido_id) AND (c.usuario_id = auth.uid())))))","roles":["authenticated"],"tablename":"historial_estados_pedido","permissive":"PERMISSIVE","policyname":"historial_estados_pedido_lectura_propia","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"historial_estados_pedido_cambiado_por_fkey","validada":true,"definicion":"FOREIGN KEY (cambiado_por) REFERENCES auth.users(id) ON DELETE SET NULL"},{"nombre":"historial_estados_pedido_pedido_id_fkey","validada":true,"definicion":"FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE RESTRICT"},{"nombre":"historial_estados_pedido_pkey","validada":true,"definicion":"PRIMARY KEY (id)"}]}},
{"clase":"relacion","objeto":"public.items_pedido","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=xtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE INDEX items_pedido_componente_promocion_idx ON public.items_pedido USING btree (promocion_componente_id, promocion_version_id) WHERE (promocion_componente_id IS NOT NULL)"},{"valido":true,"definicion":"CREATE INDEX items_pedido_pedido_id_idx ON public.items_pedido USING btree (pedido_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX items_pedido_pkey ON public.items_pedido USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX items_pedido_promocion_componente_uidx ON public.items_pedido USING btree (pedido_promocion_id, promocion_componente_id) WHERE (pedido_promocion_id IS NOT NULL)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"pedido_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"producto_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"presentacion_producto_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre_producto_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre_presentacion_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"unidad_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"numeric(12,3)","nombre":"cantidad","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_neto_unitario_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_final_unitario_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_linea","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"observacion_cliente","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"text","nombre":"modo_cantidad_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_final_administrativo","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"pedido_promocion_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"promocion_version_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"promocion_componente_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"promocion_total_original_clp","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"items_pedido","permissive":"PERMISSIVE","policyname":"items_pedido_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"(es_admin() OR (EXISTS ( SELECT 1\n   FROM (pedidos p\n     JOIN clientes c ON ((c.id = p.cliente_id)))\n  WHERE ((p.id = items_pedido.pedido_id) AND (c.usuario_id = auth.uid())))))","roles":["authenticated"],"tablename":"items_pedido","permissive":"PERMISSIVE","policyname":"items_pedido_lectura_propia","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"items_pedido_cantidad_check","validada":true,"definicion":"CHECK ((cantidad > (0)::numeric))"},{"nombre":"items_pedido_check","validada":true,"definicion":"CHECK (((total_final_administrativo IS NULL) OR ((total_final_administrativo >= 0) AND (total_final_administrativo = total_linea))))"},{"nombre":"items_pedido_componente_promocion_fk","validada":true,"definicion":"FOREIGN KEY (promocion_componente_id, promocion_version_id) REFERENCES promocion_componentes(id, promocion_version_id) ON DELETE RESTRICT"},{"nombre":"items_pedido_grupo_promocion_fk","validada":true,"definicion":"FOREIGN KEY (pedido_promocion_id, pedido_id, promocion_version_id) REFERENCES pedido_promociones(id, pedido_id, promocion_version_id) ON DELETE RESTRICT"},{"nombre":"items_pedido_modo_cantidad_snapshot_valido","validada":true,"definicion":"CHECK (((modo_cantidad_snapshot IS NULL) OR (modo_cantidad_snapshot = ANY (ARRAY['kg_fraccionable'::text, 'presentacion_cerrada'::text, 'unidad'::text]))))"},{"nombre":"items_pedido_nombre_producto_snapshot_check","validada":true,"definicion":"CHECK ((btrim(nombre_producto_snapshot) <> ''::text))"},{"nombre":"items_pedido_pedido_id_fkey","validada":true,"definicion":"FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE RESTRICT"},{"nombre":"items_pedido_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"items_pedido_precio_final_unitario_snapshot_check","validada":true,"definicion":"CHECK ((precio_final_unitario_snapshot >= 0))"},{"nombre":"items_pedido_precio_neto_unitario_snapshot_check","validada":true,"definicion":"CHECK ((precio_neto_unitario_snapshot >= 0))"},{"nombre":"items_pedido_presentacion_producto_id_fkey","validada":true,"definicion":"FOREIGN KEY (presentacion_producto_id) REFERENCES presentaciones_producto(id) ON DELETE SET NULL"},{"nombre":"items_pedido_producto_id_fkey","validada":true,"definicion":"FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE SET NULL"},{"nombre":"items_pedido_promocion_completa_check","validada":true,"definicion":"CHECK ((((pedido_promocion_id IS NULL) AND (promocion_version_id IS NULL) AND (promocion_componente_id IS NULL) AND (promocion_total_original_clp IS NULL)) OR ((pedido_promocion_id IS NOT NULL) AND (promocion_version_id IS NOT NULL) AND (promocion_componente_id IS NOT NULL) AND (promocion_total_original_clp IS NOT NULL) AND (promocion_total_original_clp >= total_linea) AND ((cantidad >= 0.001) AND (cantidad <= 999999999.999)) AND (total_final_administrativo IS NOT NULL) AND (total_final_administrativo = total_linea))))"},{"nombre":"items_pedido_total_linea_check","validada":true,"definicion":"CHECK ((total_linea >= 0))"},{"nombre":"items_pedido_unidad_snapshot_check","validada":true,"definicion":"CHECK ((btrim(unidad_snapshot) <> ''::text))"},{"nombre":"promocion_conciliar_alta_cambio_linea","validada":true,"definicion":"TRIGGER DEFERRABLE INITIALLY DEFERRED"},{"nombre":"promocion_conciliar_baja_linea","validada":true,"definicion":"TRIGGER DEFERRABLE INITIALLY DEFERRED"}]}},
{"clase":"relacion","objeto":"public.pedido_promociones","metadatos":{"acl":["postgres=arwdDxtm/postgres","authenticated=r/postgres","service_role=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX pedido_promociones_id_pedido_id_promocion_version_id_key ON public.pedido_promociones USING btree (id, pedido_id, promocion_version_id)"},{"valido":true,"definicion":"CREATE INDEX pedido_promociones_pedido_idx ON public.pedido_promociones USING btree (pedido_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX pedido_promociones_pkey ON public.pedido_promociones USING btree (id)"},{"valido":true,"definicion":"CREATE INDEX pedido_promociones_version_idx ON public.pedido_promociones USING btree (promocion_version_id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"pedido_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"promocion_version_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"requiere_version_publicada","generada":"s","identidad":"","obligatoria":false,"valor_predeterminado":"true"},{"acl":null,"tipo":"bigint","nombre":"unidades","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_original_clp","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_promocional_clp","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"creada_en","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"SELECT","qual":"( SELECT es_admin() AS es_admin)","roles":["authenticated"],"tablename":"pedido_promociones","permissive":"PERMISSIVE","policyname":"pedido_promociones_lectura_admin","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"pedido_promociones_check","validada":true,"definicion":"CHECK (((total_promocional_clp >= 1) AND (total_promocional_clp <= total_original_clp)))"},{"nombre":"pedido_promociones_id_pedido_id_promocion_version_id_key","validada":true,"definicion":"UNIQUE (id, pedido_id, promocion_version_id)"},{"nombre":"pedido_promociones_pedido_id_fkey","validada":true,"definicion":"FOREIGN KEY (pedido_id) REFERENCES pedidos(id) ON DELETE RESTRICT"},{"nombre":"pedido_promociones_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"pedido_promociones_promocion_version_id_requiere_version_p_fkey","validada":true,"definicion":"FOREIGN KEY (promocion_version_id, requiere_version_publicada) REFERENCES promocion_versiones(id, publicada) ON DELETE RESTRICT"},{"nombre":"pedido_promociones_total_original_clp_check","validada":true,"definicion":"CHECK ((total_original_clp >= 0))"},{"nombre":"pedido_promociones_unidades_check","validada":true,"definicion":"CHECK (((unidades >= 1) AND (unidades <= '999999999999'::bigint)))"},{"nombre":"promocion_conciliar_grupo_pedido","validada":true,"definicion":"TRIGGER DEFERRABLE INITIALLY DEFERRED"}]}},
{"clase":"relacion","objeto":"public.pedidos","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=xtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX pedidos_clave_idempotencia_unica ON public.pedidos USING btree (clave_idempotencia) WHERE (clave_idempotencia IS NOT NULL)"},{"valido":true,"definicion":"CREATE INDEX pedidos_cliente_id_idx ON public.pedidos USING btree (cliente_id)"},{"valido":true,"definicion":"CREATE INDEX pedidos_estado_idx ON public.pedidos USING btree (estado)"},{"valido":true,"definicion":"CREATE INDEX pedidos_fecha_creacion_idx ON public.pedidos USING btree (fecha_creacion DESC)"},{"valido":true,"definicion":"CREATE INDEX pedidos_fecha_entrega_idx ON public.pedidos USING btree (fecha_entrega) WHERE (fecha_entrega IS NOT NULL)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX pedidos_numero_pedido_key ON public.pedidos USING btree (numero_pedido)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX pedidos_pkey ON public.pedidos USING btree (id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"text","nombre":"numero_pedido","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"('HL-'::text || lpad((nextval('numeros_pedido_seq'::regclass))::text, 6, '0'::text))"},{"acl":null,"tipo":"uuid","nombre":"cliente_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"canal_origen_pedido","nombre":"canal_origen","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"estado_pedido","nombre":"estado","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"'recibido'::estado_pedido"},{"acl":null,"tipo":"text","nombre":"nombre_cliente_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"telefono_cliente_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"email_cliente_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"direccion_cliente_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"direccion_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"comuna_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"region_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"referencia_direccion_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"subtotal","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"bigint","nombre":"costo_entrega","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"bigint","nombre":"descuento","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"bigint","nombre":"total","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"text","nombre":"observacion_general","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"date","nombre":"fecha_entrega","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"uuid","nombre":"clave_idempotencia","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"destinatario_entrega_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"telefono_contacto_entrega_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"zona_entrega_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"numeric(9,6)","nombre":"latitud_entrega_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"numeric(9,6)","nombre":"longitud_entrega_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"preparacion_estado","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"subtotal_final","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_final","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"preparacion_finalizada_en","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"preparacion_finalizada_por","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text[]","nombre":"metodos_pago_previstos","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre_ubicacion_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"regimen_contable","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"'legado'::text"},{"acl":null,"tipo":"bigint","nombre":"importe_operativo_legacy","generada":"s","identidad":"","obligatoria":false,"valor_predeterminado":"COALESCE(total_final, total)"},{"acl":null,"tipo":"jsonb","nombre":"venta_definitiva_snapshot","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"venta_reconocida_en","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_operativo_preparacion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"importe_operativo","generada":"s","identidad":"","obligatoria":false,"valor_predeterminado":"COALESCE(total_operativo_preparacion, total_final, total)"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"pedidos","permissive":"PERMISSIVE","policyname":"pedidos_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"(es_admin() OR (EXISTS ( SELECT 1\n   FROM clientes c\n  WHERE ((c.id = pedidos.cliente_id) AND (c.usuario_id = auth.uid())))))","roles":["authenticated"],"tablename":"pedidos","permissive":"PERMISSIVE","policyname":"pedidos_lectura_propia","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"pedidos_cliente_id_fkey","validada":true,"definicion":"FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE RESTRICT"},{"nombre":"pedidos_costo_entrega_check","validada":true,"definicion":"CHECK ((costo_entrega >= 0))"},{"nombre":"pedidos_descuento_check","validada":true,"definicion":"CHECK ((descuento >= 0))"},{"nombre":"pedidos_descuento_no_supera_base","validada":true,"definicion":"CHECK ((descuento <= (subtotal + costo_entrega)))"},{"nombre":"pedidos_direccion_cliente_id_fkey","validada":true,"definicion":"FOREIGN KEY (direccion_cliente_id) REFERENCES direcciones_cliente(id) ON DELETE SET NULL"},{"nombre":"pedidos_latitud_entrega_snapshot_valida","validada":true,"definicion":"CHECK (((latitud_entrega_snapshot IS NULL) OR ((latitud_entrega_snapshot >= ('-90'::integer)::numeric) AND (latitud_entrega_snapshot <= (90)::numeric))))"},{"nombre":"pedidos_longitud_entrega_snapshot_valida","validada":true,"definicion":"CHECK (((longitud_entrega_snapshot IS NULL) OR ((longitud_entrega_snapshot >= ('-180'::integer)::numeric) AND (longitud_entrega_snapshot <= (180)::numeric))))"},{"nombre":"pedidos_metodos_pago_previstos_validos","validada":true,"definicion":"CHECK (((metodos_pago_previstos IS NULL) OR (((cardinality(metodos_pago_previstos) >= 1) AND (cardinality(metodos_pago_previstos) <= 3)) AND (array_position(metodos_pago_previstos, NULL::text) IS NULL) AND (metodos_pago_previstos <@ ARRAY['efectivo'::text, 'transferencia'::text, 'tarjeta'::text]) AND (cardinality(metodos_pago_previstos) = ((\nCASE\n    WHEN ('efectivo'::text = ANY (metodos_pago_previstos)) THEN 1\n    ELSE 0\nEND +\nCASE\n    WHEN ('transferencia'::text = ANY (metodos_pago_previstos)) THEN 1\n    ELSE 0\nEND) +\nCASE\n    WHEN ('tarjeta'::text = ANY (metodos_pago_previstos)) THEN 1\n    ELSE 0\nEND)))))"},{"nombre":"pedidos_nombre_cliente_snapshot_check","validada":true,"definicion":"CHECK ((btrim(nombre_cliente_snapshot) <> ''::text))"},{"nombre":"pedidos_nombre_ubicacion_snapshot_check","validada":true,"definicion":"CHECK (((nombre_ubicacion_snapshot IS NULL) OR ((btrim(nombre_ubicacion_snapshot) <> ''::text) AND (length(nombre_ubicacion_snapshot) <= 1000))))"},{"nombre":"pedidos_numero_pedido_key","validada":true,"definicion":"UNIQUE (numero_pedido)"},{"nombre":"pedidos_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"pedidos_preparacion_estado_valido","validada":true,"definicion":"CHECK (((preparacion_estado IS NULL) OR (preparacion_estado = ANY (ARRAY['pendiente'::text, 'completa'::text, 'incompleta'::text]))))"},{"nombre":"pedidos_preparacion_finalizada_por_fkey","validada":true,"definicion":"FOREIGN KEY (preparacion_finalizada_por) REFERENCES auth.users(id) ON DELETE SET NULL"},{"nombre":"pedidos_regimen_contable_valido","validada":true,"definicion":"CHECK ((regimen_contable = ANY (ARRAY['legado'::text, 'entrega_v1'::text])))"},{"nombre":"pedidos_subtotal_check","validada":true,"definicion":"CHECK ((subtotal >= 0))"},{"nombre":"pedidos_subtotal_final_no_negativo","validada":true,"definicion":"CHECK (((subtotal_final IS NULL) OR (subtotal_final >= 0)))"},{"nombre":"pedidos_total_check","validada":true,"definicion":"CHECK ((total >= 0))"},{"nombre":"pedidos_total_coherente","validada":true,"definicion":"CHECK ((total = ((subtotal + costo_entrega) - descuento)))"},{"nombre":"pedidos_total_final_no_negativo","validada":true,"definicion":"CHECK (((total_final IS NULL) OR (total_final >= 0)))"},{"nombre":"pedidos_total_operativo_preparacion_check","validada":true,"definicion":"CHECK ((total_operativo_preparacion >= 0))"},{"nombre":"pedidos_totales_finales_coherentes","validada":true,"definicion":"CHECK ((((subtotal_final IS NULL) AND (total_final IS NULL)) OR ((subtotal_final IS NOT NULL) AND (total_final IS NOT NULL) AND (total_final = ((subtotal_final + costo_entrega) - descuento)))))"},{"nombre":"pedidos_venta_definitiva_pareada","validada":true,"definicion":"CHECK ((((venta_definitiva_snapshot IS NULL) AND (venta_reconocida_en IS NULL)) OR ((regimen_contable = 'entrega_v1'::text) AND (venta_definitiva_snapshot IS NOT NULL) AND (venta_reconocida_en IS NOT NULL) AND (estado = 'entregado'::estado_pedido))))"}]}},
{"clase":"relacion","objeto":"public.presentaciones_producto","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","anon=r/postgres","authenticated=arwd/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX presentaciones_producto_pkey ON public.presentaciones_producto USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX presentaciones_producto_una_principal_por_producto ON public.presentaciones_producto USING btree (producto_id) WHERE (es_principal AND activa)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"producto_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"numeric(12,3)","nombre":"cantidad","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"unidad","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_neto","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_final","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"es_principal","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"false"},{"acl":null,"tipo":"boolean","nombre":"activa","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"integer","nombre":"orden","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"presentaciones_producto","permissive":"PERMISSIVE","policyname":"presentaciones_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"(activa AND (EXISTS ( SELECT 1\n   FROM productos p\n  WHERE ((p.id = presentaciones_producto.producto_id) AND p.activo))))","roles":["anon","authenticated"],"tablename":"presentaciones_producto","permissive":"PERMISSIVE","policyname":"presentaciones_lectura_publica_activas","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"presentaciones_producto_cantidad_check","validada":true,"definicion":"CHECK ((cantidad > (0)::numeric))"},{"nombre":"presentaciones_producto_nombre_check","validada":true,"definicion":"CHECK ((btrim(nombre) <> ''::text))"},{"nombre":"presentaciones_producto_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"presentaciones_producto_precio_final_check","validada":true,"definicion":"CHECK ((precio_final >= 0))"},{"nombre":"presentaciones_producto_precio_neto_check","validada":true,"definicion":"CHECK ((precio_neto >= 0))"},{"nombre":"presentaciones_producto_producto_id_fkey","validada":true,"definicion":"FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE RESTRICT"},{"nombre":"presentaciones_producto_unidad_check","validada":true,"definicion":"CHECK ((btrim(unidad) <> ''::text))"}]}},
{"clase":"relacion","objeto":"public.productos","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","anon=r/postgres","authenticated=arwd/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE INDEX productos_categoria_id_idx ON public.productos USING btree (categoria_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX productos_pkey ON public.productos USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX productos_slug_key ON public.productos USING btree (slug)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"categoria_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"slug","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"descripcion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"ruta_imagen","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"unidad_base","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"activo","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"boolean","nombre":"disponible","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"boolean","nombre":"destacado","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"false"},{"acl":null,"tipo":"boolean","nombre":"mas_vendido","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"false"},{"acl":null,"tipo":"boolean","nombre":"nuevo","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"false"},{"acl":null,"tipo":"integer","nombre":"orden","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"productos","permissive":"PERMISSIVE","policyname":"productos_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"activo","roles":["anon","authenticated"],"tablename":"productos","permissive":"PERMISSIVE","policyname":"productos_lectura_publica_activos","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"productos_categoria_id_fkey","validada":true,"definicion":"FOREIGN KEY (categoria_id) REFERENCES categorias(id) ON DELETE RESTRICT"},{"nombre":"productos_nombre_check","validada":true,"definicion":"CHECK ((btrim(nombre) <> ''::text))"},{"nombre":"productos_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"productos_slug_check","validada":true,"definicion":"CHECK (((slug = lower(slug)) AND (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text)))"},{"nombre":"productos_slug_key","validada":true,"definicion":"UNIQUE (slug)"},{"nombre":"productos_unidad_base_check","validada":true,"definicion":"CHECK ((btrim(unidad_base) <> ''::text))"}]}},
{"clase":"relacion","objeto":"public.promocion_componentes","metadatos":{"acl":["postgres=arwdDxtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_componentes_id_promocion_version_id_key ON public.promocion_componentes USING btree (id, promocion_version_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_componentes_pkey ON public.promocion_componentes USING btree (id)"},{"valido":true,"definicion":"CREATE INDEX promocion_componentes_presentacion_idx ON public.promocion_componentes USING btree (presentacion_producto_id)"},{"valido":true,"definicion":"CREATE INDEX promocion_componentes_producto_idx ON public.promocion_componentes USING btree (producto_id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_componentes_promocion_version_id_posicion_key ON public.promocion_componentes USING btree (promocion_version_id, posicion)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"promocion_version_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"integer","nombre":"posicion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"presentacion_producto_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"uuid","nombre":"producto_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre_producto_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre_presentacion_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"unidad_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"modo_cantidad_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"numeric","nombre":"cantidad_presentacion_snapshot","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"numeric","nombre":"cantidad","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_neto_unitario_original_clp","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_final_unitario_original_clp","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_original_clp","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_promocional_clp","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null}],"politicas":[{"cmd":"ALL","qual":"( SELECT es_admin() AS es_admin)","roles":["authenticated"],"tablename":"promocion_componentes","permissive":"PERMISSIVE","policyname":"promocion_componentes_administracion","schemaname":"public","with_check":"( SELECT es_admin() AS es_admin)"}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"promocion_componentes_cantidad_presentacion_snapshot_check","validada":true,"definicion":"CHECK ((((cantidad_presentacion_snapshot >= 0.001) AND (cantidad_presentacion_snapshot <= 999999999.999)) AND (cantidad_presentacion_snapshot = trunc(cantidad_presentacion_snapshot, 3))))"},{"nombre":"promocion_componentes_check","validada":true,"definicion":"CHECK ((((cantidad >= 0.001) AND (cantidad <= 999999999.999)) AND (cantidad = trunc(cantidad, 3)) AND ((modo_cantidad_snapshot = 'kg_fraccionable'::text) OR (cantidad = trunc(cantidad)))))"},{"nombre":"promocion_componentes_check1","validada":true,"definicion":"CHECK ((precio_final_unitario_original_clp >= precio_neto_unitario_original_clp))"},{"nombre":"promocion_componentes_check2","validada":true,"definicion":"CHECK (((total_original_clp)::numeric = round((cantidad * (precio_final_unitario_original_clp)::numeric))))"},{"nombre":"promocion_componentes_check3","validada":true,"definicion":"CHECK (((total_promocional_clp >= 0) AND (total_promocional_clp <= total_original_clp)))"},{"nombre":"promocion_componentes_id_promocion_version_id_key","validada":true,"definicion":"UNIQUE (id, promocion_version_id)"},{"nombre":"promocion_componentes_modo_cantidad_snapshot_check","validada":true,"definicion":"CHECK ((modo_cantidad_snapshot = ANY (ARRAY['kg_fraccionable'::text, 'presentacion_cerrada'::text, 'unidad'::text])))"},{"nombre":"promocion_componentes_nombre_presentacion_snapshot_check","validada":true,"definicion":"CHECK ((btrim(nombre_presentacion_snapshot) <> ''::text))"},{"nombre":"promocion_componentes_nombre_producto_snapshot_check","validada":true,"definicion":"CHECK ((btrim(nombre_producto_snapshot) <> ''::text))"},{"nombre":"promocion_componentes_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"promocion_componentes_posicion_check","validada":true,"definicion":"CHECK ((posicion > 0))"},{"nombre":"promocion_componentes_precio_neto_unitario_original_clp_check","validada":true,"definicion":"CHECK ((precio_neto_unitario_original_clp >= 0))"},{"nombre":"promocion_componentes_presentacion_producto_id_fkey","validada":true,"definicion":"FOREIGN KEY (presentacion_producto_id) REFERENCES presentaciones_producto(id) ON DELETE RESTRICT"},{"nombre":"promocion_componentes_producto_id_fkey","validada":true,"definicion":"FOREIGN KEY (producto_id) REFERENCES productos(id) ON DELETE RESTRICT"},{"nombre":"promocion_componentes_promocion_version_id_fkey","validada":true,"definicion":"FOREIGN KEY (promocion_version_id) REFERENCES promocion_versiones(id) ON DELETE RESTRICT"},{"nombre":"promocion_componentes_promocion_version_id_posicion_key","validada":true,"definicion":"UNIQUE (promocion_version_id, posicion)"},{"nombre":"promocion_componentes_unidad_snapshot_check","validada":true,"definicion":"CHECK ((btrim(unidad_snapshot) <> ''::text))"}]}},
{"clase":"relacion","objeto":"public.promocion_versiones","metadatos":{"acl":["postgres=arwdDxtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_versiones_id_promocion_id_publicada_key ON public.promocion_versiones USING btree (id, promocion_id, publicada)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_versiones_id_publicada_key ON public.promocion_versiones USING btree (id, publicada)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_versiones_pkey ON public.promocion_versiones USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX promocion_versiones_promocion_id_numero_key ON public.promocion_versiones USING btree (promocion_id, numero)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"promocion_id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"integer","nombre":"numero","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"descripcion","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"modalidad","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"numeric","nombre":"descuento_porcentaje","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"precio_final_configurado_clp","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_original_clp","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"bigint","nombre":"total_promocional_clp","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"creada_en","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"publicada_en","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"boolean","nombre":"publicada","generada":"s","identidad":"","obligatoria":false,"valor_predeterminado":"(publicada_en IS NOT NULL)"},{"acl":null,"tipo":"bigint","nombre":"revision_componentes","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"}],"politicas":[{"cmd":"ALL","qual":"( SELECT es_admin() AS es_admin)","roles":["authenticated"],"tablename":"promocion_versiones","permissive":"PERMISSIVE","policyname":"promocion_versiones_administracion","schemaname":"public","with_check":"( SELECT es_admin() AS es_admin)"}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"promocion_versiones_id_promocion_id_publicada_key","validada":true,"definicion":"UNIQUE (id, promocion_id, publicada)"},{"nombre":"promocion_versiones_id_publicada_key","validada":true,"definicion":"UNIQUE (id, publicada)"},{"nombre":"promocion_versiones_modalidad_check","validada":true,"definicion":"CHECK ((((modalidad = 'porcentaje'::text) AND (descuento_porcentaje IS NOT NULL) AND (descuento_porcentaje > (0)::numeric) AND (descuento_porcentaje < (100)::numeric) AND (precio_final_configurado_clp IS NULL)) OR ((modalidad = 'precio_final'::text) AND (descuento_porcentaje IS NULL) AND (precio_final_configurado_clp IS NOT NULL) AND (precio_final_configurado_clp > 0))))"},{"nombre":"promocion_versiones_nombre_check","validada":true,"definicion":"CHECK ((btrim(nombre) <> ''::text))"},{"nombre":"promocion_versiones_numero_check","validada":true,"definicion":"CHECK ((numero > 0))"},{"nombre":"promocion_versiones_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"promocion_versiones_promocion_id_fkey","validada":true,"definicion":"FOREIGN KEY (promocion_id) REFERENCES promociones(id) ON DELETE RESTRICT"},{"nombre":"promocion_versiones_promocion_id_numero_key","validada":true,"definicion":"UNIQUE (promocion_id, numero)"},{"nombre":"promocion_versiones_publicacion_check","validada":true,"definicion":"CHECK (((publicada_en IS NULL) OR ((total_original_clp IS NOT NULL) AND (total_promocional_clp IS NOT NULL) AND (total_promocional_clp > 0) AND (total_promocional_clp <= total_original_clp) AND\nCASE modalidad\n    WHEN 'precio_final'::text THEN (total_promocional_clp = precio_final_configurado_clp)\n    WHEN 'porcentaje'::text THEN ((total_promocional_clp)::numeric = round((((total_original_clp)::numeric * ((100)::numeric - descuento_porcentaje)) * 0.01)))\n    ELSE false\nEND)))"},{"nombre":"promocion_versiones_total_original_clp_check","validada":true,"definicion":"CHECK ((total_original_clp >= 0))"},{"nombre":"promocion_versiones_total_promocional_clp_check","validada":true,"definicion":"CHECK ((total_promocional_clp >= 0))"}]}},
{"clase":"relacion","objeto":"public.promociones","metadatos":{"acl":["postgres=arwdDxtm/postgres","authenticated=r/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE INDEX promociones_activas_idx ON public.promociones USING btree (version_activa_id) WHERE (version_activa_id IS NOT NULL)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX promociones_pkey ON public.promociones USING btree (id)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"uuid","nombre":"version_activa_id","generada":"","identidad":"","obligatoria":false,"valor_predeterminado":null},{"acl":null,"tipo":"timestamp with time zone","nombre":"creada_en","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"boolean","nombre":"requiere_version_publicada","generada":"s","identidad":"","obligatoria":false,"valor_predeterminado":"true"},{"acl":null,"tipo":"bigint","nombre":"revision_admin","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"}],"politicas":[{"cmd":"ALL","qual":"( SELECT es_admin() AS es_admin)","roles":["authenticated"],"tablename":"promociones","permissive":"PERMISSIVE","policyname":"promociones_administracion","schemaname":"public","with_check":"( SELECT es_admin() AS es_admin)"}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"promociones_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"promociones_version_activa_fk","validada":true,"definicion":"FOREIGN KEY (version_activa_id, id, requiere_version_publicada) REFERENCES promocion_versiones(id, promocion_id, publicada) ON DELETE RESTRICT"}]}},
{"clase":"relacion","objeto":"public.zonas_entrega","metadatos":{"acl":["postgres=arwdDxtm/postgres","service_role=Dxtm/postgres","authenticated=arwd/postgres"],"rls":true,"existe":true,"indices":[{"valido":true,"definicion":"CREATE UNIQUE INDEX zonas_entrega_pkey ON public.zonas_entrega USING btree (id)"},{"valido":true,"definicion":"CREATE UNIQUE INDEX zonas_entrega_slug_key ON public.zonas_entrega USING btree (slug)"}],"columnas":[{"acl":null,"tipo":"uuid","nombre":"id","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"gen_random_uuid()"},{"acl":null,"tipo":"text","nombre":"nombre","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"slug","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"comuna_base","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":null},{"acl":null,"tipo":"text","nombre":"region","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"'Región de Valparaíso'::text"},{"acl":null,"tipo":"boolean","nombre":"activa","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"true"},{"acl":null,"tipo":"integer","nombre":"orden","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"0"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_creacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"},{"acl":null,"tipo":"timestamp with time zone","nombre":"fecha_actualizacion","generada":"","identidad":"","obligatoria":true,"valor_predeterminado":"now()"}],"politicas":[{"cmd":"ALL","qual":"es_admin()","roles":["authenticated"],"tablename":"zonas_entrega","permissive":"PERMISSIVE","policyname":"zonas_entrega_administracion","schemaname":"public","with_check":"es_admin()"},{"cmd":"SELECT","qual":"(activa OR es_admin())","roles":["authenticated"],"tablename":"zonas_entrega","permissive":"PERMISSIVE","policyname":"zonas_entrega_lectura_activas","schemaname":"public","with_check":null}],"propietario":"postgres","rls_forzada":false,"restricciones":[{"nombre":"zonas_entrega_comuna_base_check","validada":true,"definicion":"CHECK ((btrim(comuna_base) <> ''::text))"},{"nombre":"zonas_entrega_nombre_check","validada":true,"definicion":"CHECK ((btrim(nombre) <> ''::text))"},{"nombre":"zonas_entrega_pkey","validada":true,"definicion":"PRIMARY KEY (id)"},{"nombre":"zonas_entrega_region_check","validada":true,"definicion":"CHECK ((btrim(region) <> ''::text))"},{"nombre":"zonas_entrega_slug_check","validada":true,"definicion":"CHECK (((slug = lower(slug)) AND (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'::text)))"},{"nombre":"zonas_entrega_slug_key","validada":true,"definicion":"UNIQUE (slug)"}]}}
]
$evidencia$::jsonb) as e(clase text, objeto text, metadatos jsonb)
)
select string_agg(coalesce(r.objeto, e.objeto), ', ' order by coalesce(r.objeto, e.objeto))
into v_diferencias
from resultado r full join esperado e using (clase, objeto)
where r.metadatos is distinct from e.metadatos;

  if v_diferencias is not null then
    raise exception 'PREFLIGHT_CATALOGO_DISTINTO: %', v_diferencias;
  end if;
  perform set_config('search_path', 'pg_catalog', true);
end;
$preflight$;

-- El registro se conserva aunque el pedido cambie o deje de existir.
create table operativo_privado.checkout_web_intentos (
  clave_idempotencia uuid primary key,
  usuario_id uuid not null,
  cliente_id uuid not null,
  solicitud jsonb not null check (jsonb_typeof(solicitud) = 'object'),
  pedido_id uuid unique,
  resultado jsonb,
  check ((pedido_id is null and resultado is null) or
    (pedido_id is not null and resultado is not null
      and jsonb_typeof(resultado) = 'object'
      and (resultado ->> 'pedido_id') is not distinct from pedido_id::text))
);

-- Reservar las claves preexistentes aun si luego se elimina el pedido.
-- Solo se copia su identidad comercial, sin inferir el actor ni la solicitud.
create table operativo_privado.checkout_web_claves_historicas (
  clave_idempotencia uuid primary key,
  cliente_id uuid,
  pedido_id uuid not null unique
);
insert into operativo_privado.checkout_web_claves_historicas (clave_idempotencia, cliente_id, pedido_id)
select p.clave_idempotencia, p.cliente_id, p.id from public.pedidos p
where p.canal_origen = 'web' and p.clave_idempotencia is not null;

create table operativo_privado.checkout_web_configuracion (
  unica boolean primary key check (unica),
  promociones_habilitadas boolean not null default false
);
insert into operativo_privado.checkout_web_configuracion (unica) values (true);

alter table operativo_privado.checkout_web_intentos enable row level security;
alter table operativo_privado.checkout_web_claves_historicas enable row level security;
alter table operativo_privado.checkout_web_configuracion enable row level security;
revoke all on table operativo_privado.checkout_web_intentos, operativo_privado.checkout_web_claves_historicas,
  operativo_privado.checkout_web_configuracion from public, anon, authenticated, service_role;

-- Impide que una ejecución concurrente de la versión anterior, o una escritura
-- directa, inserte un pedido web sin la reserva del nuevo contrato.
create function operativo_privado.checkout_web_exigir_intento()
returns trigger
language plpgsql security definer set search_path = pg_catalog
as $guardia$
begin
  if tg_op = 'UPDATE' then
    if old.clave_idempotencia is distinct from new.clave_idempotencia
      or old.canal_origen is distinct from new.canal_origen then
      raise exception 'IDENTIDAD_CHECKOUT_INMUTABLE';
    end if;
    return new;
  end if;
  if not exists (
    select 1 from operativo_privado.checkout_web_intentos i
    where i.clave_idempotencia = new.clave_idempotencia and i.usuario_id = auth.uid()
      and i.cliente_id = new.cliente_id and i.pedido_id is null
  ) then
    raise exception 'CHECKOUT_SIN_RESERVA';
  end if;
  return new;
end;
$guardia$;

create trigger checkout_web_exigir_reserva
before insert on public.pedidos for each row
when (new.canal_origen = 'web')
execute function operativo_privado.checkout_web_exigir_intento();

create trigger checkout_web_proteger_clave
before update of clave_idempotencia, canal_origen on public.pedidos for each row
when (old.canal_origen = 'web' or new.canal_origen = 'web'
  or old.clave_idempotencia is not null or new.clave_idempotencia is not null)
execute function operativo_privado.checkout_web_exigir_intento();

create function operativo_privado.checkout_web_crear(
  p_cliente_id uuid,
  p_direccion_cliente_id uuid,
  p_items jsonb,
  p_observacion text,
  p_clave_idempotencia uuid,
  p_fecha_entrega date,
  p_metodos_pago_previstos text[],
  p_promociones jsonb,
  p_firma_historica boolean
)
returns table(
  pedido_id uuid, numero_pedido text, estado public.estado_pedido,
  subtotal bigint, costo_entrega bigint, descuento bigint, total bigint
)
language plpgsql
set search_path = pg_catalog
set timezone = 'UTC'
as $checkout$
declare
  v_actor uuid := auth.uid();
  v_intento operativo_privado.checkout_web_intentos%rowtype;
  v_historica operativo_privado.checkout_web_claves_historicas%rowtype;
  v_cliente public.clientes%rowtype;
  v_direccion public.direcciones_cliente%rowtype;
  v_pedido public.pedidos%rowtype;
  v_resultado jsonb;
  v_solicitud jsonb;
  v_presentaciones uuid[] := array[]::uuid[];
  v_versiones uuid[];
  v_promociones_bloqueadas uuid[];
  v_productos_bloqueados uuid[];
  v_presentaciones_bloqueadas uuid[];
  v_categorias_bloqueadas uuid[];
  v_promociones jsonb := p_promociones;
  v_pack jsonb;
  v_expansion jsonb;
  v_expansiones jsonb := '[]'::jsonb;
  v_capturas jsonb := '[]'::jsonb;
  v_version_id uuid;
  v_grupo_id uuid;
  v_unidades numeric;
  v_original_pack numeric;
  v_total_pack numeric;
  v_suma_original numeric;
  v_suma_promocional numeric;
  v_item jsonb;
  v_presentacion record;
  v_presentacion_id uuid;
  v_texto_presentacion_id text;
  v_cantidad numeric;
  v_total_linea numeric;
  v_subtotal numeric := 0;
  v_costo_entrega bigint;
  v_observacion_normalizada text;
  v_zona_entrega_snapshot text;
  v_modo_cantidad_snapshot text;
  v_hoy date;
  v_momento timestamptz;
  v_metodos_pago_previstos text[];
begin
  if v_actor is null then raise exception 'NO_AUTORIZADO'; end if;
  if p_clave_idempotencia is null then raise exception 'CLAVE_IDEMPOTENCIA_REQUERIDA'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'CHECKOUT_REQUIERE_READ_COMMITTED';
  end if;

  v_solicitud := jsonb_build_object(
    'direccion_cliente_id', p_direccion_cliente_id, 'items', p_items,
    'observacion', p_observacion, 'fecha_entrega', p_fecha_entrega,
    'metodos_pago_previstos', p_metodos_pago_previstos, 'promociones', p_promociones
  );

  -- Serializa ambas firmas para la misma clave, antes de resolver el resultado.
  perform pg_advisory_xact_lock(hashtextextended(
    'checkout_web:' || p_clave_idempotencia::text, 0));
  select c.* into v_cliente from public.clientes c where c.id = p_cliente_id for share;
  if not found then raise exception 'CLIENTE_INVALIDO'; end if;
  if v_cliente.usuario_id is distinct from v_actor then raise exception 'NO_AUTORIZADO'; end if;

  select i.* into v_intento from operativo_privado.checkout_web_intentos i
  where i.clave_idempotencia = p_clave_idempotencia;
  if found then
    if v_intento.usuario_id is distinct from v_actor
      or v_intento.cliente_id is distinct from p_cliente_id
      or v_intento.solicitud is distinct from v_solicitud then
      raise exception 'CLAVE_IDEMPOTENCIA_EN_USO';
    end if;
    v_resultado := v_intento.resultado;
    if v_resultado is null then raise exception 'CHECKOUT_RESULTADO_INCOMPLETO'; end if;
    return query select r.pedido_id, r.numero_pedido, r.estado, r.subtotal, r.costo_entrega, r.descuento, r.total
      from jsonb_to_record(v_resultado) as r(pedido_id uuid, numero_pedido text,
        estado public.estado_pedido, subtotal bigint, costo_entrega bigint, descuento bigint, total bigint);
    return;
  end if;

  select h.* into v_historica from operativo_privado.checkout_web_claves_historicas h
  where h.clave_idempotencia = p_clave_idempotencia;
  if found then
    if v_historica.cliente_id is distinct from p_cliente_id then
      raise exception 'CLAVE_IDEMPOTENCIA_EN_USO';
    end if;
    if not p_firma_historica then raise exception 'CLAVE_HISTORICA_NO_VERIFICABLE'; end if;
    select p.* into v_pedido from public.pedidos p
    where p.id = v_historica.pedido_id and p.clave_idempotencia = p_clave_idempotencia
      and p.cliente_id = p_cliente_id and p.canal_origen = 'web' for share;
    if not found then raise exception 'PEDIDO_HISTORICO_NO_DISPONIBLE'; end if;
    return query select v_pedido.id, v_pedido.numero_pedido, v_pedido.estado,
      v_pedido.subtotal, v_pedido.costo_entrega, v_pedido.descuento, v_pedido.total;
    return;
  end if;

  if exists (select 1 from public.pedidos p where p.clave_idempotencia = p_clave_idempotencia) then
    raise exception 'CLAVE_IDEMPOTENCIA_EN_USO';
  end if;
  if octet_length(v_solicitud::text) > 262144 then raise exception 'LIMITE_SOLICITUD'; end if;
  if not v_cliente.activo then raise exception 'CLIENTE_INVALIDO'; end if;
  if coalesce(public.es_admin(), false) then raise exception 'NO_AUTORIZADO'; end if;
  if p_fecha_entrega is null then raise exception 'FECHA_ENTREGA_REQUERIDA'; end if;
  if p_direccion_cliente_id is null then raise exception 'DIRECCION_REQUERIDA'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'ITEMS_REQUERIDOS'; end if;
  if jsonb_typeof(v_promociones) is distinct from 'array' then raise exception 'PROMOCION_SOLICITUD_INVALIDA'; end if;
  if jsonb_array_length(p_items) + jsonb_array_length(v_promociones) not between 1 and 100 then
    raise exception 'LIMITE_LINEAS';
  end if;
  if jsonb_array_length(v_promociones) > 0 then
    perform 1 from operativo_privado.checkout_web_configuracion c
      where c.unica and c.promociones_habilitadas for share;
    if not found then raise exception 'CHECKOUT_PROMOCIONAL_DESHABILITADO'; end if;
  end if;
  if p_metodos_pago_previstos is null or cardinality(p_metodos_pago_previstos) = 0 then
    raise exception 'METODOS_PAGO_PREVISTOS_REQUERIDOS';
  end if;
  if array_ndims(p_metodos_pago_previstos) <> 1 then
    raise exception 'METODOS_PAGO_PREVISTOS_INVALIDOS';
  end if;
  if array_position(p_metodos_pago_previstos, null) is not null
    or not (p_metodos_pago_previstos <@ array['efectivo', 'transferencia', 'tarjeta']::text[])
    or cardinality(p_metodos_pago_previstos) <>
      (case when 'efectivo' = any(p_metodos_pago_previstos) then 1 else 0 end
      + case when 'transferencia' = any(p_metodos_pago_previstos) then 1 else 0 end
      + case when 'tarjeta' = any(p_metodos_pago_previstos) then 1 else 0 end) then
    raise exception 'METODOS_PAGO_PREVISTOS_INVALIDOS';
  end if;
  select array_agg(metodo order by posicion)
  into v_metodos_pago_previstos
  from unnest(array['efectivo', 'transferencia', 'tarjeta']::text[]) with ordinality as metodos(metodo, posicion)
  where metodo = any(p_metodos_pago_previstos);

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then raise exception 'ITEM_INVALIDO'; end if;
    if (v_item - array['presentacion_id','cantidad']) <> '{}'::jsonb
      or jsonb_typeof(v_item -> 'presentacion_id') is distinct from 'string' then
      raise exception 'ITEM_INVALIDO';
    end if;
    v_texto_presentacion_id := nullif(btrim(v_item ->> 'presentacion_id'), '');
    if v_texto_presentacion_id is null or v_texto_presentacion_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'PRESENTACION_INVALIDA'; end if;
    if v_item -> 'cantidad' is null or jsonb_typeof(v_item -> 'cantidad') <> 'number' then raise exception 'CANTIDAD_INVALIDA'; end if;
    v_presentacion_id := v_texto_presentacion_id::uuid;
    if v_presentacion_id = any(v_presentaciones) then raise exception 'PRESENTACION_DUPLICADA'; end if;
    v_presentaciones := array_append(v_presentaciones, v_presentacion_id);
  end loop;
  for v_pack in select value from jsonb_array_elements(v_promociones) loop
    if jsonb_typeof(v_pack) is distinct from 'object'
      or (v_pack - array['promocionVersionId','unidades']) <> '{}'::jsonb
      or jsonb_typeof(v_pack -> 'promocionVersionId') is distinct from 'string'
      or (v_pack ->> 'promocionVersionId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(v_pack -> 'unidades') is distinct from 'number' then
      raise exception 'PROMOCION_SOLICITUD_INVALIDA';
    end if;
    v_unidades := (v_pack ->> 'unidades')::numeric;
    if v_unidades not between 1 and 999999999999 or v_unidades <> trunc(v_unidades) then
      raise exception 'PROMOCION_UNIDADES_INVALIDAS';
    end if;
  end loop;
  v_versiones := array(
    select (j ->> 'promocionVersionId')::uuid
    from jsonb_array_elements(v_promociones) j
  );
  if cardinality(v_versiones) <> (select count(distinct id) from unnest(v_versiones) as x(id)) then
    raise exception 'PROMOCION_VERSION_DUPLICADA';
  end if;
  select * into v_direccion from public.direcciones_cliente d where d.id = p_direccion_cliente_id and d.cliente_id = p_cliente_id and d.activa = true and d.ambito = 'personal' for share;
  if not found then raise exception 'DIRECCION_INVALIDA'; end if;
  if v_direccion.latitud is null or v_direccion.longitud is null
    or not (v_direccion.latitud between -90 and 90 and v_direccion.longitud between -180 and 180) then raise exception 'DIRECCION_SIN_UBICACION'; end if;
  select z.nombre into v_zona_entrega_snapshot from public.zonas_entrega z where z.id = v_direccion.zona_entrega_id and z.activa = true for share;
  if v_zona_entrega_snapshot is null then raise exception 'DIRECCION_SIN_ZONA_VALIDA'; end if;

  -- Fase 07 bloquea la promoción antes de tocar el catálogo.
  -- Una versión publicada y sus componentes ya son inmutables por Fase 03.
  v_promociones_bloqueadas := array(
    select p.id from public.promociones p
    where p.id in (select v.promocion_id from public.promocion_versiones v where v.id = any(v_versiones))
    order by p.id for share
  );
  if exists (
    select 1 from unnest(v_versiones) as solicitada(id)
    left join public.promocion_versiones v on v.id = solicitada.id
    left join public.promociones p on p.id = v.promocion_id
    where v.publicada is distinct from true
      or p.version_activa_id is distinct from solicitada.id
      or (p.id = any(v_promociones_bloqueadas)) is distinct from true
  ) then
    raise exception 'PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA' using errcode = '40001';
  end if;

  -- Bloquear la unión de referencias normales y promocionales antes de validar.
  -- El editor también toma productos antes de presentaciones.
  v_productos_bloqueados := array(
    select pr.id from public.productos pr where pr.id in (
      select pp.producto_id from public.presentaciones_producto pp where pp.id = any(v_presentaciones)
      union all
      select c.producto_id from public.promocion_componentes c where c.promocion_version_id = any(v_versiones)
    ) order by pr.id for share
  );
  v_presentaciones_bloqueadas := array(
    select pp.id from public.presentaciones_producto pp where pp.id in (
      select unnest(v_presentaciones)
      union all
      select c.presentacion_producto_id from public.promocion_componentes c where c.promocion_version_id = any(v_versiones)
    ) order by pp.id for share
  );
  v_categorias_bloqueadas := array(
    select ca.id from public.categorias ca where ca.id in (
      select pr.categoria_id from public.productos pr where pr.id = any(v_productos_bloqueados)
    ) order by ca.id for share
  );

  if exists (
    select 1 from public.promocion_componentes c
    left join public.productos pr on pr.id = c.producto_id
    left join public.presentaciones_producto pp
      on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
    left join public.categorias ca on ca.id = pr.categoria_id
    where c.promocion_version_id = any(v_versiones)
      and (pr.activo is distinct from true or pr.disponible is distinct from true
        or pp.activa is distinct from true or ca.activa is distinct from true
        or (pr.id = any(v_productos_bloqueados)) is distinct from true
        or (pp.id = any(v_presentaciones_bloqueadas)) is distinct from true
        or (ca.id = any(v_categorias_bloqueadas)) is distinct from true)
  ) then
    raise exception 'PROMOCION_COMPONENTE_NO_DISPONIBLE';
  end if;
  if exists (
    select 1 from public.promocion_componentes c
    join public.presentaciones_producto pp on pp.id = c.presentacion_producto_id
    where c.promocion_version_id = any(v_versiones)
      and (pp.cantidad is distinct from c.cantidad_presentacion_snapshot
        or pp.unidad is distinct from c.unidad_snapshot
        or c.modo_cantidad_snapshot is distinct from case
          when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
          when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
          else 'unidad'
        end)
  ) then
    raise exception 'PROMOCION_COMPONENTE_INCOMPATIBLE';
  end if;


  -- Capturar las líneas normales con su precio vigente y cantidad validada.
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_presentacion_id := btrim(v_item ->> 'presentacion_id')::uuid;
    v_cantidad := (v_item ->> 'cantidad')::numeric;
    select pp.id, pp.producto_id, pp.nombre as nombre_presentacion, pp.cantidad as contenido,
      pp.unidad, pp.precio_neto, pp.precio_final, pr.nombre as nombre_producto
    into v_presentacion
    from public.presentaciones_producto pp
    join public.productos pr on pr.id = pp.producto_id
    join public.categorias ca on ca.id = pr.categoria_id
    where pp.id = v_presentacion_id and pp.activa and pp.es_principal
      and pr.activo and pr.disponible and ca.activa
      and pp.id = any(v_presentaciones_bloqueadas)
      and pr.id = any(v_productos_bloqueados)
      and ca.id = any(v_categorias_bloqueadas);
    if not found then raise exception 'PRESENTACION_NO_DISPONIBLE'; end if;
    if v_cantidad not between 0.001 and 999999999.999
      or not public.es_cantidad_pedido_valida(v_presentacion.unidad, v_presentacion.contenido,
        v_presentacion.nombre_presentacion, v_cantidad) then
      raise exception 'CANTIDAD_INVALIDA';
    end if;
    v_modo_cantidad_snapshot := case
      when public.es_presentacion_kg_fraccionable(v_presentacion.unidad, v_presentacion.contenido,
        v_presentacion.nombre_presentacion) then 'kg_fraccionable'
      when lower(v_presentacion.nombre_presentacion) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
      else 'unidad'
    end;
    v_total_linea := round(v_cantidad * v_presentacion.precio_final);
    v_subtotal := v_subtotal + v_total_linea;
    if v_subtotal > 9000000000000 then raise exception 'LIMITE_IMPORTE'; end if;
    v_capturas := v_capturas || jsonb_build_array(jsonb_build_object(
      'producto_id', v_presentacion.producto_id, 'presentacion_producto_id', v_presentacion.id,
      'nombre_producto_snapshot', v_presentacion.nombre_producto,
      'nombre_presentacion_snapshot', v_presentacion.nombre_presentacion,
      'unidad_snapshot', v_presentacion.unidad, 'cantidad', v_cantidad,
      'modo_cantidad_snapshot', v_modo_cantidad_snapshot,
      'precio_neto_unitario_snapshot', v_presentacion.precio_neto,
      'precio_final_unitario_snapshot', v_presentacion.precio_final, 'total_linea', v_total_linea
    ));
  end loop;
  -- Usar el reparto publicado y la expansión de Fase 04. Los precios
  -- vigentes del catálogo pueden diferir de las referencias congeladas.
  for v_pack in select value from jsonb_array_elements(v_promociones) loop
    v_version_id := (v_pack ->> 'promocionVersionId')::uuid;
    v_unidades := (v_pack ->> 'unidades')::numeric;
    v_expansion := operativo_privado.promocion_expandir_packs(v_version_id, v_unidades);
    v_original_pack := (v_expansion ->> 'total_original_clp')::numeric;
    v_total_pack := (v_expansion ->> 'total_promocional_clp')::numeric;
    select sum(i.promocion_total_original_clp::numeric), sum(i.total_linea::numeric)
      into v_suma_original, v_suma_promocional
      from jsonb_populate_recordset(null::public.items_pedido, v_expansion -> 'lineas') i;
    if v_suma_original is distinct from v_original_pack
      or v_suma_promocional is distinct from v_total_pack then
      raise exception 'PROMOCION_IMPORTES_NO_CONCILIADOS';
    end if;
    v_subtotal := v_subtotal + v_total_pack;
    if v_subtotal > 9000000000000 then raise exception 'LIMITE_IMPORTE'; end if;
    v_expansiones := v_expansiones || jsonb_build_array(v_expansion);
  end loop;


  v_costo_entrega := case when v_subtotal < 25000 then 2000 else 0 end;
  v_observacion_normalizada := nullif(btrim(coalesce(p_observacion, '')), '');
  insert into operativo_privado.checkout_web_intentos (clave_idempotencia, usuario_id, cliente_id, solicitud)
  values (p_clave_idempotencia, v_actor, p_cliente_id, v_solicitud);

  -- Revalidar el corte DESPUÉS de las esperas por locks. Configuración bloqueada
  -- hasta el commit; fecha local, horizonte 14 días y corte exclusivo vigentes.
  perform d.id from public.dias_entrega d order by d.dia_semana for share;
  v_momento := clock_timestamp();
  v_hoy := (v_momento at time zone 'America/Santiago')::date;
  if not isfinite(p_fecha_entrega) or p_fecha_entrega < v_hoy or p_fecha_entrega > v_hoy + 14
    or not public.fecha_entrega_disponible(p_fecha_entrega, v_momento) then
    raise exception 'FECHA_ENTREGA_NO_DISPONIBLE';
  end if;

  insert into public.pedidos (
    regimen_contable, cliente_id, canal_origen, estado, nombre_cliente_snapshot, telefono_cliente_snapshot, email_cliente_snapshot,
    direccion_cliente_id, direccion_snapshot, comuna_snapshot, region_snapshot, referencia_direccion_snapshot,
    destinatario_entrega_snapshot, telefono_contacto_entrega_snapshot, zona_entrega_snapshot, latitud_entrega_snapshot, longitud_entrega_snapshot,
    subtotal, costo_entrega, descuento, total, observacion_general, fecha_entrega, clave_idempotencia, metodos_pago_previstos
  ) values (
    'entrega_v1', p_cliente_id, 'web', 'recibido', v_cliente.nombre, v_cliente.telefono, v_cliente.email,
    p_direccion_cliente_id, v_direccion.direccion, v_direccion.comuna, v_direccion.region, v_direccion.referencia,
    coalesce(v_direccion.destinatario, v_direccion.nombre), v_direccion.telefono_contacto, v_zona_entrega_snapshot, v_direccion.latitud, v_direccion.longitud,
    v_subtotal::bigint, v_costo_entrega, 0, v_subtotal::bigint + v_costo_entrega, v_observacion_normalizada, p_fecha_entrega, p_clave_idempotencia, v_metodos_pago_previstos
  ) returning * into v_pedido;

  insert into public.items_pedido (
    pedido_id, producto_id, presentacion_producto_id, nombre_producto_snapshot,
    nombre_presentacion_snapshot, unidad_snapshot, cantidad, modo_cantidad_snapshot,
    precio_neto_unitario_snapshot, precio_final_unitario_snapshot, total_linea
  )
  select v_pedido.id, i.producto_id, i.presentacion_producto_id, i.nombre_producto_snapshot,
    i.nombre_presentacion_snapshot, i.unidad_snapshot, i.cantidad, i.modo_cantidad_snapshot,
    i.precio_neto_unitario_snapshot, i.precio_final_unitario_snapshot, i.total_linea
  from jsonb_populate_recordset(null::public.items_pedido, v_capturas) i;

  for v_expansion in select value from jsonb_array_elements(v_expansiones) loop
    insert into public.pedido_promociones (
      pedido_id, promocion_version_id, unidades, total_original_clp, total_promocional_clp
    ) values (
      v_pedido.id, (v_expansion ->> 'promocion_version_id')::uuid,
      (v_expansion ->> 'unidades')::bigint, (v_expansion ->> 'total_original_clp')::bigint,
      (v_expansion ->> 'total_promocional_clp')::bigint
    ) returning id into v_grupo_id;

    insert into public.items_pedido (
      pedido_id, pedido_promocion_id, promocion_version_id, promocion_componente_id,
      producto_id, presentacion_producto_id, nombre_producto_snapshot, nombre_presentacion_snapshot,
      unidad_snapshot, cantidad, modo_cantidad_snapshot, precio_neto_unitario_snapshot,
      precio_final_unitario_snapshot, promocion_total_original_clp, total_linea, total_final_administrativo
    )
    select v_pedido.id, v_grupo_id, i.promocion_version_id, i.promocion_componente_id,
      i.producto_id, i.presentacion_producto_id, i.nombre_producto_snapshot, i.nombre_presentacion_snapshot,
      i.unidad_snapshot, i.cantidad, i.modo_cantidad_snapshot, i.precio_neto_unitario_snapshot,
      i.precio_final_unitario_snapshot, i.promocion_total_original_clp, i.total_linea, i.total_final_administrativo
    from jsonb_populate_recordset(null::public.items_pedido, v_expansion -> 'lineas') i;
  end loop;

  if v_pedido.subtotal is distinct from (
    select sum(i.total_linea::numeric) from public.items_pedido i where i.pedido_id = v_pedido.id
  ) then
    raise exception 'SUBTOTAL_NO_CONCILIADO';
  end if;

  -- Cubrir también esperas de inserción y de los disparadores de las líneas.
  if not public.fecha_entrega_disponible(p_fecha_entrega, clock_timestamp()) then
    raise exception 'FECHA_ENTREGA_NO_DISPONIBLE';
  end if;

  v_resultado := jsonb_build_object('pedido_id', v_pedido.id, 'numero_pedido', v_pedido.numero_pedido,
    'estado', v_pedido.estado, 'subtotal', v_pedido.subtotal, 'costo_entrega', v_pedido.costo_entrega,
    'descuento', v_pedido.descuento, 'total', v_pedido.total);
  update operativo_privado.checkout_web_intentos i
  set pedido_id = v_pedido.id, resultado = v_resultado
  where i.clave_idempotencia = p_clave_idempotencia;
  return query select v_pedido.id, v_pedido.numero_pedido, v_pedido.estado,
    v_pedido.subtotal, v_pedido.costo_entrega, v_pedido.descuento, v_pedido.total;
end;
$checkout$;

create or replace function public.crear_pedido_desde_carrito(
  p_cliente_id uuid,
  p_direccion_cliente_id uuid,
  p_items jsonb,
  p_observacion text,
  p_clave_idempotencia uuid,
  p_fecha_entrega date,
  p_metodos_pago_previstos text[]
)
returns table(
  pedido_id uuid, numero_pedido text, estado public.estado_pedido,
  subtotal bigint, costo_entrega bigint, descuento bigint, total bigint
)
language sql security definer set search_path = pg_catalog
as $rpc$
  select * from operativo_privado.checkout_web_crear(
    p_cliente_id, p_direccion_cliente_id, p_items, p_observacion, p_clave_idempotencia, p_fecha_entrega, p_metodos_pago_previstos,
    '[]'::jsonb, true
  );
$rpc$;

create function public.crear_pedido_desde_carrito(
  p_cliente_id uuid,
  p_direccion_cliente_id uuid,
  p_items jsonb,
  p_observacion text,
  p_clave_idempotencia uuid,
  p_fecha_entrega date,
  p_metodos_pago_previstos text[],
  p_promociones jsonb
)
returns table(
  pedido_id uuid, numero_pedido text, estado public.estado_pedido,
  subtotal bigint, costo_entrega bigint, descuento bigint, total bigint
)
language sql security definer set search_path = pg_catalog
as $rpc$
  select * from operativo_privado.checkout_web_crear(
    p_cliente_id, p_direccion_cliente_id, p_items, p_observacion, p_clave_idempotencia, p_fecha_entrega, p_metodos_pago_previstos,
    p_promociones, false
  );
$rpc$;

revoke all on function operativo_privado.checkout_web_exigir_intento(),
  operativo_privado.checkout_web_crear(uuid,uuid,jsonb,text,uuid,date,text[],jsonb,boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[]),
  public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb) from public, anon, authenticated, service_role;
grant execute on function public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[]),
  public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb) to authenticated;

do $verificacion$
declare
  v_rol text;
  v_rpc regprocedure;
begin
  if (select count(*) from operativo_privado.checkout_web_configuracion
    where unica and not promociones_habilitadas) <> 1
    or exists (select 1 from operativo_privado.checkout_web_intentos) then
    raise exception 'CHECKOUT_ESTADO_INICIAL_INVALIDO';
  end if;
  if (select count(*) from operativo_privado.checkout_web_claves_historicas) <>
    (select count(*) from public.pedidos where canal_origen = 'web' and clave_idempotencia is not null)
    or (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'operativo_privado' and c.relrowsecurity and c.relowner = 'postgres'::regrole
        and c.relname in ('checkout_web_intentos', 'checkout_web_claves_historicas', 'checkout_web_configuracion')) <> 3 then
    raise exception 'CHECKOUT_REGISTROS_PRIVADOS_INVALIDOS';
  end if;
  if (select count(*) from pg_trigger
    where tgrelid = 'public.pedidos'::regclass and tgenabled = 'O'
      and tgname in ('checkout_web_exigir_reserva', 'checkout_web_proteger_clave')) <> 2 then
    raise exception 'CHECKOUT_GUARDIAS_INVALIDAS';
  end if;
  foreach v_rol in array array['anon','authenticated','service_role'] loop
    if has_table_privilege(v_rol, 'operativo_privado.checkout_web_intentos',
      'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_table_privilege(v_rol, 'operativo_privado.checkout_web_claves_historicas',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_table_privilege(v_rol, 'operativo_privado.checkout_web_configuracion',
        'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_function_privilege(v_rol, 'operativo_privado.checkout_web_exigir_intento()', 'EXECUTE')
      or has_function_privilege(v_rol, 'operativo_privado.checkout_web_crear(uuid,uuid,jsonb,text,uuid,date,text[],jsonb,boolean)', 'EXECUTE') then
      raise exception 'CHECKOUT_PERMISOS_PRIVADOS_INVALIDOS: %', v_rol;
    end if;
    foreach v_rpc in array array[
      'public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[])'::regprocedure,
      'public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)'::regprocedure
    ] loop
      if has_function_privilege(v_rol, v_rpc::oid, 'EXECUTE') is distinct from (v_rol = 'authenticated')
        or not exists (select 1 from pg_proc p where p.oid = v_rpc and p.prosecdef
          and p.proowner = 'postgres'::regrole and p.proconfig = array['search_path=pg_catalog']) then
        raise exception 'CHECKOUT_PERMISOS_RPC_INVALIDOS: % %', v_rol, v_rpc;
      end if;
    end loop;
  end loop;
end;
$verificacion$;

notify pgrst, 'reload schema';
commit;
