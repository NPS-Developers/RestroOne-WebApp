/**
 * Shared UI Rendering, Modal, Toast, CSV Export & Workspace Shell View Helpers
 * Pure View / DOM manipulation layer — NO Firebase calls or repository imports.
 */
import { appUrl } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { getLandingPageForRole, isPageAllowedForRole } from "../services/AuthService.js";
import { evaluateSubscription } from "../services/SubscriptionGuard.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { PwaManager } from "../utils/PwaManager.js";
import { openQRScannerModal, stopQRScanner } from "../utils/QRScannerHelper.js";
import { ThermalPrinter } from "../utils/ThermalPrinter.js";

let lastRenderedReceipt = null;

if (typeof window !== "undefined") {
  PwaManager.init();
}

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

  // 1. If orderId is already an explicit numeric order ID (e.g., "ORD-3282", "#ORD-3282", or "3282")
  const explicitMatch = raw.match(/^(?:#?ORD[-_]?)?(\d{4,})$/i);
  if (explicitMatch) {
    return `#ORD-${explicitMatch[1].slice(-4)}`;
  }

  // 2. Fallback for raw Firestore Document IDs (e.g., "r4mxhR5RjKVht7eqfwCV")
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
  profile: ["My Profile", "person"],
  subscription: ["Subscription & Plans", "payments"],
  help: ["Help & Support", "lock"],
};

const PAGE_ROUTES = {
  pos: appUrl("pages/operations/pos.html"),
  kitchen: appUrl("pages/operations/kds.html"),
  billing: appUrl("pages/operations/billing.html"),
  menu: appUrl("pages/admin/menu.html"),
  staff: appUrl("pages/admin/staff.html"),
  inventory: appUrl("pages/admin/inventory.html"),
  customers: appUrl("pages/admin/customers.html"),
};

const modalEl = () => document.querySelector("#modal");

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
const navIcon = (n) => `<img class="nav-icon" src="${appUrl(`assets/svg/${esc(n)}.svg`)}" alt="" aria-hidden="true" decoding="async">`;
const topbarIcon = (n, className = "topbar-svg") =>
  `<img class="${className}" src="${appUrl(`assets/svg/${esc(n)}.svg`)}" alt="" aria-hidden="true" decoding="async">`;

function renderUniversalSearchResults(query, activeSession, snapshot, workspace) {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  const allowedViews = ROLE_VIEWS[activeSession.role] || [];
  const sections = allowedViews
    .filter((view) => !normalizedQuery || VIEW_META[view]?.[0].toLowerCase().includes(normalizedQuery))
    .map((view) => ({ view, label: VIEW_META[view][0], detail: "Workspace page", icon: VIEW_META[view][1], query: "" }));
  const records = [];
  const addRecords = (items, view, type, getLabel, getDetail, getTerms) => {
    if (!normalizedQuery || !allowedViews.includes(view)) return;
    for (const item of items || []) {
      if (!getTerms(item).toLowerCase().includes(normalizedQuery)) continue;
      records.push({ view, label: getLabel(item), detail: type + (getDetail(item) ? ` · ${getDetail(item)}` : ""), icon: VIEW_META[view][1], query: getLabel(item) });
      if (records.length >= 10) return;
    }
  };

  addRecords(workspace.tables, "tables", "Table", (item) => item.name, (item) => item.floor, (item) => `${item.name} ${item.floor} ${item.type} ${item.status}`);
  addRecords(workspace.orders, "orders", "Order", (item) => formatOrderId(item), (item) => `${item.status} · ${tableName(item, workspace)}`, (item) => `${formatOrderId(item)} ${item.customerName} ${item.status} ${tableName(item, workspace)}`);
  addRecords(workspace.menu, "menu", "Menu item", (item) => item.name, (item) => item.category, (item) => `${item.name} ${item.category}`);
  addRecords(workspace.staff, "staff", "Staff member", (item) => item.name, (item) => item.role, (item) => `${item.name} ${item.role} ${item.staffId} ${item.mobile}`);
  addRecords(workspace.inventory, "inventory", "Inventory item", (item) => item.name, (item) => item.unit, (item) => `${item.name} ${item.unit}`);
  addRecords(workspace.customers, "customers", "Customer", (item) => item.name || item.phone, (item) => item.phone, (item) => `${item.name} ${item.phone}`);

  const results = [...sections.slice(0, normalizedQuery ? 4 : 8), ...records].slice(0, 12);
  if (!results.length) return `<div class="universal-search-empty">No matching pages or loaded records.</div>`;
  return results.map((result) =>
    `<button type="button" class="universal-search-result" role="option" data-search-view="${esc(result.view)}" data-search-query="${esc(result.query)}"><span class="universal-search-result-icon">${topbarIcon(result.icon)}</span><span class="universal-search-result-copy"><strong>${esc(result.label)}</strong><small>${esc(result.detail)}</small></span></button>`,
  ).join("");
}

export const badge = (t, c = String(t || "").toLowerCase()) =>
  `<span class="badge ${esc(c)}">${esc(String(t || "").replaceAll("_", " "))}</span>`;

export const btn = (label, action, id = "", style = "", i = "") =>
  `<button type="button" class="button ${style}" data-action="${action}" data-id="${esc(id)}">${i ? icon(i) : ""}${esc(label)}</button>`;

export const heading = (_title, _sub, action = "") =>
  action ? `<header class="page-heading page-actions">${action}</header>` : "";

export const empty = (text, i = "menu") => `<div class="empty">${icon(i)}<p>${esc(text)}</p></div>`;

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

export function showModal(title, content, printing = false, closable = true, dialogClass = "") {
  const modal = modalEl();
  if (!modal) return;
  if (modal.open) modal.close();
  if (modal.dataset.dialogClass) {
    modal.classList.remove(...modal.dataset.dialogClass.split(/\s+/).filter(Boolean));
  }
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.classList.toggle("printing", printing);
  modal.dataset.dialogClass = dialogClass || "";
  if (dialogClass) {
    modal.classList.add(...dialogClass.split(/\s+/).filter(Boolean));
  }
  modal.dataset.locked = closable ? "" : "1";
  const closeBtn = closable
    ? '<button type="button" class="icon-button" data-action="close" aria-label="Close dialog">×</button>'
    : "";
  modal.innerHTML = `<div class="modal-header"><h2 id="modal-title">${esc(title)}</h2>${closeBtn}</div><div class="modal-body">${content}</div>`;
  modal.showModal();
  document.body.classList.add("modal-open");
}

export function closeModal() {
  stopQRScanner();
  const modal = modalEl();
  if (!modal) return;
  modal.dataset.locked = "";
  if (modal.dataset.dialogClass) {
    modal.classList.remove(...modal.dataset.dialogClass.split(/\s+/).filter(Boolean));
    modal.dataset.dialogClass = "";
  }
  if (modal.open) modal.close();
  document.body.classList.remove("modal-open");
  modal.classList.remove("printing");
}

const notificationReadKey = "restroone_read_notifications";
const notificationDismissedKey = "restroone_dismissed_notifications";
const notificationSoundKey = "restroone_sound_alerts";
const notificationPushKey = "restroone_browser_push";

let cloudNotificationSyncFn = null;
const notificationViewState = { filter: "all", unreadOnly: false, query: "" };

export function registerCloudNotificationSync(fn) {
  cloudNotificationSyncFn = typeof fn === "function" ? fn : null;
}

function getStoredIdSet(storageKey) {
  try {
    return new Set(JSON.parse(localStorage.getItem(storageKey) || "[]"));
  } catch {
    return new Set();
  }
}

function saveStoredIdSet(storageKey, set) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...set].slice(-250)));
  } catch {
    /* ignore storage quota errors */
  }
}

const getReadNotifications = () => getStoredIdSet(notificationReadKey);
const saveReadNotifications = (read) => saveStoredIdSet(notificationReadKey, read);
const getDismissedNotifications = () => getStoredIdSet(notificationDismissedKey);
const saveDismissedNotifications = (dismissed) => saveStoredIdSet(notificationDismissedKey, dismissed);

function getNotificationPreferences() {
  const soundEnabled = typeof localStorage === "undefined" || localStorage.getItem(notificationSoundKey) !== "0";
  const pushSupported = typeof window !== "undefined" && "Notification" in window;
  const pushPermission = pushSupported ? window.Notification.permission : "denied";
  const pushEnabled =
    pushSupported &&
    pushPermission === "granted" &&
    typeof localStorage !== "undefined" &&
    localStorage.getItem(notificationPushKey) === "1";
  return { soundEnabled, pushSupported, pushPermission, pushEnabled };
}

