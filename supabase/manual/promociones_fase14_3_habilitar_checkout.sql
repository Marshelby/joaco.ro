-- Hidro Leufú · Fase 14.3 · Ejecutar manualmente tras la aprobación.
-- Confirmar en el panel que el SQL Editor pertenece a gxmkrerhuuzeeupjliap.
-- Requiere las fases 13.1 a 14.2.1 del checkout instaladas.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '10s';

do $configuracion$
begin
  if to_regprocedure('public.resolver_intento_checkout(uuid,uuid,jsonb,text,uuid,date,text[],jsonb)') is null then
    raise exception 'CHECKOUT_REQUIERE_RESOLUCION_DE_INTENTOS';
  end if;

  perform 1 from operativo_privado.checkout_web_configuracion
  where unica for update;
  if not found then
    raise exception 'CHECKOUT_CONFIGURACION_NO_ENCONTRADA';
  end if;

  update operativo_privado.checkout_web_configuracion
  set promociones_habilitadas = true
  where unica and not promociones_habilitadas;
end;
$configuracion$;

select promociones_habilitadas
from operativo_privado.checkout_web_configuracion
where unica;
commit;
