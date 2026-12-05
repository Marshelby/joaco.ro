# Promociones de Hidro Leufú · Fase 05/14

Proyecto `gxmkrerhuuzeeupjliap`. La URL de Supabase verificada por el conector coincide con `.env.local`. La consulta del catálogo remoto exigió una aprobación que no estaba disponible. Se revisaron las versiones del repositorio y se tomó la instalación de las fases 03 y 04 como confirmada por el equipo.

## Orden de revisión manual

Desde la raíz del repositorio:

```bash
cat supabase/manual/promociones_fase05_00_diagnostico.sql
cat supabase/manual/promociones_fase05_integracion_operativa_financiera.sql
```

El diagnóstico se puede ejecutar primero en el SQL Editor del proyecto indicado. Devuelve definiciones, privilegios, triggers y número de grupos asignados. El incremental se ejecuta como `postgres` en una sola transacción. Requiere las fases 03 y 04 y el contrato de confirmación única de preparación. Detiene la instalación si hay grupos promocionales asignados, porque esas filas podrían tener un historial previo bajo otra regla operativa. Frente a un bloqueo de tablas o un contrato incompatible, la transacción revierte íntegramente.

## Identidad y monto exigible

- La Fase 04 expande cada versión en ítems físicos. Cada fila conserva su ID, referencias de catálogo, grupo, versión, componente, cantidad expandida e importe pactado. Dos packs multiplican las cantidades y asignaciones congeladas del pack por dos. Compartir presentación con una línea normal u otro grupo mantiene tres identidades comerciales. Compras puede sumar sus cantidades por presentación y unidad.
- Para una línea promocional con cantidad pactada `Q`, cantidad efectiva `q` y asignación pactada `A`, el importe es `div(2*q_milésimas*A + Q_milésimas, 2*Q_milésimas)`. El cociente entero sobre `numeric` redondea al peso más cercano con empate hacia arriba. Para `q=0` da cero y para `q=Q` da exactamente `A`. Se aplica a la cantidad efectiva de la línea en cada evento, de modo que la corrección compara dos importes absolutos. No se suman redondeos de fracciones separadas.
- La autorización promocional proviene de la versión publicada y de la conciliación diferida de la Fase 03. Se reutilizan la aritmética y el punto de entrada de la preparación proporcional existente. La auditoría de precios administrativos conserva su significado para ajustes manuales. Los snapshots de catálogo se mantienen como referencia.
- El encabezado del pedido suma los `total_linea` de todos los ítems antes de operar. El grupo identifica los ítems y su pacto comercial. Solo sus componentes contribuyen al subtotal. Se mantiene el despacho y descuento de encabezado pactados. Una venta cuyo total resulte negativo conserva el rechazo vigente.

## Flujos y protección

| Contrato | Cambio o mecanismo reutilizado |
| --- | --- |
| `importe_preparacion_ruta` | Resuelve el componente promocional antes de la regla existente. Las líneas normales siguen el cuerpo instalado, incluida la autorización proporcional administrativa donde aplique. |
| `guardar_avance_producto_preparado`, `confirmar_producto_preparado`, `confirmar_preparacion_ruta` | El avance guarda cantidad y el importe queda pendiente. La confirmación comparte el cálculo de ruta y rechaza un importe enviado que difiera del calculado. El trigger valida cantidad, pertenencia al pedido e importe de cualquier escritura de preparación promocional. |
| `cerrar_preparacion_autorizada` | Conserva la autorización y motivo del cierre parcial. La transición a listo para despacho concilia el agregado preparado. Los límites de fecha, estado, versión e idempotencia siguen en las RPC. |
| `resolver_pedido_sin_stock`, `registrar_entrega_fallida` | Cero unidades y cero importe son valores válidos de preparación. El flujo existente exige cero en todos los ítems para sin stock. Se mantienen sus restricciones de estado, exclusión de ruta y auditoría. La entrega con cero unidades físicas debe usar el flujo de fallo para evitar reconocer solo despacho. |
| `confirmar_entrega_todo_correcto` | Consume importe y cantidad confirmados. El snapshot añade referencias promocionales y una barrera valida el importe contra su asignación congelada. |
| `confirmar_entrega_hubo_diferencias` | Valora faltantes y parciales desde la asignación pactada, con techo de la cantidad preparada y pactada. Conserva el despacho y descuento de encabezado. |
| `corregir_venta_entregada_administrativo` | Calcula cantidades corregidas sobre la misma asignación, preserva el snapshot original y usa la cadena existente de correcciones, cargos y abonos. Parte del ID de ítem original. La venta y la corrección pueden compartir presentación con otros ítems sin intercambiar importes. |
| `operar_entrega_asignada`, si está instalada | Expone la capacidad proporcional promocional en las reglas de reparto y conserva la autorización de ámbito instalada. Las previsualizaciones administrativas que deducen el permiso de la auditoría manual siguen limitadas hasta su fase de interfaz. |
| `procesar_beneficio_pedido_entregado` | Para pedidos con promoción, el umbral existente usa el subtotal reconocido al entregar. Se mantiene un stack por pedido y la acumulación vigente de cinco stacks. En pedidos normales sigue la base instalada. |