function buildUniqueNotifications(workspace) {
  const read = getReadNotifications();
  const dismissed = getDismissedNotifications();
  const seenKeys = new Set();
  const items = [];
  const slaMinutes = Math.max(1, Number(workspace?.settings?.kotAlertMinutes || 15));

  for (const n of workspace?.notifications || []) {
    const dedupeKey = n.type === "bill_request" && n.orderId ? `bill-${n.orderId}` : `cloud-${n.id}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    const id = `cloud-${n.id}`;
    if (dismissed.has(id)) continue;
    const isBillReq = n.type === "bill_request";
    const isWaiterCall = n.type === "waiter_call";
    const isQrOrder = n.type === "qr_order";
    const category = isBillReq || isWaiterCall ? "urgent" : isQrOrder ? "orders" : "system";
    items.push({
      id,
      cloudId: n.id,
      category,
      priority: isBillReq || isWaiterCall ? 1 : 2,
      title: n.title || (isBillReq ? "Bill Requested" : isWaiterCall ? "Table Assistance Requested" : "Notification"),
      detail: n.message || n.tableName || "Workspace alert",
      status: isBillReq ? "BILLING" : isWaiterCall ? "RESERVED" : isQrOrder ? "NEW" : "INFO",
      createdAt: Number(n.createdAt || 0),
      isRead: n.isRead || read.has(id),
      actionLabel: isBillReq ? "Settle →" : isQrOrder ? "Open KDS →" : isWaiterCall ? "View Tables →" : "",
      actionView: isBillReq ? "billing" : isQrOrder ? "kds" : isWaiterCall ? "tables" : "",
      actionQuery: n.tableName || (n.orderId ? formatOrderId(n.orderId) : ""),
    });
  }

  for (const order of workspace?.orders || []) {
    if (!["NEW", "READY", "PREPARING"].includes(order.status)) continue;
    const orderDisplay = formatOrderId(order);
    const tableLabel = tableName(order, workspace);
    const elapsedMins = order.createdAt ? Math.floor((Date.now() - order.createdAt) / 60000) : 0;

    if (["NEW", "PREPARING"].includes(order.status) && elapsedMins >= slaMinutes) {
      const delayId = `delay-${order.id}`;
      if (!dismissed.has(delayId)) {
        items.push({
          id: delayId,
          category: "urgent",
          priority: 0,
          title: `KOT Delayed: ${orderDisplay} (${elapsedMins}m)`,
          detail: `${tableLabel} · ${order.status} · Exceeded ${slaMinutes}m kitchen SLA`,
          status: "CANCELLED",
          statusLabel: "URGENT",
          createdAt: Number(order.createdAt || 0),
          isRead: read.has(delayId),
          actionLabel: "Open KDS →",
          actionView: "kds",
          actionQuery: orderDisplay,
        });
      }
    }

    const orderKey = `order-${order.id}`;
    if (seenKeys.has(orderKey) || dismissed.has(orderKey)) continue;
    seenKeys.add(orderKey);
    const itemCount = (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 1), 0);
    items.push({
      id: orderKey,
      category: "orders",
      priority: order.status === "READY" ? 2 : 3,
      title: `${orderDisplay} · ${tableLabel}`,
      detail: `${itemCount} item${itemCount === 1 ? "" : "s"} · ${fmt(order.totalAmount || 0)} · ${order.status.toLowerCase()}`,
      status: order.status,
      createdAt: Number(order.createdAt || 0),
      isRead: read.has(orderKey),
      actionLabel: order.status === "READY" ? "Open Billing →" : "Open KDS →",
      actionView: order.status === "READY" ? "billing" : "kds",
      actionQuery: orderDisplay,
    });
  }

  for (const item of workspace?.inventory || []) {
    if (Number(item.quantity) > Number(item.threshold || 0)) continue;
    const stockId = `stock-${item.id}`;
    if (dismissed.has(stockId)) continue;
    const outOfStock = Number(item.quantity) <= 0;
    items.push({
      id: stockId,
      category: "stock",
      priority: outOfStock ? 1 : 4,
      title: outOfStock ? `Out of Stock: ${item.name}` : `Low Stock: ${item.name}`,
      detail: `${item.quantity} ${item.unit || "units"} left (Min ${item.threshold} ${item.unit || "units"})`,
      status: outOfStock ? "CANCELLED" : "PREPARING",
      statusLabel: outOfStock ? "OUT OF STOCK" : "LOW STOCK",
      createdAt: 0,
      isRead: read.has(stockId),
      actionLabel: "Restock →",
      actionView: "inventory",
      actionQuery: item.name,
    });
  }

  const logs = workspace?.logs || [];
  for (let index = 0; index < Math.min(20, logs.length); index++) {
    const log = logs[index];
    const logId = `log-${log.id || index}-${log.createdAt || ""}`;
    if (dismissed.has(logId)) continue;
    items.push({
      id: logId,
      category: "system",
      priority: 5,
      title: log.message || "Workspace activity",
      detail: log.actor || "System update",
      status: "INFO",
      createdAt: Number(log.createdAt || 0),
      isRead: read.has(logId),
      actionLabel: "",
      actionView: "",
      actionQuery: "",
    });
  }

  return items.sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

function getLiveNotificationKeys(workspace) {
  return new Set(
    buildUniqueNotifications(workspace)
      .filter((item) => item.category !== "system" && !item.isRead)
      .map((item) => item.id),
  );
}

function syncBellBadge(workspace) {
  const notifications = buildUniqueNotifications(workspace);
  const unreadActionable = notifications.filter((item) => item.category !== "system" && !item.isRead);
  const urgentCount = unreadActionable.filter((item) => item.category === "urgent").length;
  const count = unreadActionable.length;
  const btnEl = document.querySelector('[data-action="notifications"]');
  if (!btnEl) return;
  btnEl.classList.toggle("has-unread", count > 0);
  btnEl.classList.toggle("has-urgent", urgentCount > 0);
  const existingBadge = btnEl.querySelector(".notification-count");
  if (count > 0) {
    const label = count > 99 ? "99+" : String(count);
    if (existingBadge) {
      existingBadge.textContent = label;
      existingBadge.classList.toggle("urgent", urgentCount > 0);
    } else {
      const span = document.createElement("span");
      span.className = `notification-count${urgentCount > 0 ? " urgent" : ""}`;
      span.textContent = label;
      btnEl.appendChild(span);
    }
  } else if (existingBadge) {
    existingBadge.remove();
  }
}

function renderNotifications(workspace) {
  const notifications = buildUniqueNotifications(workspace);
  const { filter, unreadOnly, query } = notificationViewState;
  const q = String(query || "").trim().toLowerCase();
  const counts = {
    all: notifications.length,
    urgent: notifications.filter((i) => i.category === "urgent").length,
    orders: notifications.filter((i) => i.category === "orders").length,
    stock: notifications.filter((i) => i.category === "stock").length,
    system: notifications.filter((i) => i.category === "system").length,
  };
  const filtered = notifications.filter((item) => {
    if (filter !== "all" && item.category !== filter) return false;
    if (unreadOnly && item.isRead) return false;
    if (q && !`${item.title} ${item.detail} ${item.statusLabel || item.status}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const totalUnread = notifications.filter((item) => !item.isRead).length;
  const urgentUnread = notifications.filter((item) => item.category === "urgent" && !item.isRead).length;
  const dismissedCount = getDismissedNotifications().size;
  const { soundEnabled, pushEnabled, pushSupported } = getNotificationPreferences();

  const tabMeta = [
    ["all", "All"],
    ["urgent", "Urgent"],
    ["orders", "Orders"],
    ["stock", "Low Stock"],
    ["system", "System"],
  ];

  return `<div class="notification-panel">
    <div class="notification-summary">
      <div class="notification-summary-left">
        <strong>${totalUnread} unread</strong>
        ${urgentUnread ? `<span class="badge closed">${urgentUnread} urgent</span>` : ""}
      </div>
      <div class="notification-tools">
        <button type="button" class="button small secondary" data-action="toggle-notification-sound" title="Toggle alert chime">
          ${soundEnabled ? "🔔 Sound On" : "🔕 Muted"}
        </button>
        ${
          pushSupported
            ? `<button type="button" class="button small secondary" data-action="toggle-browser-push" title="Desktop push alerts when backgrounded">
                ${pushEnabled ? "🖥 Desktop On" : "🖥 Desktop Alerts"}
              </button>`
            : ""
        }
        ${totalUnread ? `<button type="button" class="inline-link" data-action="mark-all-notifications">Mark all read</button>` : ""}
      </div>
    </div>

    <div class="notification-controls">
      <div class="notification-filters">
        ${tabMeta
          .map(
            ([key, label]) =>
              `<button type="button" class="chip ${filter === key ? "active" : ""}" data-action="notification-filter" data-id="${key}">${label} <span class="chip-count">${counts[key]}</span></button>`,
          )
          .join("")}
        <button type="button" class="chip ${unreadOnly ? "active" : ""}" data-action="notification-unread-toggle">Unread Only</button>
      </div>
      <input id="notification-search" class="notification-search" type="search" placeholder="Search table, #ORD, item or staff…" value="${esc(query)}" autocomplete="off">
    </div>

    <div class="notification-list">${
      filtered
        .map((item) => {
          const badgeText = item.statusLabel || item.status;
          const timeText = item.createdAt ? ago(item.createdAt) : "";
          return `<article class="notification-item severity-${esc(item.category)} ${item.isRead ? "read" : "unread"}">
            <div class="notification-item-main">
              <div class="notification-item-top">
                <strong>${esc(item.title)}</strong>
                ${timeText ? `<small class="notification-time">${esc(timeText)}</small>` : ""}
              </div>
              <small>${esc(item.detail)}</small>
              <div class="notification-item-links">
                ${item.actionView ? `<button type="button" class="inline-link" data-search-view="${esc(item.actionView)}" data-search-query="${esc(item.actionQuery || "")}">${esc(item.actionLabel)}</button>` : ""}
                ${item.isRead ? "" : `<button type="button" class="inline-link" data-action="mark-notification-read" data-id="${esc(item.id)}">Mark read</button>`}
                <button type="button" class="inline-link notification-dismiss" data-action="dismiss-notification" data-id="${esc(item.id)}">Dismiss</button>
              </div>
            </div>
            <div class="notification-item-actions">
              ${badge(badgeText, item.status === "INFO" ? "" : item.status.toLowerCase())}
            </div>
          </article>`;
        })
        .join("") || empty(q || unreadOnly ? "No matching notifications" : "All caught up — no notifications", "bell")
    }</div>

    <div class="notification-footer">
      <div class="row-start" style="gap:12px">
        <button type="button" class="notification-clear" data-action="clear-read-notifications">Clear read</button>
        <button type="button" class="notification-clear" data-action="clear-notifications">Clear all</button>
      </div>
      ${dismissedCount ? `<button type="button" class="inline-link" data-action="restore-notifications">Restore cleared (${dismissedCount})</button>` : ""}
    </div>
  </div>`;
}

function refreshOpenNotificationsModal(workspace) {
  const modal = modalEl();
  if (!modal?.open) return;
  const panel = modal.querySelector(".notification-panel");
  if (!panel) return;
  const tpl = document.createElement("template");
  tpl.innerHTML = renderNotifications(workspace);
  const nextPanel = tpl.content.querySelector(".notification-panel");
  if (!nextPanel) return;
  for (const sel of [".notification-summary", ".notification-filters", ".notification-list", ".notification-footer"]) {
    const curNode = panel.querySelector(sel);
    const nextNode = nextPanel.querySelector(sel);
    if (curNode && nextNode) curNode.replaceWith(nextNode);
  }
}

let liveNotificationKeys = null;

modalEl()?.addEventListener("cancel", (event) => {
  if (modalEl()?.dataset.locked === "1") event.preventDefault();
});
modalEl()?.addEventListener("close", () => {
  stopQRScanner();
  document.body.classList.remove("modal-open");
});

export function confirmAction(title, text, action, id) {
  showModal(
    title,
    `<p class="muted">${esc(text)}</p><div class="form-actions">${btn("Cancel", "close", "", "secondary")}${btn("Confirm", "confirm-" + action, id, "danger")}</div>`,
  );
}

/**
 * Prompts for the 4-digit Manager PIN when configured in restaurant settings.
 * Resolves `true` if no PIN is configured or if the entered PIN matches `settings.managerPin`.
 */
export function requireManagerPin(settings, actionLabel = "perform this action") {
  const expected = String(settings?.managerPin || "").trim();
  if (!expected) return Promise.resolve(true);

  return new Promise((resolve) => {
    const dialog = document.querySelector("#modal");
    if (!dialog) {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      dialog.removeEventListener("close", onDialogClose);
      resolve(result);
    };

    const onDialogClose = () => finish(false);
    dialog.addEventListener("close", onDialogClose);

    showModal(
      "Manager Security PIN",
      `<form id="manager-pin-verify-form" class="pin-verify-box">
        <p class="muted">Enter the 4-digit Manager PIN to <strong>${esc(actionLabel)}</strong>.</p>
        <label>4-Digit Manager PIN
          <input name="pin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required autocomplete="off" placeholder="••••" class="pin-verify-input">
        </label>
        <p class="form-error" hidden></p>
        <div class="form-actions">
          <button type="button" class="button secondary" data-pin-cancel>Cancel</button>
          <button type="submit" class="button">Verify &amp; Proceed</button>
        </div>
      </form>`,
    );

    const form = dialog.querySelector("#manager-pin-verify-form");
    const input = form?.querySelector('input[name="pin"]');
    const errEl = form?.querySelector(".form-error");
    const cancelBtn = form?.querySelector("[data-pin-cancel]");

    setTimeout(() => input?.focus(), 40);

    cancelBtn?.addEventListener("click", () => {
      closeModal();
      finish(false);
    });

    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const entered = String(input?.value || "").trim();
      if (entered !== expected) {
        if (errEl) {
          errEl.textContent = "Invalid 4-digit Manager PIN. Please try again.";
          errEl.hidden = false;
        }
        if (input) {
          input.value = "";
          input.focus();
        }
        return;
      }
      closeModal();
      finish(true);
    });
  });
}

