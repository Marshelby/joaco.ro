import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";

import { crearClienteSupabaseServidor } from "@/lib/supabase/server";

export const consultarIdentidadAdmin = cache(async () => {
  const supabase = await crearClienteSupabaseServidor({ sinCache: true });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { estado: "sin-sesion" } as const;
  const { data: perfil, error } = await supabase.from("perfiles").select("rol").eq("usuario_id", user.id).maybeSingle();
  if (error) return { estado: "error-perfil" } as const;
  if (perfil?.rol !== "admin") return { estado: "sin-permiso" } as const;
  return { estado: "admin", supabase, identidad: user.id } as const;
});

// React comparte la comprobación entre layout y página durante la solicitud.
export const obtenerIdentidadAdmin = cache(async () => {
  const sesion = await consultarIdentidadAdmin();
  if (sesion.estado === "sin-sesion") redirect("/iniciar-sesion");
  if (sesion.estado !== "admin") redirect("/");
  return { supabase: sesion.supabase, identidad: sesion.identidad };
});

export const exigirSesionAdmin = cache(async () => (await obtenerIdentidadAdmin()).supabase);
