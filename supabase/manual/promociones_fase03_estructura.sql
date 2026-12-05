-- FASE 03/14 · Estructura aditiva de Promociones · gxmkrerhuuzeeupjliap
-- Ejecutar manualmente después de revisar promociones_fase03_diagnostico.sql.
-- La aplicación deberá habilitar la venta promocional en fases posteriores.
-- Correr con un rol de mantenimiento de confianza que pueda ver todas las filas
-- bajo RLS. Ese rol quedará como propietario de las tablas y funciones nuevas.
-- Sin backfill. Lock timeout de 5 s para el DDL sobre las tablas existentes.
begin;
set local lock_timeout = '5s';
set local search_path = pg_catalog;

create table public.promociones (
  id uuid primary key default gen_random_uuid(),
  version_activa_id uuid,
  creada_en timestamptz not null default now()
);

create table public.promocion_versiones (
  id uuid primary key default gen_random_uuid(),
  promocion_id uuid not null references public.promociones(id) on delete restrict,
  numero integer not null check (numero > 0),
  nombre text not null check (btrim(nombre) <> ''),
  descripcion text,
  modalidad text not null,
  descuento_porcentaje numeric,
  precio_final_configurado_clp bigint,
  total_original_clp bigint check (total_original_clp >= 0),
  total_promocional_clp bigint check (total_promocional_clp >= 0),
  creada_en timestamptz not null default now(),
  publicada_en timestamptz,
  publicada boolean generated always as (publicada_en is not null) stored,
  revision_componentes bigint not null default 0,
  unique (promocion_id, numero),
  unique (id, promocion_id, publicada),
  unique (id, publicada),
  constraint promocion_versiones_modalidad_check check (
    (modalidad = 'porcentaje' and descuento_porcentaje is not null
      and descuento_porcentaje > 0 and descuento_porcentaje < 100
      and precio_final_configurado_clp is null)
    or
    (modalidad = 'precio_final' and descuento_porcentaje is null
      and precio_final_configurado_clp is not null and precio_final_configurado_clp > 0)
  ),
  constraint promocion_versiones_publicacion_check check (
    publicada_en is null or (
      total_original_clp is not null and total_promocional_clp is not null
      and total_promocional_clp > 0 and total_promocional_clp <= total_original_clp
      and case modalidad
        when 'precio_final' then total_promocional_clp = precio_final_configurado_clp
        when 'porcentaje' then total_promocional_clp =
          round(total_original_clp * (100 - descuento_porcentaje) * 0.01)
        else false
      end
    )
  )
);

-- NULL desactiva la promoción, sin tocar la última versión publicada.
alter table public.promociones
  add column requiere_version_publicada boolean generated always as (true) stored,
  add constraint promociones_version_activa_fk
    foreign key (version_activa_id, id, requiere_version_publicada)
    references public.promocion_versiones(id, promocion_id, publicada) on delete restrict;

create index promociones_activas_idx on public.promociones (version_activa_id)
  where version_activa_id is not null;

create table public.promocion_componentes (
  id uuid primary key default gen_random_uuid(),
  promocion_version_id uuid not null references public.promocion_versiones(id) on delete restrict,
  posicion integer not null check (posicion > 0),
  presentacion_producto_id uuid not null references public.presentaciones_producto(id) on delete restrict,
  producto_id uuid not null references public.productos(id) on delete restrict,
  nombre_producto_snapshot text not null check (btrim(nombre_producto_snapshot) <> ''),
  nombre_presentacion_snapshot text not null check (btrim(nombre_presentacion_snapshot) <> ''),
  unidad_snapshot text not null check (btrim(unidad_snapshot) <> ''),
  modo_cantidad_snapshot text not null
    check (modo_cantidad_snapshot in ('kg_fraccionable', 'presentacion_cerrada', 'unidad')),
  cantidad_presentacion_snapshot numeric not null check (
    cantidad_presentacion_snapshot between 0.001 and 999999999.999
    and cantidad_presentacion_snapshot = trunc(cantidad_presentacion_snapshot, 3)
  ),
  -- numeric sin coerción previa para rechazar fracciones de milésima.
  cantidad numeric not null check (
    cantidad between 0.001 and 999999999.999 and cantidad = trunc(cantidad, 3)
    and (modo_cantidad_snapshot = 'kg_fraccionable' or cantidad = trunc(cantidad))
  ),
  precio_neto_unitario_original_clp bigint not null check (precio_neto_unitario_original_clp >= 0),
  precio_final_unitario_original_clp bigint not null
    check (precio_final_unitario_original_clp >= precio_neto_unitario_original_clp),
  total_original_clp bigint not null check (
    total_original_clp = round(cantidad * precio_final_unitario_original_clp)
  ),
  total_promocional_clp bigint check (total_promocional_clp between 0 and total_original_clp),
  unique (promocion_version_id, posicion),
  unique (id, promocion_version_id)
);

