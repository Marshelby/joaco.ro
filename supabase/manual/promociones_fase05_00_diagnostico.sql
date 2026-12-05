-- Hidro Leufú · Fase 05/14 · Solo lectura en gxmkrerhuuzeeupjliap.
begin transaction read only;
set local search_path=pg_catalog;

-- Cotejar versiones instaladas, propietarios, privilegios y cuerpos con el
-- parche antes de ejecutar el incremental. El nombre postgres es compartido
-- por proyectos: verificar la referencia en el panel de Supabase.
select current_user as rol, current_database() as base, current_setting('server_version') as version;

select p.oid::regprocedure as firma, pg_get_userbyid(p.proowner) as propietario,
  p.proacl as permisos, md5(p.prosrc) as huella_cuerpo, pg_get_functiondef(p.oid) as definicion
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('public','operativo_privado') and p.proname in (
  'promocion_cotizar_pack','promocion_expandir_packs','promocion_conciliar_grupo_pedido',
  'importe_preparacion_ruta','total_proporcional_autorizado','confirmar_producto_preparado',
  'guardar_avance_producto_preparado','cerrar_preparacion_autorizada','confirmar_preparacion_ruta',
  'resolver_pedido_sin_stock','registrar_entrega_fallida','operar_entrega_asignada',
  'confirmar_entrega_todo_correcto','confirmar_entrega_hubo_diferencias','corregir_venta_entregada_administrativo',
  'procesar_beneficio_pedido_entregado','validar_aplicacion_pago'
)
order by p.oid::regprocedure::text;

select t.tgrelid::regclass as tabla, t.tgenabled as habilitado, pg_get_triggerdef(t.oid) as definicion
from pg_trigger t
where not t.tgisinternal and t.tgrelid in (
  to_regclass('public.pedidos'),to_regclass('public.items_pedido'),
  to_regclass('public.preparacion_items_pedido'),to_regclass('public.pedido_promociones'),
  to_regclass('public.aplicaciones_pago'),to_regclass('public.correcciones_venta_entregada'),
  to_regclass('operativo_privado.entregas_definitivas')
)
order by t.tgrelid::regclass::text,t.tgname;

select count(*) as agrupaciones_ya_asignadas from public.pedido_promociones;

commit;
