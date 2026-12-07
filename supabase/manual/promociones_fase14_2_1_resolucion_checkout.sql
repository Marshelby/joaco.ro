-- Hidro Leufú · gxmkrerhuuzeeupjliap · Fase 14.2.1
-- Aplicación manual, después de aprobar. Requiere Fases 13.1 a 14.1 instaladas.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '10s';

do $preflight$
begin
  if current_user <> 'postgres' then raise exception 'PREFLIGHT_REQUIERE_POSTGRES'; end if;
  if to_regprocedure('public.resolver_intento_checkout(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)') is not null
    then raise exception 'PREFLIGHT_RESOLUCION_YA_INSTALADA'; end if;

  -- SHA-256 sobre los cuerpos aprobados de 13.1 y 14.1 en UTF-8.
  -- Tanto el origen de las huellas como pg_proc.prosrc convierten CRLF a LF.
  if exists (
    select 1 from (values
      ('operativo_privado.checkout_web_crear(uuid,uuid,jsonb,text,uuid,date,text[],jsonb,boolean)', '669537d59f3b1906488040ac186e9f35d2d9ef842f8ba85061d98566d6ecfbd8', 'plpgsql', false, false),
      ('operativo_privado.checkout_web_exigir_intento()', 'a8c8169ed82db1877997bcfbf60ae6fb733df65b5923cbbed4c38b5c702e5b6b', 'plpgsql', true, false),
      ('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[])', 'e73d8e38309b64d0f81ddaeed4131ee156c7f9b0467c138fc108e64f90889e31', 'sql', true, true),
      ('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)', '58a4fae7eda13519f8abfe60334c67977a4feb6ac0597d9e680296331a67ad71', 'sql', true, true),
      ('public.recuperar_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)', 'b933b08322755be4386fb7cff146cd6d89d8051853c6b4568226cc465323f54c', 'plpgsql', true, true)
    ) e(firma, cuerpo_lf, lenguaje, definidor, ejecutable)
    left join pg_proc p on p.oid = to_regprocedure(e.firma)
    left join pg_language l on l.oid = p.prolang
    where encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') is distinct from e.cuerpo_lf
      or l.lanname::text is distinct from e.lenguaje
      or p.provolatile is distinct from 'v'
      or p.prosecdef is distinct from e.definidor
      or pg_get_userbyid(p.proowner) is distinct from 'postgres'
      or not coalesce(p.proconfig @> array['search_path=pg_catalog'], false)
      or (p.proname = 'checkout_web_crear' and not exists (
        select 1 from unnest(p.proconfig) cfg where lower(cfg) = 'timezone=utc'
      ))
      or has_function_privilege('authenticated', p.oid, 'EXECUTE') is distinct from e.ejecutable
      or has_function_privilege('anon', p.oid, 'EXECUTE')
      or has_function_privilege('service_role', p.oid, 'EXECUTE')
  ) then raise exception 'PREFLIGHT_CONTRATOS_CHECKOUT_DISTINTOS'; end if;

  if not exists (
    select 1 from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.conrelid = 'operativo_privado.checkout_web_intentos'::regclass
      and c.contype = 'p' and cardinality(c.conkey) = 1
      and a.attname = 'clave_idempotencia' and a.atttypid = 'uuid'::regtype
  ) or exists (
    select 1 from (values
      ('operativo_privado.checkout_web_intentos'),
      ('operativo_privado.checkout_web_claves_historicas')
    ) e(tabla)
    left join pg_class c on c.oid = to_regclass(e.tabla)
    where c.relrowsecurity is distinct from true
      or pg_get_userbyid(c.relowner) is distinct from 'postgres'
      or exists (
        select 1 from unnest(array['anon', 'authenticated', 'service_role']) rol
        where has_table_privilege(rol, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      )
  ) or exists (
    select 1 from operativo_privado.checkout_web_intentos where resultado is null or pedido_id is null
  ) or (
    select count(*) from pg_trigger
    where tgrelid = 'public.pedidos'::regclass
      and tgfoid = 'operativo_privado.checkout_web_exigir_intento()'::regprocedure
      and tgenabled in ('O', 'A')
      and ((tgname = 'checkout_web_exigir_reserva' and tgtype = 7)
        or (tgname = 'checkout_web_proteger_clave' and tgtype = 19))
  ) <> 2 then raise exception 'PREFLIGHT_REGISTRO_CHECKOUT_INCOMPATIBLE'; end if;
end;
$preflight$;

-- El motor aprobado comprueba solicitud antes de reutilizar la clave.
-- Su solicitud siempre contiene seis campos, incluso si sus valores son nulos.
-- La marca terminal usa el mismo PK y una solicitud vacía incompatible.
alter table operativo_privado.checkout_web_intentos
  add column descartado boolean not null default false,
  add constraint checkout_web_descartado_sin_pedido check (
    not descartado or (solicitud = '{}'::jsonb and pedido_id is null and resultado is null)
  );

create or replace function operativo_privado.checkout_web_exigir_intento()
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
      and i.cliente_id = new.cliente_id and i.pedido_id is null and not i.descartado
  ) then
    raise exception 'CHECKOUT_SIN_RESERVA';
  end if;
  return new;