Los parches sobre RPC conservan firmas, OID, propietarios, ACL y configuración. Continúan vigentes los locks, las comprobaciones de actor y versión, la idempotencia, los snapshots inmutables, la comprobación diferida de cobro y los triggers de corrección. La contabilidad opera con el snapshot de venta más las diferencias auditadas. El dinero recibido y el importe aplicado se registran por separado. Si las aplicaciones previas superan la venta al confirmar, la RPC vigente detiene la transacción. Una corrección posterior conserva aplicaciones y pagos y registra el ajuste correspondiente.

El dashboard comercial usa el total y el desglose efectivo con las correcciones verificadas. Compras v2 lee los importes proyectados por ítem y los reconocidos por ID de ítem en la última corrección o entrega. Los costos de compras y la actividad y los costos de producción conservan sus fuentes físicas. Si una misma presentación aparece con snapshots de catálogo distintos, compras conserva su verificación de identidad histórica. El detalle destinado a futura facturación dispone de cantidades efectivas, importes finales, referencias y agrupación. Los importes netos y finales unitarios históricos siguen siendo referencias de catálogo. El tratamiento tributario y el formato fiscal requieren definición posterior.

## Ejemplos verificables por lectura

Los importes están en CLP. Supóngase despacho pactado de 2.000 y descuento de encabezado de cero en los ejemplos con pedido.

| Escenario | Línea y operación | Resultado |
| --- | --- | --- |
| Normal | 2 unidades a 1.200, ambas preparadas y entregadas | Subtotal 2.400, total 4.400. |
| Promoción completa | Pack A con 1 kg por 1.501 y 1 unidad por 699. Se piden dos packs | 2 kg por 3.002 y 2 unidades por 1.398. Subtotal 4.400, total 6.400. |
| Mixto completo | Dos packs A, un pack B con 1 unidad de la misma presentación por 1.001 y una línea normal de esa presentación por 1.200 | La presentación suma 4 unidades entre tres ítems con cargos 1.398, 1.001 y 1.200. Con los 2 kg, subtotal 6.601, total 8.601. |
| Preparación parcial autorizada | En el mixto se confirman 1,5 kg de A, 1 unidad de A, 1 de B y 1 normal | 2.252 + 699 + 1.001 + 1.200 = 5.152. Total operativo de 7.152. Para los kg, 2.251,5 redondea a 2.252. Si se entrega lo confirmado, el total definitivo es 7.152. |
| Diferencia en entrega | Tras esa preparación, se entregan 0,5 kg de A, faltan ambas líneas promocionales en unidades y llega la normal | 751 + 0 + 0 + 1.200 = 1.951. Venta por 3.951. Aumentar a 1,75 kg en esa entrega se rechaza por superar los 1,5 kg autorizados en preparación. |
| Sin stock o fallo | Todos los ítems se confirman en cero antes de salir, o la entrega falla en ruta | Se registra el resultado operativo correspondiente sin generar venta, deuda ni cobro de entrega. |
| Corrección y conciliación | En la entrega de 3.951 se aplicaron 3.000. Se corrige el peso real de 0,5 a 0,25 kg | Los kg pasan de 751 a 375. Venta corregida 3.575, abono de ajuste 376, pago aplicado 3.000 y saldo 575. El snapshot de 3.951 permanece en el historial. |
| Crédito por corrección | Mismo caso con 3.951 aplicados originalmente | Saldo firmado −376, deuda cero, crédito por sobreaplicación 376. |

## Decisiones pendientes

- Las sustituciones, cantidades superiores a lo preparado o pactado y cambios del precio del componente siguen protegidos. Pueden requerir una autorización auditada específica o una nueva venta separada. No se reutiliza un descuento para un componente distinto.
- Se bloquea la corrección promocional que cruza el umbral de 15.000 en cualquier dirección. Hace falta decidir cómo emitir, recuperar o compensar stacks, especialmente cuando un cupón ya se usó. Si la corrección conserva la elegibilidad, el stack sigue siendo un registro del otorgamiento original. Una corrección a cero unidades físicas también se bloquea hasta definir el tratamiento de una venta ya reconocida y de su despacho.
- El checkout y la creación administrativa deberán decidir, cuando corresponda, la acumulación de cupones con promociones y cómo se autoriza el descuento de encabezado. Esta fase consume los importes ya pactados. Los casos de saldo negativo, prepago incompatible o despacho sin entrega requieren el flujo contable ya autorizado o una decisión separada.
- La Fase 04 admite importes `bigint` que superan el límite de enteros seguros de las RPC y lectores operativos. El incremental conserva el límite de 9.007.199.254.740.991 CLP al operar. La futura captura debe aplicar ese límite antes de crear el pedido. Si la verificación del catálogo instalado detecta otra firma, un alias o contrato divergente, hay que revisar el incremental antes de ejecutarlo.
