/**
 * UI Primitives, Formatting Helpers & Reusable HTML Builders
 * Pure View / DOM manipulation layer — NO Firebase calls or repository imports.
 */
import { appUrl } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";

/**
 * Converts any string into a deterministic 4-digit number (1000 - 9999).
 * @param {string} str
 * @returns {number}
 */
function stringToNumericHash(str) {
  let hash = 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) % 9000;
  }
  return 1000 + Math.abs(hash);
}

/**
 * Formats an order object or raw order ID into a clean 4-digit `#ORD-XXXX` numeric format.
 * @param {object|string} order
 * @returns {string}
 */
export function formatOrderId(order) {
  if (!order) return "#ORD-1001";
  const raw = (
    typeof order === "string"
      ? order
      : String(order?.orderId || order?.id || "")
  ).trim();
  if (!raw) return "#ORD-1001";

  const explicitMatch = raw.match(/^(?:#?ORD[-_]?)?(\d{4,})$/i);
  if (explicitMatch) {
    return `#ORD-${explicitMatch[1].slice(-4)}`;
  }
  return `#ORD-${stringToNumericHash(raw)}`;
}

export const VIEW_META = {
  dashboard: ["Dashboard", "dashboard"],
  tables: ["Floor & Tables", "table"],
  pos: ["Billing & Cashier", "restaurant"],
  orders: ["Active Orders", "waiter"],
  kitchen: ["Kitchen Workspace", "chef"],
  billing: ["Billing History", "payments"],
  menu: ["Menu Management", "menu"],
  staff: ["Staff Management", "staffs"],
  inventory: ["Inventory", "inventory"],
  customers: ["Customers", "person"],
  reports: ["Reports & Analytics", "analytics"],
  logs: ["Activity Logs", "logs"],
  settings: ["Settings", "settings"],
  offers: ["Offers & Discounts", "gift"],
  profile: ["My Profile", "person"],
  subscription: ["Subscription & Plans", "payments"],
  help: ["Help & Support", "lock"],
};

export const esc = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmt = (n) => OrderModel.formatCurrency(n);

export const dateStr = (t) =>
  new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const ago = (t) => {
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) {
    const rem = mins % 60;
    return rem ? `${hrs}h ${rem}m ago` : `${hrs}h ago`;
  }
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return dateStr(t);
};

const ICON_URL_CACHE = new Map();
export const icon = (n) => {
  let src = ICON_URL_CACHE.get(n);
  if (!src) {
    src = new URL(`../../assets/svg/${encodeURIComponent(n)}.svg`, import.meta.url).href;
    ICON_URL_CACHE.set(n, src);
  }
  return `<img class="icon" src="${esc(src)}" alt="" aria-hidden="true" decoding="async">`;
};

export const navIcon = (n) => `<img class="nav-icon" src="${appUrl(`assets/svg/${esc(n)}.svg`)}" alt="" aria-hidden="true" decoding="async">`;

export const topbarIcon = (n, className = "topbar-svg") =>
  `<img class="${className}" src="${appUrl(`assets/svg/${esc(n)}.svg`)}" alt="" aria-hidden="true" decoding="async">`;

export const badge = (t, c = String(t || "").toLowerCase()) =>
  `<span class="badge ${esc(c)}">${esc(String(t || "").replaceAll("_", " "))}</span>`;

export const btn = (label, action, id = "", style = "", i = "") =>
  `<button type="button" class="button ${style}" data-action="${action}" data-id="${esc(id)}">${i ? icon(i) : ""}${esc(label)}</button>`;

export const heading = (_title, _sub, action = "") =>
  action ? `<header class="page-heading page-actions">${action}</header>` : "";

export const empty = (text, _i = "menu") =>
  `<div class="empty"><div class="empty-brand-mark"><img src="${appUrl("assets/images/app_logo.jpeg")}" alt="MultiRestro" width="44" height="44" decoding="async"></div><p>${esc(text)}</p></div>`;

export const field = (label, name, value = "", type = "text", extra = "") =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;

export const select = (label, name, options, value, extra = "") =>
  `<label>${esc(label)}<select name="${name}" ${extra}>${options
    .map((o) => {
      const v = typeof o === "object" ? o.value : o;
      const t = typeof o === "object" ? o.label : o;
      return `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(t)}</option>`;
    })
    .join("")}</select></label>`;

