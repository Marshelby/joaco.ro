// El interruptor SQL promociones_habilitadas controla la creación de pedidos promocionales.
export const promotionCheckoutEnabled = process.env.NEXT_PUBLIC_PROMOTION_CHECKOUT_ENABLED === "true";
export const promotionCartEnabled = process.env.NEXT_PUBLIC_PROMOTION_CART_PREVIEW === "true";
