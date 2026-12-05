import "server-only";

import type { DetallePromocion, PresentacionCatalogo, ResumenPrecio } from "@/lib/admin/promociones-modelo";
import { obtenerIdentidadAdmin } from "@/lib/admin/sesion";
import type { ModoCantidadSnapshot } from "@/lib/order-preparation";

export const proyectoSupabasePromociones = "https://gxmkrerhuuzeeupjliap.supabase.co";
const tamanoLote = 100;

export function exigirIdentidadAdminPromociones() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== proyectoSupabasePromociones) {
    throw new Error("Promociones requiere el proyecto Supabase de Hidro Leufú.");
  }
  return obtenerIdentidadAdmin();
}

export async function exigirSesionAdminPromociones() {
  return (await exigirIdentidadAdminPromociones()).supabase;
}

type ClientePromociones = Awaited<ReturnType<typeof exigirSesionAdminPromociones>>;
type LecturaPromociones = { signal: AbortSignal; supabase: ClientePromociones };

type Version = {
  id: string;
  numero: number;
  nombre: string;
  descripcion: string | null;
  resumen: ResumenPrecio | null;
};

type Promocion = {
  id: string;
  version_activa_id: string | null;
  revision: string;
  vigente: Version | null;
  publicadas: Version[];
  versiones: Version[];
};

type Componente = {
  id: string;
  promocion_version_id: string;
  productos: { ruta_imagen: string | null } | null;
  posicion: number;
  nombre_producto_snapshot: string;
  nombre_presentacion_snapshot: string;
  unidad_snapshot: string;
  modo_cantidad_snapshot: ModoCantidadSnapshot;
  cantidad: number;
};

const camposVersion = "id,numero,nombre,descripcion,resumen:promocion_resumen_admin";

function normalizarNombre(nombre: string) {
  return nombre.toLocaleLowerCase("es-CL").normalize("NFD").replace(/\p{M}/gu, "");
}

export async function listarPromociones(busqueda: string, estado: "todas" | "activas" | "inactivas") {
  const supabase = await exigirSesionAdminPromociones();
  const promociones: Promocion[] = [];
  let cursor: string | undefined;
  while (true) {
    const consulta = supabase.from("promociones")
      .select(`
        id,version_activa_id,revision:revision_admin::text,
        vigente:promocion_versiones!promociones_version_activa_fk(${camposVersion}),
        publicadas:promocion_versiones!promocion_versiones_promocion_id_fkey(${camposVersion}),
        versiones:promocion_versiones!promocion_versiones_promocion_id_fkey(${camposVersion})
      `)
      .eq("publicadas.publicada", true)
      .order("numero", { referencedTable: "publicadas", ascending: false })
      .limit(1, { referencedTable: "publicadas" })
      .order("numero", { referencedTable: "versiones", ascending: false })
      .limit(1, { referencedTable: "versiones" })
      .order("id")
      .limit(tamanoLote);
    if (cursor) consulta.gt("id", cursor);
    const { data, error } = await consulta.overrideTypes<Promocion[], { merge: false }>();
    if (error) throw new Error("No se pudieron consultar las promociones.", { cause: error });
    if (!data.length) break;
    promociones.push(...data);
    cursor = data[data.length - 1].id;
    if (data.length < tamanoLote) break;
  }

  const activas = promociones.filter((promocion) => promocion.version_activa_id !== null).length;
  const termino = normalizarNombre(busqueda);
  const resultados = promociones.flatMap((promocion) => {
    const activa = promocion.version_activa_id !== null;
    if ((estado === "activas" && !activa) || (estado === "inactivas" && activa)) return [];
    if (activa && promocion.vigente?.id !== promocion.version_activa_id) {
      throw new Error("No se pudo identificar la versión activa de una promoción.");
    }
    const publicada = promocion.vigente ?? promocion.publicadas[0] ?? null;
    const version = publicada ?? promocion.versiones[0] ?? null;
    const nombre = version?.nombre ?? "Promoción sin versión";
    if (termino && !normalizarNombre(version?.nombre ?? "").includes(termino)) return [];
    return [{ id: promocion.id, revision: promocion.revision, activa, publicada, version, nombre }];
  });
  resultados.sort((a, b) => a.nombre.localeCompare(b.nombre, "es-CL"));

  const componentesPorVersion = new Map<string, Componente[]>();
  const versiones = resultados.flatMap(({ version }) => version ? [version.id] : []);
  for (let inicio = 0; inicio < versiones.length; inicio += 50) {
    const lote = versiones.slice(inicio, inicio + 50);
    let ultimoId: string | undefined;
    while (true) {
      const consulta = supabase.from("promocion_componentes")
        .select("id,promocion_version_id,posicion,nombre_producto_snapshot,nombre_presentacion_snapshot,unidad_snapshot,modo_cantidad_snapshot,cantidad,productos(ruta_imagen)")
        .in("promocion_version_id", lote)
        .order("id")
        .limit(tamanoLote);
      if (ultimoId) consulta.gt("id", ultimoId);
      const { data, error } = await consulta.overrideTypes<Componente[], { merge: false }>();
      if (error) throw new Error("No se pudieron consultar los componentes de promociones.", { cause: error });
      for (const componente of data) {
        const componentes = componentesPorVersion.get(componente.promocion_version_id) ?? [];
        componentes.push(componente);
        componentesPorVersion.set(componente.promocion_version_id, componentes);
      }
      if (data.length < tamanoLote) break;
      ultimoId = data[data.length - 1].id;
    }
  }

  return {
    total: promociones.length,
    activas,
    inactivas: promociones.length - activas,
    resultados: resultados.map((promocion) => ({
      ...promocion,
      componentes: (componentesPorVersion.get(promocion.version?.id ?? "") ?? []).sort((a, b) => a.posicion - b.posicion),
    })),
  };
}

