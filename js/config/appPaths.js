/**
 * Resolves app-root-relative paths against the deployed base URL
 * (works on GitHub Pages subpaths like `/RestroOne-WebApp/` as well as root domains).
 */
const APP_BASE_URL = new URL("../../", import.meta.url).href;

export function appUrl(path = "") {
  const clean = String(path || "").replace(/^\/+/, "");
  return new URL(clean, APP_BASE_URL).href;
}