export function loginRedirectUrl() {
  return appUrl("pages/auth/portals.html");
}

/**
 * Disables or re-enables all inputs, selects, textareas, and buttons inside a form during async submission.
 * @param {HTMLFormElement|null} form
 * @param {boolean} busy
 */
export function setFormBusy(form, busy) {
  if (!form) return;
  form.setAttribute("aria-busy", busy ? "true" : "false");
  for (const el of form.querySelectorAll("input, select, textarea, button")) {
    if (busy) {
      el.dataset.wasDisabled = el.disabled ? "1" : "";
      el.disabled = true;
    } else {
      el.disabled = el.dataset.wasDisabled === "1";
      delete el.dataset.wasDisabled;
    }
  }
}

let authLoaderImage = null;
let authLoaderImageVisibility = "";

export function setAuthLoading(busy, message = "Please wait") {
  let overlay = document.querySelector("#auth-loading-overlay");
  if (!busy) {
    overlay?.remove();
    if (authLoaderImage) authLoaderImage.style.visibility = authLoaderImageVisibility;
    authLoaderImage = null;
    authLoaderImageVisibility = "";
    return;
  }

  if (overlay) {
    overlay.setAttribute("aria-label", message);
    overlay.querySelector(".auth-loader-label").textContent = message;
    return;
  }

  authLoaderImage = [...document.querySelectorAll(".desktop-brand-logo, .mobile-brand-logo")].find((image) => {
    const rect = image.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(image).visibility !== "hidden";
  });
  if (!authLoaderImage) return;

  const rect = authLoaderImage.getBoundingClientRect();
  const naturalWidth = authLoaderImage.naturalWidth || rect.width;
  const naturalHeight = authLoaderImage.naturalHeight || rect.height;
  const scale = Math.min(rect.width / naturalWidth, rect.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  authLoaderImageVisibility = authLoaderImage.style.visibility;
  authLoaderImage.style.visibility = "hidden";

  overlay = document.createElement("div");
  overlay.id = "auth-loading-overlay";
  overlay.className = "auth-loader-overlay";
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-live", "polite");
  overlay.setAttribute("aria-label", message);
  overlay.style.left = `${rect.left + (rect.width - width) / 2}px`;
  overlay.style.top = `${rect.top + (rect.height - height) / 2}px`;
  overlay.style.width = `${width}px`;
  overlay.style.height = `${height}px`;
  overlay.innerHTML = `<div class="brand-loader-mark" aria-hidden="true">${"<span></span>".repeat(16)}</div><span class="auth-loader-label"></span>`;
  overlay.querySelector(".auth-loader-label").textContent = message;
  document.body.append(overlay);
}

/**
 * Verifies that the active authenticated user's role is permitted on the current HTML page.
 * Shows an unauthorized toast alert and redirects back to the role's dedicated workspace if not.
 * @param {object} activeSession
 * @param {string} [page]
 * @returns {boolean}
 */
export function enforceRoleRouteGuard(activeSession, page = document.body?.dataset.page || "") {
  if (!activeSession || !page) return true;
  const role = activeSession.sourceRole || activeSession.role;
  const hashView = page === "dashboard" && typeof location !== "undefined" ? location.hash.slice(1) : "";
  if (hashView && ROLE_VIEWS[activeSession.role]?.includes(hashView)) {
    Logger.debug("RouteGuard", "Allowing permitted dashboard sub-view", {
      page,
      hashView,
      role: activeSession.role,
    });
    return true;
  }
  if (isPageAllowedForRole(page, role)) return true;

  const targetPage = getLandingPageForRole(role);
  Logger.warn("RouteGuard", "Unauthorized page access blocked", {
    page,
    role: activeSession.role,
    sourceRole: activeSession.sourceRole,
    redirectTo: targetPage,
  });
  notify(`Unauthorized access. Redirecting to ${targetPage}...`);
  setTimeout(() => {
    window.location.replace(targetPage);
  }, 750);
  return false;
}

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

const fmtPct = (v) => Number((Number(v) || 0).toFixed(2));

export function renderSummary(t) {
  const incl = t.inclusiveTax ? " Incl." : "";
  const halfRate = fmtPct((Number(t.taxRate) || 0) / 2);
  return `<div class="bill-summary">
    <div class="row"><span>${t.inclusiveTax ? "Item Total (Incl. Tax)" : "Subtotal"}</span><span>${fmt(t.inclusiveTax ? t.lineTotal : t.subtotal)}</span></div>
    ${t.discount ? `<div class="row"><span>Discount</span><span>- ${fmt(t.discount)}</span></div>` : ""}
    ${t.serviceCharge ? `<div class="row"><span>Service Charge</span><span>${fmt(t.serviceCharge)}</span></div>` : ""}
    <div class="row"><span>CGST (${halfRate}%${incl})</span><span>${fmt(t.cgst)}</span></div>
    <div class="row"><span>SGST (${halfRate}%${incl})</span><span>${fmt(t.sgst)}</span></div>
    <div class="row total"><span>Grand Total</span><span>${fmt(t.grandTotal)}</span></div>
  </div>`;
}

export function renderTicketCard(o, w, activeSession, kitchen = false) {
  const badgeMeta = OrderModel.badgeInfo(o);
  const slaMins = Number(w.settings?.kotAlertMinutes) || 15;
  const elapsedMins = Math.floor((Date.now() - (o.createdAt || Date.now())) / 60000);
  const isSlaOverdue = ["NEW", "PREPARING"].includes(o.status) && !o.paid && elapsedMins >= slaMins;
  const canKitchenProgress = kitchen || ["Owner", "Manager"].includes(activeSession.role);
  const canSettle =
    !kitchen &&
    !o.paid &&
    !["REJECTED", "CANCELLED"].includes(o.status) &&
    (OrderModel.isDineIn(o)
      ? ["SERVED", "BILLING"].includes(o.sourceStatus)
      : ["READY", "SERVED", "BILLING"].includes(o.sourceStatus)) &&
    ["Cashier", "Owner", "Manager"].includes(activeSession.role);
  return `<article class="card ticket ${o.status.toLowerCase()}${o.paid ? " paid" : ""}${isSlaOverdue ? " sla-overdue" : ""}">
    <div class="row"><h3 style="margin:0">${esc(formatOrderId(o))}</h3><div class="row-start" style="gap:6px">${isSlaOverdue ? badge("DELAYED", "rejected") : ""}${badge(badgeMeta.label, badgeMeta.style)}</div></div>
    <div class="ticket-meta"><span>${esc(tableName(o, w))} · ${esc(o.orderType)}</span><span>${ago(o.createdAt)}</span></div>
    <div class="ticket-lines">${o.items
      .map(
        (i) =>
          `<div class="ticket-line"><span><strong>${i.quantity}×</strong> ${esc(i.name)}${i.variant || i.addons.length ? `<small>${esc([i.variant, ...i.addons.map((a) => a.name)].filter(Boolean).join(", "))}</small>` : ""}</span>${i.note ? `<small class="muted">${esc(i.note)}</small>` : ""}${kitchen ? "" : `<strong>${fmt(OrderModel.calculateRowTotal(i.price, i.quantity))}</strong>`}</div>`,
      )
      .join("")}</div>
    ${o.note ? `<div class="ticket-note">${esc(o.note)}</div>` : ""}
    ${o.rejectionReason ? `<div class="ticket-note">Rejected: ${esc(o.rejectionReason)}</div>` : ""}
    <div class="row" style="margin-top:16px"><strong>${fmt(OrderModel.calculateTotals(o, w.settings).grandTotal)}</strong>${o.paid && String(badgeMeta.label || "").includes("PAID") ? "" : badge(o.paid ? "PAID" : "UNPAID", o.paid ? "paid" : "orange")}</div>
    <div class="ticket-footer">
      ${btn("Details", "order-detail", o.id, "small secondary")}
      ${canKitchenProgress && o.status === "NEW" ? btn("Accept & Prepare", "transition", o.id + ":PREPARING", "small") + (kitchen && !o.paid ? btn("Reject", "reject-order", o.id, "small danger") : "") : ""}
      ${canKitchenProgress && o.status === "PREPARING" ? btn("Ready to Serve", "transition", o.id + ":READY", "small") : ""}
      ${o.status === "READY" && ["Waiter", "Owner", "Manager"].includes(activeSession.role) ? btn("Mark as Served", "transition", o.id + ":SERVED", "small") : ""}
      ${canSettle ? btn("Settle Bill", "settle", o.id, "small") : ""}
      ${o.paid ? btn("Receipt", "receipt", o.id, "small secondary") : ""}
      ${o.paid && !OrderModel.isDineIn(o) && o.sourceStatus !== "COMPLETED" && ["Owner", "Manager", "Cashier"].includes(activeSession.role) ? btn("Confirm Hand Over", "handover", o.id, "small") : ""}
    </div>
    ${kitchen ? renderItemProgressPanel(o, activeSession) : ""}
  </article>`;
}

export function renderItemProgressPanel(o, activeSession) {
  if (o.paid || !["Kitchen", "Owner", "Manager", "Waiter"].includes(activeSession.role)) return "";
  return `<h3 style="margin-top:20px">Item Progress</h3><div class="stack">${o.items
    .map((i, idx) => {
      const status = i.itemStatus || (o.status === "NEW" ? "PENDING" : o.status);
      const next = status === "PENDING" ? "PREPARING" : status === "PREPARING" ? "READY" : status === "READY" ? "SERVED" : "";
      const can =
        next === "SERVED"
          ? ["Waiter", "Owner", "Manager"].includes(activeSession.role)
          : ["Kitchen", "Owner", "Manager"].includes(activeSession.role);
      return `<div class="item-progress-row"><div><strong>${esc(i.name)}</strong><small>${i.quantity} ordered · ${i.readyQuantity || 0} ready</small></div>${badge(status)}<div class="row-start">${next && can ? btn(next === "PREPARING" ? "Prepare" : next === "READY" ? "Ready" : "Serve", "item-progress", JSON.stringify([o.id, i.id, next, idx]), "small") : ""}${["PENDING", "PREPARING"].includes(status) && ["Kitchen", "Owner", "Manager"].includes(activeSession.role) ? btn("Reject Item", "item-reject", JSON.stringify([o.id, i.id, idx]), "small danger") : ""}${!["REJECTED", "VOIDED", "SERVED"].includes(status) && ["Owner", "Manager", "Cashier", "Waiter"].includes(activeSession.role) ? btn("Void Item", "void-item", JSON.stringify([o.id, i.id, idx]), "small danger") : ""}</div></div>`;
    })
    .join("")}</div>`;
}

export function showOrderDetailModal(o, w, activeSession) {
  const isKitchen = activeSession.role === "Kitchen";
  showModal(
    `Order ${formatOrderId(o)}`,
    `${renderTicketCard(o, w, activeSession, isKitchen)}
     <div class="review-row"><span>Customer</span><span>${esc(o.customerName || "Walk-in")}</span></div>
     <div class="review-row"><span>Ordered At</span><span>${dateStr(o.createdAt)}</span></div>
     ${isKitchen ? "" : renderItemProgressPanel(o, activeSession)}
     ${renderSummary(OrderModel.calculateTotals(o, w.settings))}
     <div class="form-actions">
       ${!o.paid && !["CANCELLED", "REJECTED"].includes(o.status) && ["Owner", "Manager", "Waiter", "Cashier"].includes(activeSession.role) ? btn("Add Items", "append-order", o.id, "secondary") : ""}
       ${["READY", "SERVED"].includes(o.status) && !o.paid && ["Owner", "Manager", "Waiter"].includes(activeSession.role) ? btn("Generate Bill", "request-bill", o.id) : ""}
       ${o.status === "NEW" && !o.paid && ["Owner", "Manager", "Cashier", "Waiter"].includes(activeSession.role) ? btn("Cancel Order", "cancel-order", o.id, "danger") : ""}
     </div>`,
  );
}

export function showReceiptModal(o, w, { settledJustNow = false } = {}) {
  if (!o?.paid) throw new Error("Settle the order before printing");
  const s = o.receiptSettings || w.settings;
  const t = OrderModel.calculateTotals(o, w.settings);

  const tableLabel = tableName(o, w);
  const waiterName = o.waiterName || o.orderedBy || o.staffName || "";
  const cleanPrefix = String(s.receiptPrefix || "").replace(/-+$/, "");
  const cleanOrd = formatOrderId(o).replace(/^#/, "");
  const billNo = cleanPrefix ? `${cleanPrefix}-${cleanOrd}` : `#${cleanOrd}`;
  const incl = t.inclusiveTax ? " Incl." : "";

  const paperClass = s.paperSize === "58mm" ? " receipt-58mm" : s.paperSize === "A4" ? " receipt-a4" : "";
  const tplSlug = String(s.billTemplate || "Classic Thermal").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const fontFamSlug = String(s.billFontFamily || "").includes("Sans")
    ? " receipt-ff-sans"
    : String(s.billFontFamily || "").includes("Serif")
      ? " receipt-ff-serif"
      : "";
  const alignClass = s.billHeaderAlign === "Left" ? " receipt-align-left" : "";
  const logoSizeClass = s.billLogoSize === "Small" ? " receipt-logo-sm" : s.billLogoSize === "Large" ? " receipt-logo-lg" : "";
  const fontClass = s.printerFontSize === "Compact" ? " receipt-font-compact" : s.printerFontSize === "Large" ? " receipt-font-large" : "";
  const showRate = s.showRateColumn !== false;
  const divLine =
    s.billDividerStyle === "Dotted"
      ? "................................"
      : s.billDividerStyle === "Solid"
        ? "________________________________"
        : s.billDividerStyle === "Double"
          ? "================================"
          : "--------------------------------";
  const accentStyle = s.billAccentColor ? `style="--receipt-accent:${esc(s.billAccentColor)}"` : "";
  const billTitle = s.billTitle || "TAX INVOICE";
  const upiQrUrl =
    s.showUpiQrOnReceipt !== false && s.upiId
      ? `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(`upi://pay?pa=${s.upiId}&pn=${s.upiPayeeName || s.restaurantName || "MultiRestro"}&am=${Number(t.grandTotal || 0).toFixed(2)}&cu=INR`)}`
      : "";
  lastRenderedReceipt = { order: o, workspace: w };
  const connMode = s.printerConnection || "Browser Print";

  showModal(
    settledJustNow ? "Bill Generated Successfully" : `Thermal Receipt · ${formatOrderId(o)}`,
    `<article class="receipt thermal-receipt receipt-tpl-${esc(tplSlug)}${fontFamSlug}${paperClass}${alignClass}${logoSizeClass}${fontClass}" id="thermal-receipt" ${accentStyle}>
      <!-- ── RESTAURANT HEADER ── -->
      <header class="receipt-header">
        ${s.showLogo ? `<img src="${esc(s.logoUrl || appUrl("assets/images/logo-192.png"))}" alt="Logo" class="receipt-logo">` : ""}
        <h2 class="receipt-restaurant-name">${esc(s.restaurantName)}</h2>
        ${billTitle ? `<p class="receipt-bill-title">${esc(billTitle)}</p>` : ""}
        ${s.receiptHeader ? `<p class="receipt-tagline">${esc(s.receiptHeader)}</p>` : ""}
        ${s.billSubHeader ? `<p class="receipt-tagline">${esc(s.billSubHeader)}</p>` : ""}
        ${s.address ? `<p class="receipt-address">${esc(s.address)}</p>` : ""}
        ${s.phone ? `<p class="receipt-phone">Tel: ${esc(s.phone)}</p>` : ""}
        ${s.showGstinOnReceipt !== false && s.gstin ? `<p class="receipt-gstin">GSTIN: ${esc(s.gstin)}</p>` : ""}
        ${s.showGstinOnReceipt !== false && s.fssai ? `<p class="receipt-fssai">FSSAI: ${esc(s.fssai)}</p>` : ""}
      </header>

      <!-- ── RECEIPT DIVIDER ── -->
      <div class="receipt-divider">${divLine}</div>

      <!-- ── BILL META ── -->
      <div class="receipt-meta">
        <div class="receipt-meta-row"><span>Bill No:</span><span>${esc(billNo)}</span></div>
        <div class="receipt-meta-row"><span>Date/Time:</span><span>${dateStr(o.paidAt)}</span></div>
        <div class="receipt-meta-row"><span>Table:</span><span>${esc(tableLabel)}</span></div>
        ${waiterName && s.showWaiterName !== false ? `<div class="receipt-meta-row"><span>Waiter:</span><span>${esc(waiterName)}</span></div>` : ""}
        <div class="receipt-meta-row"><span>Order Type:</span><span>${esc(o.orderType || "Dine In")}</span></div>
        ${s.showCustomer && o.customerName ? `<div class="receipt-meta-row"><span>Customer:</span><span>${esc(o.customerName)}</span></div>` : ""}
        ${s.showCustomer && o.customerPhone ? `<div class="receipt-meta-row"><span>Mobile:</span><span>${esc(o.customerPhone)}</span></div>` : ""}
      </div>

      <!-- ── ITEMS DIVIDER ── -->
      <div class="receipt-divider">${divLine}</div>

      <!-- ── ORDER ITEMS ── -->
      <table class="receipt-items">
        <thead>
          <tr>
            <th class="item-col-name">Item</th>
            <th class="item-col-qty">Qty</th>
            ${showRate ? `<th class="item-col-rate">Rate</th>` : ""}
            <th class="item-col-amt">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${o.items.map((i) => {
            const lineTotal = OrderModel.calculateRowTotal(i.price, i.quantity);
            return `<tr>
              <td class="item-col-name">
                ${esc(i.name)}
                ${i.variant ? `<br><span class="receipt-variant">${esc(i.variant)}</span>` : ""}
                ${i.addons && i.addons.length ? `<br><span class="receipt-variant">${esc(i.addons.map((a) => a.name).join(", "))}</span>` : ""}
                ${s.showBillItemNotes && i.notes ? `<br><span class="receipt-variant">Note: ${esc(i.notes)}</span>` : ""}
              </td>
              <td class="item-col-qty">${i.quantity}</td>
              ${showRate ? `<td class="item-col-rate">${fmt(i.price)}</td>` : ""}
              <td class="item-col-amt">${fmt(lineTotal)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>

      <!-- ── TOTALS DIVIDER ── -->
      <div class="receipt-divider">${divLine}</div>

      <!-- ── BILL TOTALS ── -->
      <div class="receipt-totals">
        <div class="receipt-total-row"><span>${t.inclusiveTax ? "Taxable Base" : "Subtotal"}</span><span>${fmt(t.subtotal)}</span></div>
        ${t.discount ? `<div class="receipt-total-row"><span>Discount</span><span>- ${fmt(t.discount)}</span></div>` : ""}
        ${t.serviceCharge ? `<div class="receipt-total-row"><span>Service Charge</span><span>${fmt(t.serviceCharge)}</span></div>` : ""}
        ${s.showTaxBreakup !== false ? `<div class="receipt-total-row"><span>CGST (${fmtPct((Number(t.taxRate) || 0) / 2)}%${incl})</span><span>${fmt(t.cgst)}</span></div>
        <div class="receipt-total-row"><span>SGST (${fmtPct((Number(t.taxRate) || 0) / 2)}%${incl})</span><span>${fmt(t.sgst)}</span></div>` : ""}
      </div>

      <!-- ── GRAND TOTAL ── -->
      <div class="receipt-divider">================================</div>
      <div class="receipt-grand-total">
        <span>GRAND TOTAL</span>
        <span>${fmt(t.grandTotal)}</span>
      </div>
      <div class="receipt-divider">================================</div>

      <!-- ── PAYMENT INFO ── -->
      <div class="receipt-payment">
        <div class="receipt-total-row receipt-payment-method"><span>Payment Mode</span><span>${esc(o.paymentMethod || "Cash")} ✓ PAID</span></div>
        ${(o.paymentMethod || "Cash") === "Cash" && o.received > 0 ? `
          <div class="receipt-total-row"><span>Received</span><span>${fmt(o.received)}</span></div>
          <div class="receipt-total-row"><span>Change</span><span>${fmt(o.change)}</span></div>
        ` : ""}
      </div>

      <!-- ── FOOTER ── -->
      <div class="receipt-divider">${divLine}</div>
      ${upiQrUrl ? `<div class="receipt-upi-qr"><img src="${esc(upiQrUrl)}" alt="UPI Payment QR" width="96" height="96"><small>Scan &amp; Pay via UPI (${esc(s.upiId)})</small></div>` : ""}
      ${s.receiptFooter ? `<p class="receipt-footer-msg">${esc(s.receiptFooter)}</p>` : ""}
      ${s.billSocialHandle ? `<p class="receipt-social-line">${esc(s.billSocialHandle)}</p>` : ""}
      ${s.billTerms ? `<p class="receipt-terms">${esc(s.billTerms)}</p>` : ""}
      <p class="receipt-footer-brand">Thank you for dining with us!</p>
      ${s.showPoweredBy !== false ? `<p class="receipt-footer-brand" style="font-size:9px;margin-top:4px">Powered by MultiRestro POS</p>` : ""}
    </article>
    <div class="form-actions print-actions">
      ${btn("Close", "close", "", "secondary")}
      ${connMode !== "Browser Print" ? btn("Browser / PDF", "print-browser", "", "secondary") : ""}
      ${btn(connMode !== "Browser Print" ? `🖨 Print (${connMode})` : `🖨 Print Receipt (${s.paperSize || "80mm"})`, "print", "", "", "export")}
    </div>`,
    true,
  );
}

export function renderShell(activeSession, snapshot, workspace, activeView, allowedViews, content) {
  const previousShell = document.querySelector(".shell");
  const savedCollapsed = typeof localStorage !== "undefined" ? localStorage.getItem("restroone_sidebar_collapsed") : null;
  const page = typeof document !== "undefined" ? document.body?.dataset.page || "" : "";
  const defaultCollapsed = page === "pos" && window.innerWidth <= 1360 ? true : savedCollapsed === "1";
  const sidebarStartsHidden =
    window.innerWidth > 850
      ? previousShell
        ? previousShell.classList.contains("sidebar-collapsed")
        : defaultCollapsed
      : false;
  const desktopOpen = window.innerWidth > 850 && !sidebarStartsHidden;
  const notificationCount = getLiveNotificationKeys(workspace).size;
  return `<div class="shell${sidebarStartsHidden ? " sidebar-collapsed" : ""}">
    <button type="button" class="nav-backdrop" data-action="close-nav" aria-label="Close navigation" tabindex="-1"></button>
    <aside class="sidebar" id="workspace-sidebar">
      <div class="brand">
        <img src="${esc(workspace.settings?.logoUrl || appUrl("assets/images/logo-256.png"))}" alt="MultiRestro">
        <div><strong>MultiRestro</strong><small>RESTAURANT WORKSPACE</small></div>
      </div>
      <div class="sidebar-scroll">
        <div class="nav-caption">WORKSPACE</div>
        <nav class="nav-list" aria-label="Main navigation">
          ${allowedViews
            .filter((v) => !["profile", "subscription", "help"].includes(v))
            .map(
              (v) =>
                `<button type="button" class="nav-item ${v === activeView ? "active" : ""}" data-view="${v}" ${v === activeView ? 'aria-current="page"' : ""}>${navIcon(VIEW_META[v][1])}${VIEW_META[v][0]}</button>`,
            )
            .join("")}
        </nav>
        <div class="sidebar-bottom">
          ${
            allowedViews.includes("subscription")
              ? `<div class="trial-card ${activeView === "subscription" ? "active" : ""}"><strong>${esc(workspace.plan)}</strong><p>Restaurant subscription</p><button class="inline-link" data-view="subscription">View subscription plans →</button></div>`
              : ""
          }
          <button class="nav-item ${activeView === "help" ? "active" : ""}" data-view="help" ${activeView === "help" ? 'aria-current="page"' : ""}>${navIcon("lock")}Help &amp; Support</button>
          <button class="nav-item" data-action="logout">${navIcon("logout")}Sign Out</button>
          <button class="nav-item profile-row ${activeView === "profile" ? "active" : ""}" data-view="profile" ${activeView === "profile" ? 'aria-current="page"' : ""}>
            <span class="avatar">${esc(activeSession.role.slice(0, 2).toUpperCase())}</span>
            <span><strong>${esc(activeSession.name)}</strong><small>${esc(activeSession.role)} · Connected</small></span>
          </button>
        </div>
      </div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <button class="icon-button mobile-menu" data-action="toggle-nav" aria-label="${desktopOpen ? "Hide sidebar" : "Open navigation"}" aria-controls="workspace-sidebar" aria-expanded="${desktopOpen ? "true" : "false"}"><span class="hamburger-icon" aria-hidden="true"><span></span><span></span><span></span></span></button>
          <div class="topbar-title"><span class="topbar-title-badge">${topbarIcon(VIEW_META[activeView][1], "topbar-title-icon")}</span><div class="topbar-title-copy"><span class="topbar-title-text">${VIEW_META[activeView][0]}</span><small>Restaurant operations</small></div></div>
        </div>
        <div class="topbar-right">
          <span class="badge orange" data-offline-badge hidden title="Working from offline cache">Offline</span>
          <button type="button" class="icon-button topbar-windows-button" data-action="windows-download-modal" data-windows-topbar hidden title="Download MultiRestro for Windows (PC App)" aria-label="Download MultiRestro for Windows"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#1d74d8" d="M2 3.5 11 2.2v8.9H2V3.5zm10.2-1.5L22 .6v10.5h-9.8V2zM2 12.2h9v8.9L2 19.8v-7.6zm10.2 0H22v10.6l-9.8-1.4v-9.2z"/></svg></button>
          ${["Owner", "Manager", "Waiter", "Cashier"].includes(activeSession.role) ? '<button type="button" class="button small secondary scan-qr-button" data-action="scan-qr" title="Scan Table QR" aria-label="Scan Table QR"><svg class="scan-qr-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4" rx="0.5"/><rect x="13" y="7" width="4" height="4" rx="0.5"/><rect x="7" y="13" width="4" height="4" rx="0.5"/><path d="M13 13h4v4h-4z"/></svg><span class="scan-qr-label">Scan QR</span></button>' : ""}
          <button type="button" class="button small topbar-new-order-button" data-action="new-order" title="New Order" aria-label="New Order">${icon("add")}<span>New Order</span></button>
          <span class="date-label muted"><img class="topbar-svg" src="${appUrl("assets/svg/calendar.svg")}" alt="" aria-hidden="true"><small>${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</small></span>
          <label class="workspace-picker" title="Switch Restaurant"><img class="topbar-svg" src="${appUrl("assets/svg/restaurant.svg")}" alt="" aria-hidden="true"><select class="workspace-select" id="workspace-select" aria-label="Restaurant workspace">
            ${snapshot.restaurants
              .filter((r) => !["DISABLED", "DELETED", "SUSPENDED"].includes(r.status))
              .map(
                (r) =>
                  `<option value="${esc(r.id)}" ${snapshot.activeRestaurantId === r.id ? "selected" : ""}>${esc(r.name)}</option>`,
              )
              .join("")}
          </select></label>
          <button class="icon-button notification-dot${notificationCount ? " has-unread" : ""}" data-action="notifications" aria-label="Notifications" title="Notifications">${topbarIcon("bell")}${notificationCount ? `<span class="notification-count">${notificationCount > 99 ? "99+" : notificationCount}</span>` : ""}</button>
          <div class="global-search">
            <button class="icon-button" data-action="toggle-search" aria-label="Open universal search" aria-expanded="false" aria-controls="universal-search-panel" title="Search (Ctrl+K)">${topbarIcon("search")}</button>
            <div class="global-search-panel" id="universal-search-panel" hidden>
              <label class="global-search-field"><span class="sr-only">Search workspace</span><img class="topbar-svg" src="${appUrl("assets/svg/search.svg")}" alt="" aria-hidden="true"><input id="universal-search" type="text" autocomplete="off" placeholder="Search pages and workspace records…"><button type="button" class="global-search-close" data-action="close-search" aria-label="Close search">${topbarIcon("close")}</button></label>
              <div class="global-search-results" id="universal-search-results" role="listbox" aria-label="Search results"></div>
              <small class="global-search-hint">Search pages and records available in this workspace view</small>
            </div>
          </div>
        </div>
      </header>
      <section class="content">
        ${renderSubscriptionBanner(activeSession, snapshot, workspace)}
        ${content}
      </section>
    </main>
  </div>`;
}

export function playAlertChime() {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem("restroone_sound_alerts") === "0") return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046.5, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.31);
  } catch {
    /* ignore audio autoplay blocks */
  }
}

export const SUBSCRIPTION_LOCKED_VIEWS = new Set([
  "tables",
  "pos",
  "orders",
  "kitchen",
  "billing",
  "menu",
  "staff",
  "inventory",
]);

function isViewBlockedBySubscription(targetView, activeSession, snapshot, workspace) {
  if (!activeSession || activeSession.role === "Admin") return false;
  if (!SUBSCRIPTION_LOCKED_VIEWS.has(targetView)) return false;
  const activeRestRaw = snapshot?.restaurants?.find((r) => r.id === snapshot.activeRestaurantId)?.raw || {};
  return evaluateSubscription({
    ...activeRestRaw,
    plan: workspace?.plan,
    subscription: workspace?.subscription || activeRestRaw.subscription,
  }).isExpired;
}

export function renderSubscriptionBanner(activeSession, snapshot, workspace) {
  if (!activeSession || activeSession.role === "Admin") return "";
  const activeRestRaw = snapshot?.restaurants?.find((r) => r.id === snapshot.activeRestaurantId)?.raw || {};
  const sub = evaluateSubscription({
    ...activeRestRaw,
    plan: workspace?.plan,
    subscription: workspace?.subscription || activeRestRaw.subscription,
  });
  if (sub.bannerLevel === "none") return "";

  const isOwnerOrManager = ["Owner", "Manager"].includes(activeSession.role);
  const days = Math.max(0, Number(sub.daysRemaining ?? 0));
  let text = "";
  let ctaLabel = "";

  if (sub.bannerLevel === "expired") {
    text = isOwnerOrManager
      ? "⛔ Subscription Has Expired — POS, KDS, and Billing mutations are paused."
      : "⛔ Restaurant Subscription Expired — POS operations are paused. Contact your owner or manager.";
    ctaLabel = "Upgrade Subscription";
  } else if (sub.bannerLevel === "urgent") {
    text = "Urgent: Your MultiRestro subscription expires in 1 day. Renew to avoid POS interruption.";
    ctaLabel = "Renew Now";
  } else {
    text = `Reminder: ${days} days left on your MultiRestro subscription. Renew early to keep operations uninterrupted.`;
    ctaLabel = "Renew Subscription";
  }

  return `<div class="sub-expiry-banner is-${sub.bannerLevel}" role="alert">
    <div class="sub-expiry-copy"><strong>${esc(text)}</strong></div>
    ${isOwnerOrManager ? `<button type="button" class="button small sub-expiry-btn" data-action="open-subscription-plans">${esc(ctaLabel)}</button>` : ""}
  </div>`;
}

export function showSubscriptionLockoutModal(activeSession) {
  const dlg = document.querySelector("#modal");
  if (dlg?.open && dlg.querySelector("[data-subscription-lockout-modal]")) return;

  const isOwnerOrManager = ["Owner", "Manager"].includes(activeSession?.role);
  if (isOwnerOrManager) {
    showModal(
      "⛔ Restaurant Pass Expired",
      `<div class="stack" data-subscription-lockout-modal="owner" style="gap:16px">
        <p style="margin:0;line-height:1.6">Your restaurant's POS &amp; Billing pass has ended.</p>
        <p style="margin:0;line-height:1.6">Upgrade your subscription pass to restore live order taking, kitchen KDS workstation, and cashier settlement center access.</p>
        <div class="form-actions">
          <button type="button" class="button secondary" data-action="close">Cancel</button>
          <button type="button" class="button" data-action="open-subscription-plans">Upgrade Subscription</button>
        </div>
      </div>`,
    );
    return;
  }

  showModal(
    "⛔ Restaurant Subscription Expired",
    `<div class="stack" data-subscription-lockout-modal="staff" style="gap:16px">
      <p style="margin:0;line-height:1.6">Your restaurant's subscription pass has ended. All live order taking, kitchen KDS workstation, and cashier settlement features are temporarily paused.</p>
      <p style="margin:0;line-height:1.6">Please inform your restaurant owner or manager to renew the subscription pass to resume service.</p>
      <div class="form-actions">
        <button type="button" class="button" data-action="logout">Logout Account</button>
      </div>
    </div>`,
  );
}

export function mountWorkspaceShell(activeSession, snapshot, workspace, activeView, allowedViews, content) {
  const root = document.querySelector("#root");
  if (!root || !activeSession) return;
  const prevSidebarScroll = root.querySelector(".sidebar-scroll")?.scrollTop || 0;
  root.innerHTML = renderShell(activeSession, snapshot, workspace, activeView, allowedViews, content);
  const nextSidebar = root.querySelector(".sidebar-scroll");
  if (nextSidebar && prevSidebarScroll > 0) nextSidebar.scrollTop = prevSidebarScroll;
  PwaManager.refreshUI();
  syncBellBadge(workspace);
  const currentKeys = getLiveNotificationKeys(workspace);
  if (liveNotificationKeys) {
    const newlyArrived = [...currentKeys].filter((key) => !liveNotificationKeys.has(key));
    if (newlyArrived.length) {
      playAlertChime();
      const firstAlert = buildUniqueNotifications(workspace).find((item) => newlyArrived.includes(item.id));
      const msg =
        newlyArrived.length === 1 && firstAlert
          ? `${firstAlert.title}`
          : `${newlyArrived.length} new operational notifications`;
      notify(msg);
      const { pushEnabled } = getNotificationPreferences();
      if (pushEnabled && document.hidden) {
        try {
          new window.Notification("MultiRestro Alert", { body: msg, icon: appUrl("assets/images/logo-256.png") });
        } catch {
          /* ignore OS notification errors */
        }
      }
    }
  }
  liveNotificationKeys = currentKeys;
  refreshOpenNotificationsModal(workspace);
}

export function bindSharedShellEvents({
  page,
  getSession,
  getSnapshot,
  getWorkspace,
  onSignOut,
  onSwitchRestaurant,
  onNavigateLocal,
  onShowReceipt,
}) {
  let mobileNavigation = window.innerWidth <= 850;
  const setNavOpen = (open) => {
    const shell = document.querySelector(".shell");
    if (!shell) return;
    if (mobileNavigation) {
      shell.classList.remove("sidebar-collapsed");
      shell.classList.toggle("nav-open", open);
      document.body.classList.toggle("nav-open", open);
    } else {
      shell.classList.remove("nav-open");
      shell.classList.toggle("sidebar-collapsed", !open);
      document.body.classList.remove("nav-open");
      try {
        localStorage.setItem("restroone_sidebar_collapsed", open ? "0" : "1");
      } catch {
        /* ignore */
      }
    }
    const toggle = shell.querySelector('[data-action="toggle-nav"]');
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? (mobileNavigation ? "Close navigation" : "Hide sidebar") : "Show sidebar");
    }
  };

  const closeUniversalSearch = () => {
    const panel = document.querySelector("#universal-search-panel");
    const toggle = document.querySelector('[data-action="toggle-search"]');
    if (panel) panel.hidden = true;
    toggle?.setAttribute("aria-expanded", "false");
  };

  const renderUniversalSearch = () => {
    const results = document.querySelector("#universal-search-results");
    if (!results) return;
    results.innerHTML = renderUniversalSearchResults(
      document.querySelector("#universal-search")?.value || "",
      getSession(),
      getSnapshot?.() || { restaurants: [] },
      getWorkspace(),
    );
  };

  const openUniversalSearch = () => {
    const panel = document.querySelector("#universal-search-panel");
    const toggle = document.querySelector('[data-action="toggle-search"]');
    if (!panel) return;
    panel.hidden = false;
    toggle?.setAttribute("aria-expanded", "true");
    renderUniversalSearch();
    requestAnimationFrame(() => document.querySelector("#universal-search")?.focus());
  };

  const applyPageSearch = (value) => {
    const input = document.querySelector("#view-search");
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const navigateToSearchResult = (targetView, searchQuery) => {
    closeUniversalSearch();
    if (modalEl()?.open) closeModal();
    const route = PAGE_ROUTES[targetView];
    if (route && window.location.pathname === route) {
      if (searchQuery) applyPageSearch(searchQuery);
      return;
    }
    if (!route && page === "dashboard" && onNavigateLocal) {
      onNavigateLocal(targetView);
      if (searchQuery) requestAnimationFrame(() => applyPageSearch(searchQuery));
      return;
    }
    const query = searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : "";
    if (route) {
      window.location.href = `${route}${query}`;
      return;
    }
    window.location.href = appUrl(`pages/admin/dashboard.html${query}#${targetView}`);
  };

  const initialDesktopOpen =
    page === "pos" && window.innerWidth <= 1360
      ? false
      : localStorage.getItem("restroone_sidebar_collapsed") !== "1";
  setNavOpen(mobileNavigation ? false : initialDesktopOpen);

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openUniversalSearch();
      return;
    }
    if (event.key === "Escape") {
      closeUniversalSearch();
      if (mobileNavigation) setNavOpen(false);
    }
  });
  window.addEventListener("resize", () => {
    const nextMobileNavigation = window.innerWidth <= 850;
    if (nextMobileNavigation === mobileNavigation) return;
    mobileNavigation = nextMobileNavigation;
    const initialDesktopOpen =
    page === "pos" && window.innerWidth <= 1360
      ? false
      : localStorage.getItem("restroone_sidebar_collapsed") !== "1";
  setNavOpen(mobileNavigation ? false : initialDesktopOpen);
  });

  document.addEventListener("click", async (event) => {
    if (!event.target.closest(".global-search")) closeUniversalSearch();
    const el = event.target.closest("[data-view],[data-action],[data-search-view]");
    if (!el) return;
    const activeSession = getSession();
    if (!activeSession) return;

    if (el.dataset.searchView) {
      if (isViewBlockedBySubscription(el.dataset.searchView, activeSession, getSnapshot(), getWorkspace())) {
        showSubscriptionLockoutModal(activeSession);
        return;
      }
      navigateToSearchResult(el.dataset.searchView, el.dataset.searchQuery || "");
      return;
    }

    if (el.dataset.view) {
      if (mobileNavigation) setNavOpen(false);
      const targetView = el.dataset.view;
      if (isViewBlockedBySubscription(targetView, activeSession, getSnapshot(), getWorkspace())) {
        showSubscriptionLockoutModal(activeSession);
        return;
      }
      if (PAGE_ROUTES[targetView]) {
        if (page !== targetView) {
          window.location.href = PAGE_ROUTES[targetView];
          return;
        }
      } else if (page !== "dashboard") {
        window.location.href = appUrl(`pages/admin/dashboard.html#${targetView}`);
        return;
      }
      if (onNavigateLocal) onNavigateLocal(targetView);
      return;
    }

    const a = el.dataset.action;
    const id = el.dataset.id || "";
    try {
      if (a === "close") {
        closeModal();
        return;
      }
      if (a === "logout") {
        localStorage.removeItem("role");
        localStorage.removeItem("staffId");
        localStorage.removeItem("staffName");
        localStorage.removeItem("restaurantId");
        localStorage.removeItem("restroone_restaurant_id");
        localStorage.removeItem("restroone_staff_permissions");
        await onSignOut();
        window.location.href = loginRedirectUrl();
        return;
      }
      if (a === "toggle-nav") {
        const shell = document.querySelector(".shell");
        const isOpen = mobileNavigation
          ? shell?.classList.contains("nav-open")
          : !shell?.classList.contains("sidebar-collapsed");
        setNavOpen(!isOpen);
        return;
      }
      if (a === "open-subscription-plans") {
        closeModal();
        if (page === "dashboard" && onNavigateLocal) {
          onNavigateLocal("subscription");
          return;
        }
        window.location.href = appUrl("pages/admin/dashboard.html#subscription");
        return;
      }
      if (a === "new-order") {
        if (activeSession.role !== "Admin" && evaluateSubscription(getWorkspace()).isExpired) {
          showSubscriptionLockoutModal(activeSession);
          return;
        }
        window.location.href = appUrl("pages/operations/pos.html");
        return;
      }
      if (a === "toggle-search") {
        const panel = document.querySelector("#universal-search-panel");
        if (panel?.hidden) openUniversalSearch();
        else closeUniversalSearch();
        return;
      }
      if (a === "close-search") {
        closeUniversalSearch();
        return;
      }
      if (a === "close-nav") {
        const initialDesktopOpen =
    page === "pos" && window.innerWidth <= 1360
      ? false
      : localStorage.getItem("restroone_sidebar_collapsed") !== "1";
  setNavOpen(mobileNavigation ? false : initialDesktopOpen);
        return;
      }
      if (a === "scan-qr") {
        await openQRScannerModal();
        return;
      }
      if (a === "print" || a === "print-browser") {
        const w = getWorkspace();
        const order = lastRenderedReceipt?.order;
        if (!order) {
          ThermalPrinter.printBrowser(w?.settings?.paperSize || "80mm");
          return;
        }
        try {
          const res = await ThermalPrinter.printReceipt(order, lastRenderedReceipt.workspace || w, {
            forceBrowser: a === "print-browser",
          });
          if (res.mode !== "Browser Print") notify(res.message);
        } catch (err) {
          ErrorHandler.showToast(`${err.message} — using Browser Print`, "error");
          ThermalPrinter.printBrowser(w?.settings?.paperSize || "80mm");
        }
        return;
      }
      if (a === "notifications") {
        const w = getWorkspace();
        showModal("Notifications", renderNotifications(w));
        syncBellBadge(w);
        return;
      }
      if (a === "notification-filter") {
        notificationViewState.filter = id || "all";
        showModal("Notifications", renderNotifications(getWorkspace()));
        return;
      }
      if (a === "notification-unread-toggle") {
        notificationViewState.unreadOnly = !notificationViewState.unreadOnly;
        showModal("Notifications", renderNotifications(getWorkspace()));
        return;
      }
      if (a === "toggle-notification-sound") {
        const { soundEnabled } = getNotificationPreferences();
        localStorage.setItem(notificationSoundKey, soundEnabled ? "0" : "1");
        if (!soundEnabled) playAlertChime();
        notify(soundEnabled ? "Notification sound muted" : "Notification sound enabled");
        showModal("Notifications", renderNotifications(getWorkspace()));
        return;
      }
      if (a === "toggle-browser-push") {
        if (!("Notification" in window)) {
          notify("Browser desktop notifications are not supported here");
          return;
        }
        const { pushEnabled } = getNotificationPreferences();
        if (pushEnabled) {
          localStorage.setItem(notificationPushKey, "0");
          notify("Desktop alerts paused");
          showModal("Notifications", renderNotifications(getWorkspace()));
          return;
        }
        const permission =
          window.Notification.permission === "granted"
            ? "granted"
            : await window.Notification.requestPermission();
        if (permission === "granted") {
          localStorage.setItem(notificationPushKey, "1");
          notify("Desktop background alerts enabled");
        } else {
          localStorage.setItem(notificationPushKey, "0");
          notify("Desktop notification permission was not granted");
        }
        showModal("Notifications", renderNotifications(getWorkspace()));
        return;
      }
      if (a === "mark-notification-read") {
        const w = getWorkspace();
        const read = getReadNotifications();
        read.add(id);
        saveReadNotifications(read);
        if (id.startsWith("cloud-") && cloudNotificationSyncFn) {
          void cloudNotificationSyncFn([id.slice(6)]);
        }
        syncBellBadge(w);
        showModal("Notifications", renderNotifications(w));
        return;
      }
      if (a === "dismiss-notification") {
        const w = getWorkspace();
        const read = getReadNotifications();
        const dismissed = getDismissedNotifications();
        read.add(id);
        dismissed.add(id);
        saveReadNotifications(read);
        saveDismissedNotifications(dismissed);
        if (id.startsWith("cloud-") && cloudNotificationSyncFn) {
          void cloudNotificationSyncFn([id.slice(6)]);
        }
        syncBellBadge(w);
        showModal("Notifications", renderNotifications(w));
        return;
      }
      if (a === "mark-all-notifications") {
        const w = getWorkspace();
        const read = getReadNotifications();
        const allItems = buildUniqueNotifications(w);
        allItems.forEach((item) => read.add(item.id));
        saveReadNotifications(read);
        const cloudIds = allItems.filter((item) => item.cloudId && !item.isRead).map((item) => item.cloudId);
        if (cloudIds.length && cloudNotificationSyncFn) void cloudNotificationSyncFn(cloudIds);
        syncBellBadge(w);
        showModal("Notifications", renderNotifications(w));
        return;
      }
      if (a === "clear-read-notifications") {
        const w = getWorkspace();
        const dismissed = getDismissedNotifications();
        const readItems = buildUniqueNotifications(w).filter((item) => item.isRead);
        readItems.forEach((item) => dismissed.add(item.id));
        saveDismissedNotifications(dismissed);
        syncBellBadge(w);
        showModal("Notifications", renderNotifications(w));
        notify(readItems.length ? `Cleared ${readItems.length} read notification(s)` : "No read notifications to clear");
        return;
      }
      if (a === "clear-notifications") {
        const w = getWorkspace();
        const read = getReadNotifications();
        const dismissed = getDismissedNotifications();
        const allItems = buildUniqueNotifications(w);
        allItems.forEach((item) => {
          read.add(item.id);
          dismissed.add(item.id);
        });
        saveReadNotifications(read);
        saveDismissedNotifications(dismissed);
        const cloudIds = allItems.filter((item) => item.cloudId && !item.isRead).map((item) => item.cloudId);
        if (cloudIds.length && cloudNotificationSyncFn) void cloudNotificationSyncFn(cloudIds);
        syncBellBadge(w);
        showModal("Notifications", renderNotifications(w));
        return;
      }
      if (a === "restore-notifications") {
        const w = getWorkspace();
        saveDismissedNotifications(new Set());
        syncBellBadge(w);
        showModal("Notifications", renderNotifications(w));
        notify("Cleared notification history restored");
        return;
      }
      if (a === "receipt" && onShowReceipt) {
        onShowReceipt(id);
      }
    } catch (err) {
      notify(ErrorHandler.format(err));
    }
  });

  document.addEventListener("input", (event) => {
    if (event.target.id === "universal-search") {
      renderUniversalSearch();
      return;
    }
    if (event.target.id === "notification-search") {
      notificationViewState.query = event.target.value || "";
      refreshOpenNotificationsModal(getWorkspace());
    }
  });

  document.addEventListener("change", async (event) => {
    if (event.target.id !== "workspace-select") return;
    try {
      await onSwitchRestaurant(event.target.value);
    } catch (err) {
      notify(ErrorHandler.format(err));
    }
  });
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

export function openPhoneOTPModal() {
  showModal(
    "Sign In with Mobile OTP",
    `<form data-form="request-otp">
       <label>Mobile Number (+91)<input name="phone" type="tel" required placeholder="+91 98765 43210" autocomplete="tel"></label>
       <div id="recaptcha-container" style="margin-top:12px"></div>
       <p class="error-message" data-form-error role="alert"></p>
       <div class="form-actions">
         <button type="button" class="button secondary" data-action="close">Cancel</button>
         <button type="submit" class="button">Send OTP</button>
       </div>
     </form>`,
  );
}

export function openVerifyOTPModal(formattedPhone) {
  showModal(
    "Verify Mobile Number",
    `<p class="muted">Enter the code sent to ${esc(formattedPhone)}</p>
     <form data-form="verify-otp">
       <label>6-digit OTP<input name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" autocomplete="one-time-code"></label>
       <p class="error-message" data-form-error role="alert"></p>
       <div class="form-actions">
         <button type="button" class="button secondary" data-action="close">Cancel</button>
         <button type="submit" class="button">Verify &amp; Open Workspace</button>
       </div>
     </form>`,
  );
}

export function openResetPasswordModal() {
  showModal(
    "Reset Password",
    `<form data-form="reset-password">
       <label>Registered Email Address<input name="email" type="email" required placeholder="owner@restaurant.com" autocomplete="email"></label>
       <p class="error-message" data-form-error role="alert"></p>
       <div class="form-actions">
         <button type="button" class="button secondary" data-action="close">Cancel</button>
         <button type="submit" class="button">Send Reset Email</button>
       </div>
     </form>`,
  );
}

export function renderOnboardingWizard(root, step, titles, data) {
  let fields = "";
  if (step === 1) {
    fields = `
      <label>Owner Full Name *<input name="ownerName" type="text" value="${esc(data.ownerName)}" required maxlength="100"></label>
      <label>Restaurant Name *<input name="restaurantName" type="text" value="${esc(data.restaurantName)}" required maxlength="100"></label>
      <label>Owner Email<input name="ownerEmail" type="email" value="${esc(data.ownerEmail)}" maxlength="120"></label>
    `;
  } else if (step === 2) {
    fields = `
      <label>Restaurant Contact *<input name="phone" type="tel" value="${esc(data.phone)}" required pattern="[0-9+ ]{10,15}" placeholder="+91 9876543210"></label>
      <label>Restaurant Address *<textarea name="address" required maxlength="400">${esc(data.address)}</textarea></label>
    `;
  } else if (step === 3) {
    fields = `
      <label>GSTIN (Optional)<input name="gstin" type="text" value="${esc(data.gstin)}" maxlength="15"></label>
      <label>FSSAI License (Optional)<input name="fssai" type="text" value="${esc(data.fssai)}" maxlength="20"></label>
      <label class="check-label"><input type="checkbox" name="taxEnabled" ${data.taxEnabled ? "checked" : ""}>Charge Tax on Bills</label>
      <label>Default Tax Rate (%)<input name="taxRate" type="number" value="${esc(data.taxRate)}" required min="0" max="100" step="0.01"></label>
    `;
  } else if (step === 4) {
    fields = `
      <label>Receipt Invoice Prefix *<input name="receiptPrefix" type="text" value="${esc(data.receiptPrefix)}" required maxlength="12"></label>
      <label>UPI ID (Optional)<input name="upiId" type="text" value="${esc(data.upiId)}" maxlength="100" placeholder="merchant@upi"></label>
      <label class="check-label"><input type="checkbox" name="showLogo" ${data.showLogo ? "checked" : ""}>Show Logo on Receipts</label>
      <label class="check-label"><input type="checkbox" name="showCustomer" ${data.showCustomer ? "checked" : ""}>Show Customer Details</label>
    `;
  } else {
    fields = `
      ${Object.entries(data)
        .map(
          ([k, v]) =>
            `<div class="review-row"><span>${esc(k.replace(/([A-Z])/g, " $1"))}</span><strong>${esc(v === "" ? "—" : v)}</strong></div>`,
        )
        .join("")}
      <div class="notice" style="margin-top:16px">Submitting saves your restaurant setup and opens your Manager Workspace.</div>
    `;
  }

  root.innerHTML = `
    <div class="progress-label">STEP ${step} OF 5 · ${titles[step - 1]}</div>
    <div class="wizard-progress">${Array.from({ length: 5 }, (_, i) => `<span class="${i < step ? "active" : ""}"></span>`).join("")}</div>
    <form id="onboarding-form" data-form="onboarding" class="form-grid">
      ${fields}
      <p class="error-message" data-form-error role="alert"></p>
      <div class="form-actions">
        ${step > 1 ? '<button type="button" class="button secondary" data-action="onboard-back">Back</button>' : '<button type="button" class="button secondary" data-action="onboard-logout">Sign Out</button>'}
        <button type="submit" class="button">${step === 5 ? "Complete Setup & Launch →" : "Continue →"}</button>
      </div>
    </form>
  `;
}
