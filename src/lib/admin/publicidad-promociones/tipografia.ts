import "server-only";

import path from "node:path";
import sharp from "sharp";

import { ErrorPublicidad } from "./plantillas";
import cobertura from "./fuentes/cobertura.json";

export type OpcionesTipograficas = {
  negrita?: boolean;
  extragruesa?: boolean;
  envolver?: boolean;
  tachado?: boolean;
  precio?: boolean;
};

function leerIntervalos(caracteres: string) {
  return caracteres.split(" ").map((intervalo) => {
    const [primero, ultimo = primero] = intervalo.split("-");
    return { primero: Number.parseInt(primero, 16), ultimo: Number.parseInt(ultimo, 16) };
  });
}

const intervalos = { regular: leerIntervalos(cobertura.regular), negrita: leerIntervalos(cobertura.negrita) };
const fuentes = path.join(process.cwd(), "src/lib/admin/publicidad-promociones/fuentes");

function escapar(texto: string) {
  return texto.replace(/[&<>]/g, (caracter) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
  })[caracter]!);
}

export async function ajustarTexto(valor: string, ancho: number, alto: number, max: number, min: number, color: string, {
  negrita = true, extragruesa = false, envolver = false, tachado = false, precio = false,
}: OpcionesTipograficas = {}) {
  const normalizado = precio ? valor.normalize("NFC").replace(/[\u00a0\u202f]/gu, " ") : valor.normalize("NFC");
  const disponibles = negrita ? intervalos.negrita : intervalos.regular;
  for (const caracter of normalizado) {
    const codigo = caracter.codePointAt(0)!;
    const admitido = precio
      ? /^[\d$., ]$/u.test(caracter)
      : disponibles.some(({ primero, ultimo }) => codigo >= primero && codigo <= ultimo);
    if (!admitido) {
      throw new ErrorPublicidad(`El texto publicado contiene un carácter que la fuente publicitaria no admite (U+${codigo.toString(16).toUpperCase()}).`);
    }
  }
  const contenido = escapar(normalizado);
  const usarUbuntu = precio || extragruesa;
  const archivo = usarUbuntu ? "Ubuntu-Variable.ttf" : negrita ? "DejaVuSans-Bold.ttf" : "DejaVuSans.ttf";
  const familia = usarUbuntu ? "Ubuntu Ultra-Bold" : negrita ? "DejaVu Sans Bold" : "DejaVu Sans";
  const rasterizar = (px: number) => sharp({
    text: {
      text: `<span foreground="${color}"${tachado ? ' strikethrough="true"' : ""}${precio
        ? ` letter_spacing="${-Math.round(px * 17)}" font_features="pnum"` : ""}>${contenido}</span>`,
      font: `${familia} ${px}`,
      fontfile: path.join(fuentes, archivo),
      dpi: 72, rgba: true, align: "centre",
      ...(envolver ? { width: ancho, wrap: "word-char" as const } : {}),
    },
  }).timeout({ seconds: 2 }).png().toBuffer({ resolveWithObject: true });

  for (let px = max; px >= min; px = Math.max(min, px - Math.max(1, Math.ceil(px * .09)))) {
    const imagen = await rasterizar(px);
    if (imagen.info.width <= ancho && imagen.info.height <= alto) return imagen;
    if (px === min) break;
  }
  return null;
}