create index promocion_componentes_presentacion_idx
  on public.promocion_componentes (presentacion_producto_id);
create index promocion_componentes_producto_idx on public.promocion_componentes (producto_id);

create table public.pedido_promociones (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos(id) on delete restrict,
  promocion_version_id uuid not null,
  requiere_version_publicada boolean generated always as (true) stored,
  unidades bigint not null check (unidades between 1 and 999999999999),
  total_original_clp bigint not null check (total_original_clp >= 0),
  total_promocional_clp bigint not null check (total_promocional_clp between 1 and total_original_clp),
  creada_en timestamptz not null default now(),
  unique (id, pedido_id, promocion_version_id),
  foreign key (promocion_version_id, requiere_version_publicada)
    references public.promocion_versiones(id, publicada) on delete restrict
);

create index pedido_promociones_pedido_idx on public.pedido_promociones (pedido_id);
create index pedido_promociones_version_idx on public.pedido_promociones (promocion_version_id);

alter table public.items_pedido
  add column pedido_promocion_id uuid,
  add column promocion_version_id uuid,
  add column promocion_componente_id uuid,
  add column promocion_total_original_clp bigint,
  add constraint items_pedido_promocion_completa_check check (
    (pedido_promocion_id is null and promocion_version_id is null
      and promocion_componente_id is null and promocion_total_original_clp is null)
    or
    (pedido_promocion_id is not null and promocion_version_id is not null
      and promocion_componente_id is not null and promocion_total_original_clp is not null
      and promocion_total_original_clp >= total_linea
      and cantidad between 0.001 and 999999999.999
      and total_final_administrativo is not null and total_final_administrativo = total_linea)
  ),
  add constraint items_pedido_grupo_promocion_fk
    foreign key (pedido_promocion_id, pedido_id, promocion_version_id)
    references public.pedido_promociones(id, pedido_id, promocion_version_id) on delete restrict,
  add constraint items_pedido_componente_promocion_fk
    foreign key (promocion_componente_id, promocion_version_id)
    references public.promocion_componentes(id, promocion_version_id) on delete restrict;

create unique index items_pedido_promocion_componente_uidx
  on public.items_pedido (pedido_promocion_id, promocion_componente_id)
  where pedido_promocion_id is not null;
create index items_pedido_componente_promocion_idx
  on public.items_pedido (promocion_componente_id, promocion_version_id)
  where promocion_componente_id is not null;

-- Un borrador se publica mediante UPDATE después de cargar sus componentes.
-- Se serializan escritura y publicación modificando la misma fila de versión.
create function public.promocion_proteger_version()
returns trigger language plpgsql security definer set search_path = pg_catalog set row_security = off as $$
declare
  componentes bigint;
  con_precio bigint;
  original numeric;
  promocional numeric;
