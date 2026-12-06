-- Hidro Leufú · gxmkrerhuuzeeupjliap · Fase 11.1.
-- Aplicación manual tras revisión. Depende de las fases 03, 04, 07 y 09.
begin;

create or replace function public.listar_promociones_publicas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'nombre', v.nombre,
      'descripcion', v.descripcion,
      'total_original_clp', v.total_original_clp::text,
      'total_promocional_clp', v.total_promocional_clp::text,
      'ahorro_clp', (v.total_original_clp - v.total_promocional_clp)::text,
      'componentes', detalle.componentes
    ) order by v.nombre, v.id
  ), '[]'::jsonb)
  from public.promociones p
  join public.promocion_versiones v
    on v.id = p.version_activa_id and v.promocion_id = p.id and v.publicada
  cross join lateral (
    select
      coalesce(bool_and(
        pr.activo is true and pr.disponible is true
        and ca.activa is true and pp.activa is true
        and pp.cantidad is not distinct from c.cantidad_presentacion_snapshot
        and pp.unidad is not distinct from c.unidad_snapshot
        and c.modo_cantidad_snapshot is not distinct from case
          when public.es_presentacion_kg_fraccionable(pp.unidad, pp.cantidad, pp.nombre) then 'kg_fraccionable'
          when lower(pp.nombre) ~ '(saco|malla|caja|paquete|docena)' then 'presentacion_cerrada'
          else 'unidad'
        end
      ), false) as disponible,
      jsonb_agg(jsonb_build_object(
        'nombre', c.nombre_producto_snapshot,
        'presentacion', c.nombre_presentacion_snapshot,
        'cantidad', c.cantidad,
        'contenido_presentacion', c.cantidad_presentacion_snapshot,
        'unidad', c.unidad_snapshot,
        'modo_cantidad', c.modo_cantidad_snapshot,
        'precio_original_unitario_clp', c.precio_final_unitario_original_clp::text,
        'total_original_clp', c.total_original_clp::text,
        'total_promocional_clp', c.total_promocional_clp::text,
        'ahorro_clp', (c.total_original_clp - c.total_promocional_clp)::text,
        'imagen', case
          when pr.ruta_imagen ~ '^(/products/|https://gxmkrerhuuzeeupjliap\.supabase\.co/storage/v1/object/public/imagenes-productos/)([[:alnum:]_.-]+/)*[[:alnum:]_.-]+\.(webp|png|jpe?g)$'
            and pr.ruta_imagen !~ '/\.{1,2}/'
          then pr.ruta_imagen
        end
      ) order by c.posicion) as componentes
    from public.promocion_componentes c
    left join public.productos pr on pr.id = c.producto_id
    left join public.categorias ca on ca.id = pr.categoria_id
    left join public.presentaciones_producto pp
      on pp.id = c.presentacion_producto_id and pp.producto_id = pr.id
    where c.promocion_version_id = v.id
  ) detalle
  where detalle.disponible
    and v.total_promocional_clp > 0
    and v.total_promocional_clp < v.total_original_clp;
$$;

revoke all on function public.listar_promociones_publicas() from public, anon, authenticated, service_role;
grant execute on function public.listar_promociones_publicas() to anon, authenticated;

commit;
