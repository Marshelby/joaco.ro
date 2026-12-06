-- Hidro Leufú · gxmkrerhuuzeeupjliap · Fase 11.4.
-- Aplicación manual tras aprobación. Depende de las fases 08.1 y 11.1.
begin;

create table if not exists public.promocion_portadas (
  promocion_id uuid primary key references public.promociones(id) on delete cascade,
  version_id uuid not null,
  publicada boolean not null default true check (publicada),
  plantilla text not null check (plantilla in ('superpack1', 'superpack2', 'superpack3', 'superpack4')),
  clave uuid not null unique default gen_random_uuid(),
  imagen bytea not null check (
    octet_length(imagen) between 20 and 524288
    and substring(imagen from 1 for 4) = decode('52494646', 'hex')
    and substring(imagen from 9 for 4) = decode('57454250', 'hex')
  ),
  foreign key (version_id, promocion_id, publicada)
    references public.promocion_versiones(id, promocion_id, publicada)
);

alter table public.promocion_portadas enable row level security;
revoke all on public.promocion_portadas from public, anon, authenticated, service_role;

create or replace function public.leer_seleccion_portada(p_promocion uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select portada.plantilla
  from public.promocion_portadas portada
  where portada.promocion_id = p_promocion and public.es_admin();
$$;

create or replace function public.establecer_portada_promocion(
  p_promocion uuid, p_version uuid, p_plantilla text, p_webp text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.es_admin() is not true then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_webp is null or length(p_webp) > 699052 then
    raise exception 'Tamaño de portada inválido' using errcode = '22023';
  end if;

  -- Serializa la escritura con cambios de versión activa.
  perform 1 from public.promociones
  where id = p_promocion and version_activa_id = p_version
  for update;
  if not found then return false; end if;

  insert into public.promocion_portadas (promocion_id, version_id, plantilla, imagen)
  values (p_promocion, p_version, p_plantilla, decode(p_webp, 'base64'))
  on conflict (promocion_id) do update
    set version_id = excluded.version_id, plantilla = excluded.plantilla,
        imagen = excluded.imagen, clave = excluded.clave;
  return true;
end;
$$;

revoke all on function public.leer_seleccion_portada(uuid) from public, anon, authenticated, service_role;
revoke all on function public.establecer_portada_promocion(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.leer_seleccion_portada(uuid) to authenticated;
grant execute on function public.establecer_portada_promocion(uuid, uuid, text, text) to authenticated;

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
      'componentes', detalle.componentes,
      'portada_publica', portada.clave
    ) order by v.nombre, v.id
  ), '[]'::jsonb)
  from public.promociones p
  join public.promocion_versiones v
    on v.id = p.version_activa_id and v.promocion_id = p.id and v.publicada
  left join public.promocion_portadas portada
    on portada.promocion_id = p.id and portada.version_id = v.id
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

create or replace function public.leer_portada_publica(p_clave uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(portada.imagen, 'base64')
  from public.promocion_portadas portada
  where portada.clave = p_clave
    and public.listar_promociones_publicas() @> jsonb_build_array(
      jsonb_build_object('portada_publica', p_clave)
    );
$$;

revoke all on function public.leer_portada_publica(uuid) from public, anon, authenticated, service_role;
grant execute on function public.leer_portada_publica(uuid) to anon, authenticated;

commit;
