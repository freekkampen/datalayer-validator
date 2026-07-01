// GA4 ecommerce knowledge, in one place. Each event lists what GA4 needs.
//   required     — GA4 won't report the event correctly without it
//   recommended  — GA4 accepts the event but you lose a dimension/metric
//   with_value   — required only when a `value` is present (currency pairs with value)
//
// Source: GA4 "Measure ecommerce" recommended-events reference. Kept deliberately
// small — these are the events where money and attribution actually break.

export const ITEM_SCOPED = "required"; // shorthand: these events must carry `items`

export const GA4_ECOMMERCE_EVENTS = {
  view_item: { items: "required", value: "recommended", currency: "with_value" },
  view_item_list: { items: "required" },
  select_item: { items: "required" },
  add_to_cart: { items: "required", value: "recommended", currency: "with_value" },
  remove_from_cart: { items: "required", value: "recommended", currency: "with_value" },
  view_cart: { items: "required", value: "recommended", currency: "with_value" },
  add_to_wishlist: { items: "required", value: "recommended", currency: "with_value" },
  begin_checkout: { items: "required", value: "recommended", currency: "with_value" },
  add_shipping_info: { items: "required", value: "recommended", currency: "with_value" },
  add_payment_info: { items: "required", value: "recommended", currency: "with_value" },
  view_promotion: { items: "required" },
  select_promotion: { items: "required" },
  purchase: { items: "required", transaction_id: "required", value: "required", currency: "required" },
  refund: { items: "recommended", transaction_id: "required", value: "recommended", currency: "with_value" },
};

export const MONETARY_EVENTS = new Set([
  "view_item",
  "add_to_cart",
  "remove_from_cart",
  "view_cart",
  "add_to_wishlist",
  "begin_checkout",
  "add_shipping_info",
  "add_payment_info",
  "purchase",
  "refund",
]);

export function isEcommerceEvent(name) {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(GA4_ECOMMERCE_EVENTS, name);
}

// GTM housekeeping pushes — not tracking events, skip them silently.
export const GTM_INTERNAL_EVENTS = new Set([
  "gtm.js",
  "gtm.dom",
  "gtm.load",
  "gtm.init",
  "gtm.historyChange",
  "gtm.historyChange-v2",
  "gtm.click",
  "gtm.linkClick",
  "gtm.scrollDepth",
  "gtm.timer",
  "gtm.triggerGroup",
  "gtm.video",
  "gtm.formSubmit",
]);

// Universal Analytics Enhanced Ecommerce markers. If we see these, the payload
// is UA-shaped and GA4 will read nothing from it.
export const UA_ACTION_KEYS = ["purchase", "checkout", "add", "remove", "detail", "click", "impressions", "promoClick", "promoView", "refund"];

export const ISO_4217 = /^[A-Z]{3}$/;

// Cheap PII sniffers — for flagging values that should never sit in a dataLayer.
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^\+?[0-9][0-9\s().-]{6,}$/;
