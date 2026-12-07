-- Hidro Leufú · gxmkrerhuuzeeupjliap
-- Aplicar manualmente en el proyecto indicado, previa aprobación.
-- Proyecta la foto actual del catálogo incluso si el producto histórico está inactivo.
-- Conserva los filtros de titularidad, el propietario y los permisos de la RPC existente.
begin;
set local lock_timeout = '10s';

do $preflight$
begin
  if to_regprocedure('public.leer_promociones_pedido_cliente(uuid[])') is null then
    raise exception 'FALTA_RPC_HISTORICA_DE_PROMOCIONES';
  end if;
end;
$preflight$;

create or replace function public.leer_promociones_pedido_cliente(p_pedidos uuid[])
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', g.id, 'pedidoId', p.id, 'versionId', v.id, 'nombre', v.nombre,
    'versionCandidataId', candidata.id, 'portadaId', portada.clave,
    'unidades', g.unidades, 'originalPack', v.total_original_clp::text,
    'precioPack', v.total_promocional_clp::text, 'subtotal', g.total_promocional_clp::text,
    'ahorro', (g.total_original_clp - g.total_promocional_clp)::text,
    'componentes', detalle.componentes
  ) order by p.id, g.id), '[]'::jsonb)
  from public.pedidos p
  join public.clientes c on c.id = p.cliente_id and c.activo and c.usuario_id = (select auth.uid())
  join public.pedido_promociones g on g.pedido_id = p.id
  join public.promocion_versiones v on v.id = g.promocion_version_id
  join public.promociones promo on promo.id = v.promocion_id
  left join public.promocion_versiones candidata on candidata.id = promo.version_activa_id
    and candidata.promocion_id = promo.id and candidata.publicada and candidata.id <> v.id
  left join public.promocion_portadas portada on portada.version_id = v.id and portada.promocion_id = v.promocion_id
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'nombre', i.nombre_producto_snapshot, 'presentacion', i.nombre_presentacion_snapshot,
      'unidad', i.unidad_snapshot, 'modoCantidad', i.modo_cantidad_snapshot, 'cantidad', i.cantidad,
      'contenidoPresentacion', comp.cantidad_presentacion_snapshot,
      'rutaImagen', producto.ruta_imagen
    ) order by comp.posicion, i.id), '[]'::jsonb) as componentes
    from public.items_pedido i
    left join public.productos producto on producto.id = i.producto_id
    left join public.promocion_componentes comp on comp.id = i.promocion_componente_id and comp.promocion_version_id = v.id
    where i.pedido_id = p.id and i.pedido_promocion_id = g.id and i.promocion_version_id = v.id
  ) detalle
  where (select auth.uid()) is not null and not (select coalesce(public.es_admin(), false))
    and cardinality(p_pedidos) between 1 and 100 and p.id = any(p_pedidos);
$$;

commit;
