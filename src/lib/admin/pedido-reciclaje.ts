export function puedeReciclarPedido(estado: string): estado is "entregado" | "entrega_fallida" {
  return estado === "entregado" || estado === "entrega_fallida";
}
