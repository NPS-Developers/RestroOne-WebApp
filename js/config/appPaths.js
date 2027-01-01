/**
 * Resolves app-root-relative paths against the deployed base URL
 * and provides canonical MultiRestro production domain & legal URLs.
 */
const APP_BASE_URL = new URL("../../", import.meta.url).href;

export const MULTIRESTRO_DOMAIN = "https://multirestro.com";
export const APP_DOMAIN = "https://app.multirestro.com";
export const ORDER_DOMAIN = "https://order.multirestro.com";
export const APP_VERSION = "v1.0";

export const LEGAL_URLS = {
  terms: `${MULTIRESTRO_DOMAIN}/terms-and-conditions`,
  privacy: `${MULTIRESTRO_DOMAIN}/privacy-policy`,
  refund: `${MULTIRESTRO_DOMAIN}/refund-policy`,
  support: `${MULTIRESTRO_DOMAIN}/support`,
};

export function appUrl(path = "") {
  const clean = String(path || "").replace(/^\/+/, "");
  return new URL(clean, APP_BASE_URL).href;
}

export function customerOrderPortalUrl({ restaurantId, tableId, tableName, floorId, floorName } = {}) {
  const params = new URLSearchParams();
  if (restaurantId) params.set("restaurantId", String(restaurantId));
  if (tableId) params.set("tableId", String(tableId));
  if (tableName) params.set("tableName", String(tableName));
  if (floorId) params.set("floorId", String(floorId));
  if (floorName) params.set("floorName", String(floorName));
  return `${ORDER_DOMAIN}/?${params.toString()}`;
}