end;
$guardia$;

create function public.resolver_intento_checkout(
  p_cliente_id uuid,
  p_direccion_cliente_id uuid,
  p_items jsonb,
  p_observacion text,
  p_clave_idempotencia uuid,
  p_fecha_entrega date,
  p_metodos_pago_previstos text[],
  p_promociones jsonb
)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog
as $resolucion$
declare
  v_actor uuid := auth.uid();
  v_intento operativo_privado.checkout_web_intentos%rowtype;
  v_resultado jsonb;
begin
  if v_actor is null then raise exception 'NO_AUTORIZADO'; end if;
  if p_clave_idempotencia is null then raise exception 'CLAVE_IDEMPOTENCIA_REQUERIDA'; end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'CHECKOUT_REQUIERE_READ_COMMITTED';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('checkout_web:' || p_clave_idempotencia::text, 0));

  perform 1 from public.clientes c where c.id = p_cliente_id and c.usuario_id = v_actor for share;
  if not found then raise exception 'NO_AUTORIZADO'; end if;

  select i.* into v_intento from operativo_privado.checkout_web_intentos i
  where i.clave_idempotencia = p_clave_idempotencia;
  if found then
    if v_intento.usuario_id is distinct from v_actor or v_intento.cliente_id is distinct from p_cliente_id then
      raise exception 'CLAVE_IDEMPOTENCIA_EN_USO';
    end if;
    if v_intento.descartado then return jsonb_build_object('descartado', true); end if;
    if v_intento.resultado is null then raise exception 'CHECKOUT_RESULTADO_INCOMPLETO'; end if;

    -- Ya existe un resultado bajo el bloqueo. El motor coteja la solicitud
    -- canónica y devuelve la respuesta original, incluso con promociones apagadas.
    select to_jsonb(r) into strict v_resultado
    from operativo_privado.checkout_web_crear(
      p_cliente_id, p_direccion_cliente_id, p_items, p_observacion, p_clave_idempotencia,
      p_fecha_entrega, p_metodos_pago_previstos, p_promociones, false
    ) r;
    return v_resultado;
  end if;

  if exists (
    select 1 from operativo_privado.checkout_web_claves_historicas h
    where h.clave_idempotencia = p_clave_idempotencia and h.cliente_id = p_cliente_id
  ) then raise exception 'CLAVE_HISTORICA_NO_VERIFICABLE'; end if;
  if exists (
    select 1 from operativo_privado.checkout_web_claves_historicas h where h.clave_idempotencia = p_clave_idempotencia
  ) or exists (
    select 1 from public.pedidos p where p.clave_idempotencia = p_clave_idempotencia
  ) then raise exception 'CLAVE_IDEMPOTENCIA_EN_USO'; end if;

  insert into operativo_privado.checkout_web_intentos (clave_idempotencia, usuario_id, cliente_id, solicitud, descartado)
  values (p_clave_idempotencia, v_actor, p_cliente_id, '{}'::jsonb, true);
  return jsonb_build_object('descartado', true);
end;
$resolucion$;

revoke all on function public.resolver_intento_checkout(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.resolver_intento_checkout(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)
  to authenticated;

do $verificacion$
declare
  v_rpc regprocedure := 'public.resolver_intento_checkout(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)'::regprocedure;
begin
  if not has_function_privilege('authenticated', v_rpc, 'EXECUTE')
    or has_function_privilege('anon', v_rpc, 'EXECUTE')
    or has_function_privilege('service_role', v_rpc, 'EXECUTE')
    or not exists (
      select 1 from pg_proc p where p.oid = v_rpc and p.prosecdef
        and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig @> array['search_path=pg_catalog']
    )
    or not exists (
      select 1 from pg_constraint where conrelid = 'operativo_privado.checkout_web_intentos'::regclass
        and conname = 'checkout_web_descartado_sin_pedido' and convalidated
    )
    or exists (select 1 from operativo_privado.checkout_web_intentos where descartado)
    or (select encode(sha256(convert_to(replace(prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex')
        from pg_proc where oid = 'operativo_privado.checkout_web_exigir_intento()'::regprocedure)
      is distinct from 'd83a5549c242d5d8fb1bd2c62a39196725d77ded83f49586f3fe1995114430e2'
  then raise exception 'VERIFICACION_RESOLUCION_CHECKOUT'; end if;
end;
$verificacion$;

notify pgrst, 'reload schema';
commit;
