-- Hidro Leufú (gxmkrerhuuzeeupjliap). Aplicar después de 13.1 y 13.2.
begin;
set local search_path = pg_catalog;

do $fase13_3$
declare
  objetivo constant regprocedure := to_regprocedure('public.guardar_y_aceptar_pedido_recibido(uuid,timestamptz,jsonb)');
  contrato record;
  contrato_final record;
  definicion text;
  actualizada text;
  anterior text := $anterior$
        and d.ambito = 'comercial' for share;
    if not found or direccion.latitud is null or direccion.longitud is null
$anterior$;
  nuevo text := $nuevo$
        and (
          d.ambito = 'comercial'
          or (pedido.canal_origen = 'web' and not cambiar_cliente
            and d.ambito = 'personal' and d.zona_entrega_id is not null)
        ) for share;
    if not found or direccion.latitud is null or direccion.longitud is null
$nuevo$;
begin
  if to_regprocedure('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[])') is null
    or to_regprocedure('public.crear_pedido_desde_carrito(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)') is null
    or to_regclass('operativo_privado.checkout_web_configuracion') is null
    or to_regclass('operativo_privado.checkout_web_intentos') is null
    or to_regprocedure('public.leer_promociones_pedido_cliente(uuid[])') is null
    or to_regprocedure('public.leer_portada_pedido_cliente(uuid)') is null then
    raise exception 'PREFLIGHT_FASES_13_1_13_2_REQUERIDAS';
  end if;

  select p.proowner, p.proacl, p.prosecdef, p.proconfig into contrato
  from pg_proc p where p.oid = objetivo;
  if not found or contrato.proowner is distinct from 'postgres'::regrole::oid
    or contrato.prosecdef is distinct from true
    or contrato.proconfig is distinct from array['search_path=pg_catalog']
    or (select array_agg(a::text order by a::text) from unnest(contrato.proacl) a)
      is distinct from array['authenticated=X/postgres', 'postgres=X/postgres']
    or has_function_privilege('anon', objetivo, 'EXECUTE')
    or has_function_privilege('service_role', objetivo, 'EXECUTE') then
    raise exception 'PREFLIGHT_CONTRATO_ACEPTACION_DISTINTO';
  end if;

  -- La evidencia auditada y los fragmentos se comparan con saltos LF.
  definicion := replace(pg_get_functiondef(objetivo), E'\r\n', E'\n');
  anterior := replace(anterior, E'\r\n', E'\n');
  nuevo := replace(nuevo, E'\r\n', E'\n');
  if encode(sha256(convert_to(definicion, 'UTF8')), 'hex')
    is distinct from '62d8617faa4b26a2e50f0b9e2f8748e4541d68295a26a5e3dcfd73e8cb1f00c5'
    or (length(definicion) - length(replace(definicion, anterior, ''))) <> length(anterior) then
    raise exception 'PREFLIGHT_DEFINICION_ACEPTACION_DISTINTA';
  end if;

  -- El cliente, la titularidad, la georreferenciación y la zona activa
  -- se validan en el bloque existente. Las ubicaciones comerciales
  -- siguen disponibles bajo las condiciones de Fase 10.2.
  actualizada := replace(definicion, anterior, nuevo);
  execute actualizada;

  select p.proowner, p.proacl, p.prosecdef, p.proconfig into contrato_final
  from pg_proc p where p.oid = objetivo;
  if not found or contrato_final is distinct from contrato
    or replace(pg_get_functiondef(objetivo), E'\r\n', E'\n') is distinct from actualizada
    or not has_function_privilege('authenticated', objetivo, 'EXECUTE')
    or has_function_privilege('anon', objetivo, 'EXECUTE')
    or has_function_privilege('service_role', objetivo, 'EXECUTE') then
    raise exception 'VERIFICACION_CONTRATO_ACEPTACION_FALLIDA';
  end if;
end;
$fase13_3$;

commit;