export const check = (label, name, value) =>
  `<label class="check-label"><input type="checkbox" name="${name}" ${value ? "checked" : ""}>${esc(label)}</label>`;

export const formActions = (label = "Save changes") =>
  `<p class="error-message" data-form-error role="alert"></p><div class="form-actions">${btn("Cancel", "close", "", "secondary")}<button type="submit" class="button">${esc(label)}</button></div>`;

export const searchBar = (placeholder, queryValue = "") =>
  `<input id="view-search" class="search-input" type="search" value="${esc(queryValue)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}">`;

export const getInitialSearchQuery = () => new URLSearchParams(window.location.search).get("q") || "";

export const matches = (q, ...parts) => parts.join(" ").toLowerCase().includes(String(q || "").toLowerCase());

export const chips = (items, key, activeValue) =>
  `<div class="chips">${items
    .map((x) => {
      const value = typeof x === "object" ? x.value : x;
      const label = typeof x === "object" ? x.label : x;
      return `<button type="button" class="chip ${activeValue === value ? "active" : ""}" data-action="${key}" data-id="${esc(value)}">${esc(label)}</button>`;
    })
    .join("")}</div>`;

export function orderTypeChips(orders, activeType = "All") {
  const dineInCount = orders.filter((o) => OrderModel.isDineIn(o)).length;
  const deliveryCount = orders.filter((o) => OrderModel.isDelivery(o)).length;
  const takeAwayCount = orders.filter((o) => !OrderModel.isDineIn(o) && !OrderModel.isDelivery(o)).length;
  return chips(
    [
      { value: "All", label: `All (${orders.length})` },
      { value: "Dine In", label: `Dine In (${dineInCount})` },
      { value: "Take Away", label: `Take Away (${takeAwayCount})` },
      { value: "Delivery", label: `Delivery (${deliveryCount})` },
    ],
    "type-filter",
    activeType,
  );
}

export const dataTable = (headers, rows, emptyIcon = "menu", emptyText = "No records found") => {
  const labeledRows = rows.map((rowHtml) => {
    let idx = 0;
    return String(rowHtml).replace(/<td(\b[^>]*)>/gi, (m, attrs) => {
      const label = headers[idx++];
      return label && !/data-label=/i.test(attrs) ? `<td${attrs} data-label="${esc(label)}">` : m;
    });
  });
  return `<article class="card data-wrap"><table class="data-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${labeledRows.join("")}</tbody></table>${rows.length ? "" : empty(emptyText, emptyIcon)}</article>`;
};

export const metricCard = (label, value, sub, iconName, color = "") =>
  `<article class="card metric"><div class="metric-top"><span>${esc(label)}</span><span class="icon-tile ${color}">${icon(iconName)}</span></div><div class="metric-value">${value}</div><span class="metric-sub">${esc(sub)}</span></article>`;

export const tableName = (o, w) =>
  o.receiptTableName || w.tables.find((t) => t.id === o.tableId)?.name || o.orderType;

export const notify = (msg) => ErrorHandler.showToast(msg);

export function renderWithSearchFocus(renderFn) {
  const active = document.activeElement;
  const keepSearch = active?.id === "view-search";
  const oldInput = keepSearch ? active : null;
  const selStart = keepSearch ? active.selectionStart : null;
  const selEnd = keepSearch ? active.selectionEnd : null;
  renderFn();
  if (keepSearch && oldInput) {
    const replacement = document.querySelector("#view-search");
    if (replacement && replacement !== oldInput) {
      replacement.replaceWith(oldInput);
    }
    oldInput.focus();
    try {
      if (selStart !== null) oldInput.setSelectionRange(selStart, selEnd ?? selStart);
    } catch {
      /* ignore */
    }
  }
}

export function downloadCSV(name, rows) {
  const safe = (v) =>
    '"' + (/^[=+\-@]/.test(String(v ?? "")) ? "'" + String(v ?? "") : String(v ?? "")).replaceAll('"', '""') + '"';
  const blob = new Blob(["\ufeff" + rows.map((row) => row.map(safe).join(",")).join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