begin
  if tg_op = 'INSERT' then
    if new.publicada_en is not null then
      raise exception 'La versión debe crearse como borrador';
    end if;
    return new;
  end if;
  if old.publicada_en is not null then
    raise exception 'La versión publicada es inmutable';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if new.id is distinct from old.id or new.promocion_id is distinct from old.promocion_id then
    raise exception 'La identidad de la versión es inmutable';
  end if;
  if new.publicada_en is not null then
    select count(*), count(c.total_promocional_clp), sum(c.total_original_clp), sum(c.total_promocional_clp)
      into componentes, con_precio, original, promocional
      from public.promocion_componentes c where c.promocion_version_id = old.id;
    if componentes = 0 or con_precio <> componentes
      or original is distinct from new.total_original_clp
      or promocional is distinct from new.total_promocional_clp then
      raise exception 'La composición publicada debe cuadrar con los totales de la versión';
    end if;
    -- Bloquea cambios de pertenencia de las presentaciones durante la publicación.
    perform p.id
      from public.presentaciones_producto p
      join public.promocion_componentes c on c.presentacion_producto_id = p.id
     where c.promocion_version_id = old.id
     order by p.id
     for share of p;
    if exists (
      select 1 from public.promocion_componentes c
      join public.presentaciones_producto p on p.id = c.presentacion_producto_id
      where c.promocion_version_id = old.id and p.producto_id <> c.producto_id
    ) then
      raise exception 'Una presentación ya no pertenece al producto de la versión';
    end if;
    new.publicada_en := statement_timestamp();
  end if;
  return new;
end;
$$;

create trigger promocion_proteger_version
before insert or update or delete on public.promocion_versiones
for each row execute function public.promocion_proteger_version();

create function public.promocion_proteger_componente()
returns trigger language plpgsql set search_path = pg_catalog as $$
declare
  version_id uuid;
begin
  if tg_op = 'DELETE' then
    version_id := old.promocion_version_id;
  else
    version_id := new.promocion_version_id;
  end if;
  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id or new.promocion_version_id is distinct from old.promocion_version_id then
      raise exception 'La identidad del componente es inmutable';
    end if;
  end if;

  update public.promocion_versiones v
     set revision_componentes = v.revision_componentes + 1
   where v.id = version_id and v.publicada_en is null;
  if not found then
    raise exception 'Los componentes requieren una versión en borrador';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  if not exists (
    select 1 from public.presentaciones_producto p
    where p.id = new.presentacion_producto_id and p.producto_id = new.producto_id
  ) then
    raise exception 'La presentación debe pertenecer al producto indicado';
  end if;
  return new;
end;
$$;

create trigger promocion_proteger_componente
before insert or update or delete on public.promocion_componentes
for each row execute function public.promocion_proteger_componente();

-- Los grupos guardan un resumen conciliable. El importe computable del pedido
-- se registra una sola vez, en total_linea de cada componente físico.
-- El original se redondea por componente de un pack y luego se escala por packs.
-- Las asignaciones por pack se almacenan como CLP enteros. El algoritmo de
-- reparto proporcional y el tratamiento del residuo quedan para la Fase 04.
comment on table public.pedido_promociones is
  'Aplicación comercial y totales de control en CLP. Los cargos están en items_pedido.total_linea.';
comment on column public.items_pedido.promocion_total_original_clp is
  'Importe original de referencia en CLP para toda la línea. El importe aplicado está en total_linea.';

-- La compra y su edición quedan reservadas al propietario de pedido_promociones.
-- Las futuras RPC deben autorizar al actor y bloquear el pedido antes de tocar grupos/líneas.
-- Crear o editar en recibido y, si corresponde, confirmar al final de la transacción.
create function public.promocion_exigir_pedido_editable(p_pedido_id uuid)
returns void language plpgsql set search_path = pg_catalog as $$
begin
  if current_user::text is distinct from (
    select pg_get_userbyid(c.relowner) from pg_class c
    where c.oid = 'public.pedido_promociones'::regclass
  ) then
    raise exception 'La modificación promocional requiere una operación autorizada'
      using errcode = '42501';
  end if;

  perform 1 from public.pedidos p
   where p.id = p_pedido_id and p.estado = 'recibido'
   for update;
  if not found then
    raise exception 'Solo se puede modificar la compra promocional en un pedido recibido';
  end if;
  if exists (
    select 1 from public.historial_estados_pedido h
    where h.pedido_id = p_pedido_id and h.estado_nuevo <> 'recibido'
  ) then
    raise exception 'El pedido ya salió del estado recibido y su compra promocional está congelada';
  end if;
end;
$$;

