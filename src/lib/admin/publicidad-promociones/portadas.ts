export const plantillasPortada = [
  { id: "superpack1", nombre: "Clásica" },
  { id: "superpack2", nombre: "Hidropónicos" },
  { id: "superpack3", nombre: "Frutos rojos" },
  { id: "superpack4", nombre: "Huerta" },
] as const;

export type PlantillaPortada = typeof plantillasPortada[number]["id"];

export const maxComponentesPortada = 6;

export function esPlantillaPortada(valor: unknown): valor is PlantillaPortada {
  return plantillasPortada.some(({ id }) => id === valor);
}
