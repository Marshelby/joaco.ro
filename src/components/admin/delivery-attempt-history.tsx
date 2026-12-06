import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import { obtenerPromocionesHistoricasPorPedido } from "@/lib/admin/pedidos";
import { leerEvidenciaIntentos, type EvidenciaIntento, type LineaIntento } from "@/lib/admin/evidencia-intentos";
import { OrderHistoricalPromotionDisclosure } from "@/components/admin/order-historical-promotions";
import { formatCLP, formatDateTimeCL } from "@/lib/formatters";

function Linea({ linea }: { linea: LineaIntento }) {
  const cantidad = (valor: string | null) => valor === null ? "Sin registro" : [valor, linea.unidad].filter(Boolean).join(" ");
  const importe = (valor: string | null) => {
    if (valor === null) return "Sin registro";
    const entero = valor.match(/^([0-9]+)(?:\.0+)?$/)?.[1];
    return entero === undefined ? valor : formatCLP(BigInt(entero));
  };
  return <li className="border-t py-2">
    <p className="font-medium">{[linea.nombre ?? linea.id, linea.presentacion].filter(Boolean).join(" · ")}</p>
    <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
      <div><dt>Solicitado</dt><dd>{cantidad(linea.pedida)}</dd></div>
      <div><dt>Preparado</dt><dd>{cantidad(linea.preparada)}</dd></div>
      <div><dt>Enviado</dt><dd>{cantidad(linea.enviada)}</dd></div>
      <div><dt>Entregado</dt><dd>{cantidad(linea.entregada)}</dd></div>
      <div><dt>Importe pactado</dt><dd>{importe(linea.pactado)}</dd></div>
      <div><dt>Importe enviado</dt><dd>{importe(linea.importe_enviado)}</dd></div>
      <div><dt>Importe efectivo</dt><dd>{importe(linea.efectivo)}</dd></div>
    </dl>
  </li>;
}

export async function DeliveryAttemptHistory({ fecha = null, pedidoId = null, ruta }: {
  fecha?: string | null;
  pedidoId?: string | null;
  ruta?: string;
}) {
  const evidencia = await leerEvidenciaIntentos(fecha, pedidoId);
  if (evidencia === null) return <p role="status">La consulta de evidencia histórica por intento no está disponible.</p>;
  const intentos = ruta ? evidencia.filter(intento => intento.ruta === ruta) : evidencia;
  if (!intentos.length) return null;
  const db = await crearClienteSupabaseServidor();
  const grupos = await obtenerPromocionesHistoricasPorPedido(db, [...new Set(intentos
    .filter(intento => intento.lineas.some(linea => linea.grupo))
    .map(intento => intento.pedido_id))]);
  function productos(intento: EvidenciaIntento) {
    const promociones = (grupos.get(intento.pedido_id) ?? []).flatMap(grupo => {
      const lineas = intento.lineas.filter(linea => linea.grupo === grupo.id && linea.version_promocion === grupo.versionId && linea.componente);
      return lineas.length ? [{ grupo, lineas }] : [];
    });
    const agrupadas = new Set(promociones.flatMap(({ lineas }) => lineas.map(linea => linea.id)));
    return intento.lineas.length ? <details>
      <summary className="cursor-pointer py-2 font-medium">Productos del intento</summary>
      <ul>
        {intento.lineas.filter(linea => !agrupadas.has(linea.id)).map(linea => <Linea key={linea.id} linea={linea} />)}
        {promociones.map(({ grupo, lineas }) => <li key={grupo.id}>
          <OrderHistoricalPromotionDisclosure promocion={grupo}>
            {lineas.map(linea => <Linea key={linea.id} linea={linea} />)}
          </OrderHistoricalPromotionDisclosure>
        </li>)}
      </ul>
      {intento.lineas.some(linea => linea.grupo && !agrupadas.has(linea.id)) && <p>Hay líneas con agrupación promocional histórica incompleta.</p>}
    </details> : <p>Sin evidencia histórica de productos para este intento.</p>;
  }
  return <section className="space-y-2" aria-label="Historial de intentos">
    <h2 className="font-semibold">Historial de intentos</h2>
    {intentos.map(intento => <details key={intento.id} className="rounded-xl border bg-card p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {intento.numero ?? intento.pedido_id} · {intento.estado === "entregado" ? "Entregado" : "No entregado"} · {formatDateTimeCL(intento.instante)}
      </summary>
      <div className="space-y-1 pt-2">
        <p>Jornada {intento.jornada ?? "sin registro"} · Revisión {intento.version}</p>
        {intento.ruta && <p>Ruta {intento.ruta}</p>}
        {intento.cerrada_en && <p>Cierre registrado · {formatDateTimeCL(intento.cerrada_en)}</p>}
        <p>Total pactado · {intento.total_pactado === null ? "Sin registro" : formatCLP(intento.total_pactado)}</p>
        {intento.total_efectivo !== null && <p>Total efectivo · {formatCLP(intento.total_efectivo)}</p>}
        {intento.motivo && <p>{intento.motivo}</p>}
        {intento.observaciones && <p className="whitespace-pre-wrap">{intento.observaciones}</p>}
        {intento.clave_salida && <p>Salida {intento.clave_salida}</p>}
        {!intento.evento_salida && <p>{intento.origen === "sin_stock_pre_despacho" ? "Resuelto antes del despacho" : "Sin vínculo histórico con una salida"}</p>}
        {productos(intento)}
      </div>
    </details>)}
  </section>;
}