create function public.promocion_proteger_grupo_pedido()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' then
    perform public.promocion_exigir_pedido_editable(old.pedido_id);
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if row(new.id, new.pedido_id, new.promocion_version_id, new.creada_en) is distinct from
       row(old.id, old.pedido_id, old.promocion_version_id, old.creada_en) then
      raise exception 'La identidad del grupo promocional es inmutable';
    end if;
  end if;

  perform public.promocion_exigir_pedido_editable(new.pedido_id);
  -- Operar en numeric y comparar ambos productos con los importes bigint declarados.
  -- El tope de cantidad es técnico: el rango de items_pedido.cantidad.
  if not exists (
    select 1 from public.promocion_versiones v
     where v.id = new.promocion_version_id and v.publicada
       and v.total_original_clp::numeric * new.unidades = new.total_original_clp
       and v.total_promocional_clp::numeric * new.unidades = new.total_promocional_clp
  ) or exists (
    select 1 from public.promocion_componentes c
     where c.promocion_version_id = new.promocion_version_id
       and c.cantidad * new.unidades > 999999999.999
  ) then
    raise exception 'Los packs exceden el rango físico o sus importes difieren de la versión';
  end if;
  return new;
end;
$$;

create trigger promocion_proteger_grupo_pedido
before insert or update or delete on public.pedido_promociones
for each row execute function public.promocion_proteger_grupo_pedido();

-- Los ítems normales conservan su DML. Las correcciones de lo preparado,
-- entregado o reconocido se registrarán en sus estructuras operativas con
-- referencia al ítem pactado. Las reglas de parcialidad se definirán después.
create function public.promocion_proteger_linea_pedido()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  if tg_op = 'DELETE' then
    perform public.promocion_exigir_pedido_editable(old.pedido_id);
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if row(new.id, new.pedido_id, new.pedido_promocion_id,
           new.promocion_version_id, new.promocion_componente_id) is distinct from
       row(old.id, old.pedido_id, old.pedido_promocion_id,
           old.promocion_version_id, old.promocion_componente_id) then
      raise exception 'La identidad promocional de una línea se fija al insertarla';
    end if;
    if new is not distinct from old then
      return new;
    end if;
  end if;

  perform public.promocion_exigir_pedido_editable(new.pedido_id);
  return new;
end;
$$;

create trigger promocion_proteger_alta_linea
after insert on public.items_pedido
for each row when (new.pedido_promocion_id is not null)
execute function public.promocion_proteger_linea_pedido();

create trigger promocion_proteger_cambio_linea
after update on public.items_pedido
for each row when (old.pedido_promocion_id is not null or new.pedido_promocion_id is not null)
execute function public.promocion_proteger_linea_pedido();

create trigger promocion_proteger_baja_linea
after delete on public.items_pedido
for each row when (old.pedido_promocion_id is not null)
execute function public.promocion_proteger_linea_pedido();

-- Validar el estado final de la agrupación desde ambos lados. La FK inmediata
-- exige borrar primero los ítems y después su grupo, dentro de la transacción.
create function public.promocion_conciliar_grupo_pedido()
returns trigger language plpgsql security definer set search_path = pg_catalog set row_security = off as $$
declare
  grupo_id uuid;
  grupo public.pedido_promociones%rowtype;
begin
  if tg_table_name = 'pedido_promociones' then
    grupo_id := new.id;
  elsif tg_op = 'DELETE' then
    grupo_id := old.pedido_promocion_id;
  else
    grupo_id := new.pedido_promocion_id;
  end if;

  select g.* into grupo from public.pedido_promociones g where g.id = grupo_id;
  if not found then
    return null; -- Grupo eliminado. La FK impide dejar ítems huérfanos.
  end if;

  -- La unicidad y las FK aseguran como máximo una línea por componente y grupo.
  -- Conciliar cada original y cada cargo evita compensaciones entre componentes.
  if exists (
    select 1 from public.promocion_componentes c
    left join public.items_pedido i
      on i.pedido_promocion_id = grupo.id and i.promocion_componente_id = c.id
    where c.promocion_version_id = grupo.promocion_version_id
      and (
        i.id is null
        or i.producto_id is distinct from c.producto_id
        or i.presentacion_producto_id is distinct from c.presentacion_producto_id
        or i.nombre_producto_snapshot is distinct from c.nombre_producto_snapshot
        or i.nombre_presentacion_snapshot is distinct from c.nombre_presentacion_snapshot
        or i.unidad_snapshot is distinct from c.unidad_snapshot
        or i.modo_cantidad_snapshot is distinct from c.modo_cantidad_snapshot
        or i.cantidad is distinct from c.cantidad * grupo.unidades
        or i.precio_neto_unitario_snapshot is distinct from c.precio_neto_unitario_original_clp
        or i.precio_final_unitario_snapshot is distinct from c.precio_final_unitario_original_clp
        or i.promocion_total_original_clp is distinct from c.total_original_clp::numeric * grupo.unidades
        or i.total_linea is distinct from c.total_promocional_clp::numeric * grupo.unidades
      )
  ) then
    raise exception 'Cada línea debe corresponder al componente publicado y a los packs del grupo';
  end if;
  return null;