export async function obtenerDetallePromocion(id: string, version: string | null = null, lectura?: LecturaPromociones) {
  const supabase = lectura?.supabase ?? await exigirSesionAdminPromociones();
  const consulta = supabase.rpc("detalle_promocion_admin", {
    p_promocion: id,
    p_version: version,
  });
  const { data, error } = await (lectura ? consulta.abortSignal(lectura.signal) : consulta);
  if (error) throw new Error("No se pudo consultar el detalle de la promoción.", { cause: error });
  return data as DetallePromocion | null;
}

export async function obtenerCatalogoPromociones() {
  const supabase = await exigirSesionAdminPromociones();
  const catalogo: PresentacionCatalogo[] = [];
  let cursor: string | null = null;
  while (true) {
    const { data, error } = await supabase.rpc("catalogo_promocion_admin", { p_desde: cursor });
    if (error) throw new Error("No se pudo consultar el catálogo de promociones.", { cause: error });
    const lote = data as PresentacionCatalogo[];
    catalogo.push(...lote);
    if (lote.length < 200) return catalogo;
    cursor = lote[lote.length - 1].id;
  }
}

export async function obtenerFotosComponentesPromocion(
  productos: string[],
  lectura?: LecturaPromociones & { exigirLectura?: boolean },
) {
  const fotos = new Map<string, string | null>();
  if (!productos.length) return fotos;

  const supabase = lectura?.supabase ?? await exigirSesionAdminPromociones();
  const consulta = supabase.from("productos")
    .select("id,ruta_imagen")
    .in("id", [...new Set(productos)]);
  const { data, error } = await (lectura ? consulta.abortSignal(lectura.signal) : consulta);
  if (error) {
    if (lectura?.exigirLectura) throw new Error("No se pudieron consultar las fotos de la promoción.", { cause: error });
    console.error("No se pudieron consultar las fotos de la promoción.", error.code);
    return fotos;
  }

  for (const producto of data) fotos.set(producto.id, producto.ruta_imagen);
  return fotos;
}
