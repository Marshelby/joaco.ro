-- Hidro Leufú · Fase 14.3 · Desactivación manual de nuevas compras promocionales.
-- Confirmar en el panel que el SQL Editor pertenece a gxmkrerhuuzeeupjliap.
begin;
set local search_path = pg_catalog;
set local lock_timeout = '10s';

do $configuracion$
begin
  perform 1 from operativo_privado.checkout_web_configuracion
  where unica for update;
  if not found then
    raise exception 'CHECKOUT_CONFIGURACION_NO_ENCONTRADA';
  end if;

  update operativo_privado.checkout_web_configuracion
  set promociones_habilitadas = false
  where unica and promociones_habilitadas;
end;
$configuracion$;

select promociones_habilitadas
from operativo_privado.checkout_web_configuracion
where unica;
commit;