end;
$$;

create constraint trigger promocion_conciliar_grupo_pedido
after insert or update on public.pedido_promociones
deferrable initially deferred for each row execute function public.promocion_conciliar_grupo_pedido();

create constraint trigger promocion_conciliar_alta_cambio_linea
after insert or update on public.items_pedido
deferrable initially deferred for each row when (new.pedido_promocion_id is not null)
execute function public.promocion_conciliar_grupo_pedido();

create constraint trigger promocion_conciliar_baja_linea
after delete on public.items_pedido
deferrable initially deferred for each row when (old.pedido_promocion_id is not null)
execute function public.promocion_conciliar_grupo_pedido();

-- TRUNCATE puede omitir los triggers por fila, incluido con CASCADE.
-- En READ COMMITTED la consulta usa una vista actual tras el bloqueo exclusivo
-- de TRUNCATE. Las tablas nuevas vacías no impiden el mantenimiento existente.
create function public.promocion_proteger_truncate()
returns trigger language plpgsql security definer set search_path = pg_catalog set row_security = off as $$
declare
  hay_registros boolean;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'TRUNCATE requiere READ COMMITTED para comprobar el historial promocional';
  end if;

  if tg_relid = 'public.items_pedido'::regclass then
    select exists (select 1 from public.items_pedido i where i.pedido_promocion_id is not null)
      into hay_registros;
  else
    execute format('select exists (select 1 from %I.%I)', tg_table_schema, tg_table_name)
      into hay_registros;
  end if;

  if hay_registros then
    raise exception 'TRUNCATE bloqueado para proteger los registros promocionales';
  end if;
  return null;
end;
$$;

create trigger promociones_no_truncar
before truncate on public.promociones
for each statement execute function public.promocion_proteger_truncate();
create trigger promocion_versiones_no_truncar
before truncate on public.promocion_versiones
for each statement execute function public.promocion_proteger_truncate();
create trigger promocion_componentes_no_truncar
before truncate on public.promocion_componentes
for each statement execute function public.promocion_proteger_truncate();
create trigger pedido_promociones_no_truncar
before truncate on public.pedido_promociones
for each statement execute function public.promocion_proteger_truncate();
create trigger items_pedido_promocion_no_truncar
before truncate on public.items_pedido
for each statement execute function public.promocion_proteger_truncate();

alter table public.promociones enable row level security;
alter table public.promocion_versiones enable row level security;
alter table public.promocion_componentes enable row level security;
alter table public.pedido_promociones enable row level security;

revoke all on public.promociones, public.promocion_versiones, public.promocion_componentes,
  public.pedido_promociones from public, anon, authenticated, service_role;
grant select, insert, update on public.promociones to authenticated;
grant select, insert, update, delete on public.promocion_versiones, public.promocion_componentes to authenticated;
grant select on public.pedido_promociones to authenticated;
grant select on public.pedido_promociones to service_role;

create policy promociones_administracion on public.promociones
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy promocion_versiones_administracion on public.promocion_versiones
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy promocion_componentes_administracion on public.promocion_componentes
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy pedido_promociones_lectura_admin on public.pedido_promociones
  for select to authenticated using ((select public.es_admin()));

revoke all on function public.promocion_proteger_version(),
  public.promocion_proteger_componente(), public.promocion_proteger_grupo_pedido(),
  public.promocion_exigir_pedido_editable(uuid), public.promocion_proteger_linea_pedido(),
  public.promocion_conciliar_grupo_pedido(), public.promocion_proteger_truncate()
  from public, anon, authenticated, service_role;

commit;
