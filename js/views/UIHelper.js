/**
 * Shared UI Rendering, Modal, Toast, CSV Export & Workspace Shell View Helpers
 * Pure View / DOM manipulation layer — NO Firebase calls or repository imports.
 */
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { getLandingPageForRole, isPageAllowedForRole } from "../services/AuthService.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { openQRScannerModal, stopQRScanner } from "../utils/QRScannerHelper.js";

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
  pos: ["Billing & Cashier", "add"],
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
  pos: "pos.html",
  kitchen: "kds.html",
  billing: "billing.html",
  menu: "menu.html",
  staff: "staff.html",
  inventory: "inventory.html",
  customers: "customers.html",
};

const modalEl = () => document.querySelector("#modal");

export const esc = (t) =>
  String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const fmt = (n) => OrderModel.formatCurrency(n);

export const dateStr = (t) =>
  new Date(t).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export const ago = (t) => `${Math.max(0, Math.floor((Date.now() - t) / 60000))} min ago`;

export const icon = (n) => {
  const src = new URL(`../../assets/svg/${encodeURIComponent(n)}.svg`, import.meta.url).href;
  return `<img class="icon" src="${esc(src)}" alt="" aria-hidden="true" decoding="async">`;
};
const navIcon = (n) => `<img class="nav-icon" src="./assets/svg/${esc(n)}.svg" alt="" aria-hidden="true">`;
const topbarIcon = (n, className = "topbar-svg") =>
  `<img class="${className}" src="./assets/svg/${esc(n)}.svg" alt="" aria-hidden="true">`;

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

  addRecords(snapshot.restaurants, "restaurants", "Restaurant", (item) => item.name, (item) => item.status, (item) => `${item.name} ${item.owner} ${item.status}`);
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

export const dataTable = (headers, rows) =>
  `<article class="card data-wrap"><table class="data-table"><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>${rows.length ? "" : empty("No records found")}</article>`;

export const metricCard = (label, value, sub, iconName, color = "") =>
  `<article class="card metric"><div class="metric-top"><span>${esc(label)}</span><span class="icon-tile ${color}">${icon(iconName)}</span></div><div class="metric-value">${value}</div><span class="metric-sub">${esc(sub)}</span></article>`;

export const tableName = (o, w) =>
  o.receiptTableName || w.tables.find((t) => t.id === o.tableId)?.name || o.orderType;

export const notify = (msg) => ErrorHandler.showToast(msg);

export function showModal(title, content, printing = false, closable = true) {
  const modal = modalEl();
  if (!modal) return;
  if (modal.open) modal.close();
  modal.classList.toggle("printing", printing);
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
  if (modal.open) modal.close();
  document.body.classList.remove("modal-open");
  modal.classList.remove("printing");
}

const notificationReadKey = "restroone_read_notifications";

function getReadNotifications() {
  try {
    return new Set(JSON.parse(localStorage.getItem(notificationReadKey) || "[]"));
  } catch {
    return new Set();
  }
}

function saveReadNotifications(read) {
  localStorage.setItem(notificationReadKey, JSON.stringify([...read].slice(-200)));
}

function renderNotifications(workspace, filter = "all") {
  const read = getReadNotifications();
  const notifications = [
    ...(workspace.orders || [])
      .filter((order) => ["NEW", "READY", "PREPARING"].includes(order.status))
      .map((order) => ({
        id: `order-${order.id}`,
        type: "orders",
        title: `${formatOrderId(order)} needs attention`,
        detail: `${tableName(order, workspace)} · ${order.status.toLowerCase()}`,
        status: order.status,
      })),
    ...(workspace.logs || [])
      .slice(0, 20)
      .map((log, index) => ({
        id: `log-${log.id || index}-${log.createdAt || ""}`,
        type: "system",
        title: log.message || "Workspace activity",
        detail: log.actor || "System update",
        status: "INFO",
      })),
  ];
  const filtered = notifications.filter((item) => filter === "all" || item.type === filter);
  const unread = notifications.filter((item) => !read.has(item.id)).length;
  return `<div class="notification-panel">
    <div class="notification-summary"><strong>${unread} unread</strong><button class="inline-link" data-action="mark-all-notifications">Mark all as read</button></div>
    <div class="notification-filters">${["all", "orders", "system"].map((item) => `<button type="button" class="chip ${filter === item ? "active" : ""}" data-action="notification-filter" data-id="${item}">${item === "all" ? "All" : item === "orders" ? "Orders" : "System"}</button>`).join("")}</div>
    <div class="notification-list">${filtered.map((item) => `<article class="notification-item ${read.has(item.id) ? "read" : "unread"}"><div><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small></div><div class="notification-item-actions">${badge(item.status)}${read.has(item.id) ? "" : `<button class="inline-link" data-action="mark-notification-read" data-id="${esc(item.id)}">Mark read</button>`}</div></article>`).join("") || empty("No notifications", "bell")}</div>
    <button type="button" class="notification-clear" data-action="clear-notifications">Clear notification history</button>
  </div>`;
}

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

export function loginRedirectUrl() {
  return "portals.html";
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
  const cursor = keepSearch ? active.selectionStart : null;
  renderFn();
  if (keepSearch) {
    const input = document.querySelector("#view-search");
    input?.focus();
    try {
      if (cursor !== null) input?.setSelectionRange(cursor, cursor);
    } catch {
      /* ignore */
    }
  }
}

export function renderSummary(t) {
  return `<div class="bill-summary">
    <div class="row"><span>Subtotal</span><span>${fmt(t.subtotal)}</span></div>
    ${t.discount ? `<div class="row"><span>Discount</span><span>- ${fmt(t.discount)}</span></div>` : ""}
    ${t.serviceCharge ? `<div class="row"><span>Service Charge</span><span>${fmt(t.serviceCharge)}</span></div>` : ""}
    <div class="row"><span>CGST (${t.taxRate / 2}%)</span><span>${fmt(t.cgst)}</span></div>
    <div class="row"><span>SGST (${t.taxRate / 2}%)</span><span>${fmt(t.sgst)}</span></div>
    <div class="row total"><span>Grand Total</span><span>${fmt(t.grandTotal)}</span></div>
  </div>`;
}

export function renderTicketCard(o, w, activeSession, kitchen = false) {
  const badgeMeta = OrderModel.badgeInfo(o);
  return `<article class="card ticket ${o.status.toLowerCase()}">
    <div class="row"><h3 style="margin:0">${esc(formatOrderId(o))}</h3>${badge(badgeMeta.label, badgeMeta.style)}</div>
    <div class="ticket-meta"><span>${esc(tableName(o, w))} · ${esc(o.orderType)}</span><span>${ago(o.createdAt)}</span></div>
    <div class="ticket-lines">${o.items
      .map(
        (i) =>
          `<div class="ticket-line"><span><strong>${i.quantity}×</strong> ${esc(i.name)}${i.variant || i.addons.length ? `<small>${esc([i.variant, ...i.addons.map((a) => a.name)].filter(Boolean).join(", "))}</small>` : ""}</span>${i.note ? `<small class="muted">${esc(i.note)}</small>` : ""}${kitchen ? "" : `<strong>${fmt(OrderModel.calculateRowTotal(i.price, i.quantity))}</strong>`}</div>`,
      )
      .join("")}</div>
    ${o.note ? `<div class="ticket-note">${esc(o.note)}</div>` : ""}
    ${o.rejectionReason ? `<div class="ticket-note">Rejected: ${esc(o.rejectionReason)}</div>` : ""}
    <div class="row" style="margin-top:16px"><strong>${fmt(OrderModel.calculateTotals(o, w.settings).grandTotal)}</strong>${badge(o.paid ? "PAID" : "UNPAID", o.paid ? "paid" : "orange")}</div>
    <div class="ticket-footer">
      ${btn("Details", "order-detail", o.id, "small secondary")}
      ${kitchen && o.status === "NEW" ? btn("Accept & Prepare", "transition", o.id + ":PREPARING", "small") + (!o.paid ? btn("Reject", "reject-order", o.id, "small danger") : "") : ""}
      ${kitchen && o.status === "PREPARING" ? btn("Ready to Serve", "transition", o.id + ":READY", "small") : ""}
      ${o.status === "READY" && ["Waiter", "Owner", "Manager"].includes(activeSession.role) ? btn("Mark as Served", "transition", o.id + ":SERVED", "small") : ""}
      ${!kitchen && !o.paid && !["REJECTED", "CANCELLED"].includes(o.status) && ["Cashier", "Owner", "Manager"].includes(activeSession.role) ? btn("Settle Bill", "settle", o.id, "small") : ""}
      ${o.paid ? btn("Receipt", "receipt", o.id, "small secondary") : ""}
      ${o.paid && !OrderModel.isDineIn(o) && o.sourceStatus !== "COMPLETED" && ["Owner", "Manager", "Cashier"].includes(activeSession.role) ? btn("Confirm Hand Over", "handover", o.id, "small") : ""}
    </div>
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
      return `<div class="item-progress-row"><div><strong>${esc(i.name)}</strong><small>${i.quantity} ordered · ${i.readyQuantity || 0} ready</small></div>${badge(status)}<div class="row-start">${next && can ? btn(next === "PREPARING" ? "Prepare" : next === "READY" ? "Ready" : "Serve", "item-progress", JSON.stringify([o.id, i.id, next, idx]), "small") : ""}${["PENDING", "PREPARING"].includes(status) && ["Kitchen", "Owner", "Manager"].includes(activeSession.role) ? btn("Reject Item", "item-reject", JSON.stringify([o.id, i.id, idx]), "small danger") : ""}</div></div>`;
    })
    .join("")}</div>`;
}

export function showOrderDetailModal(o, w, activeSession) {
  showModal(
    `Order ${formatOrderId(o)}`,
    `${renderTicketCard(o, w, activeSession, activeSession.role === "Kitchen")}
     <div class="review-row"><span>Customer</span><span>${esc(o.customerName || "Walk-in")}</span></div>
     <div class="review-row"><span>Ordered At</span><span>${dateStr(o.createdAt)}</span></div>
     ${renderItemProgressPanel(o, activeSession)}
     ${renderSummary(OrderModel.calculateTotals(o, w.settings))}
     <div class="form-actions">
       ${!o.paid && !["CANCELLED", "REJECTED"].includes(o.status) && ["Owner", "Manager", "Waiter", "Cashier"].includes(activeSession.role) ? btn("Add Items", "append-order", o.id, "secondary") : ""}
       ${["READY", "SERVED"].includes(o.status) && !o.paid && ["Owner", "Manager", "Waiter"].includes(activeSession.role) ? btn("Generate Bill", "request-bill", o.id) : ""}
       ${o.status === "NEW" && !o.paid && ["Owner", "Manager", "Cashier", "Waiter"].includes(activeSession.role) ? btn("Cancel Order", "cancel-order", o.id, "danger") : ""}
     </div>`,
  );
}

export function showReceiptModal(o, w) {
  if (!o?.paid) throw new Error("Settle the order before printing");
  const s = o.receiptSettings || w.settings;
  const t = OrderModel.calculateTotals(o, w.settings);

  // Determine waiter name from staff list (workspace may not be available here, so fallback gracefully)
  const tableLabel = tableName(o, w);
  const waiterName = o.waiterName || o.orderedBy || o.staffName || "";

  showModal(
    "Bill Generated Successfully",
    `<article class="receipt thermal-receipt" id="thermal-receipt">
      <!-- ── RESTAURANT HEADER ── -->
      <header class="receipt-header">
        ${s.showLogo ? '<img src="./assets/images/logo-256.png" alt="Logo" class="receipt-logo">' : ""}
        <h2 class="receipt-restaurant-name">${esc(s.restaurantName)}</h2>
        ${s.address ? `<p class="receipt-address">${esc(s.address)}</p>` : ""}
        ${s.phone ? `<p class="receipt-phone">Tel: ${esc(s.phone)}</p>` : ""}
        ${s.gstin ? `<p class="receipt-gstin">GSTIN: ${esc(s.gstin)}</p>` : ""}
        ${s.fssai ? `<p class="receipt-fssai">FSSAI: ${esc(s.fssai)}</p>` : ""}
      </header>

      <!-- ── RECEIPT DIVIDER ── -->
      <div class="receipt-divider">--------------------------------</div>

      <!-- ── BILL META ── -->
      <div class="receipt-meta">
        <div class="receipt-meta-row"><span>Bill No:</span><span>${esc(s.receiptPrefix ? `${s.receiptPrefix}-${formatOrderId(o)}` : formatOrderId(o))}</span></div>
        <div class="receipt-meta-row"><span>Date/Time:</span><span>${dateStr(o.paidAt)}</span></div>
        <div class="receipt-meta-row"><span>Table:</span><span>${esc(tableLabel)}</span></div>
        ${waiterName ? `<div class="receipt-meta-row"><span>Waiter:</span><span>${esc(waiterName)}</span></div>` : ""}
        <div class="receipt-meta-row"><span>Order Type:</span><span>${esc(o.orderType || "Dine In")}</span></div>
        ${s.showCustomer && o.customerName ? `<div class="receipt-meta-row"><span>Customer:</span><span>${esc(o.customerName)}</span></div>` : ""}
        ${s.showCustomer && o.customerPhone ? `<div class="receipt-meta-row"><span>Mobile:</span><span>${esc(o.customerPhone)}</span></div>` : ""}
      </div>

      <!-- ── ITEMS DIVIDER ── -->
      <div class="receipt-divider">--------------------------------</div>

      <!-- ── ORDER ITEMS ── -->
      <table class="receipt-items">
        <thead>
          <tr>
            <th class="item-col-name">Item</th>
            <th class="item-col-qty">Qty</th>
            <th class="item-col-rate">Rate</th>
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
              </td>
              <td class="item-col-qty">${i.quantity}</td>
              <td class="item-col-rate">${fmt(i.price)}</td>
              <td class="item-col-amt">${fmt(lineTotal)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>

      <!-- ── TOTALS DIVIDER ── -->
      <div class="receipt-divider">--------------------------------</div>

      <!-- ── BILL TOTALS ── -->
      <div class="receipt-totals">
        <div class="receipt-total-row"><span>Subtotal</span><span>${fmt(t.subtotal)}</span></div>
        ${t.discount ? `<div class="receipt-total-row"><span>Discount</span><span>- ${fmt(t.discount)}</span></div>` : ""}
        ${t.serviceCharge ? `<div class="receipt-total-row"><span>Service Charge</span><span>${fmt(t.serviceCharge)}</span></div>` : ""}
        <div class="receipt-total-row"><span>CGST (${t.taxRate / 2}%)</span><span>${fmt(t.cgst)}</span></div>
        <div class="receipt-total-row"><span>SGST (${t.taxRate / 2}%)</span><span>${fmt(t.sgst)}</span></div>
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
        <div class="receipt-total-row receipt-payment-method"><span>Payment Mode</span><span>${esc(o.paymentMethod)} ✓ PAID</span></div>
        ${o.paymentMethod === "Cash" ? `
          <div class="receipt-total-row"><span>Received</span><span>${fmt(o.received)}</span></div>
          <div class="receipt-total-row"><span>Change</span><span>${fmt(o.change)}</span></div>
        ` : ""}
      </div>

      <!-- ── FOOTER ── -->
      <div class="receipt-divider">--------------------------------</div>
      ${s.receiptFooter ? `<p class="receipt-footer-msg">${esc(s.receiptFooter)}</p>` : ""}
      <p class="receipt-footer-brand">Thank you for dining with us!</p>
      <p class="receipt-footer-brand" style="font-size:9px;margin-top:4px">Powered by RestroOne · masterdashboard-836dd</p>
    </article>
    <div class="form-actions print-actions">
      ${btn("Close", "close", "", "secondary")}
      ${btn("🖨 Print Receipt (80mm)", "print", "", "", "export")}
    </div>`,
    true,
  );
}

export function renderShell(activeSession, snapshot, workspace, activeView, allowedViews, content) {
  const previousShell = document.querySelector(".shell");
  const sidebarStartsHidden = window.innerWidth > 850 && (!previousShell || previousShell.classList.contains("sidebar-collapsed"));
  return `<div class="shell${sidebarStartsHidden ? " sidebar-collapsed" : ""}">
    <button type="button" class="nav-backdrop" data-action="close-nav" aria-label="Close navigation" tabindex="-1"></button>
    <aside class="sidebar" id="workspace-sidebar">
      <div class="brand">
        <img src="./assets/images/logo-256.png" alt="RestroOne">
        <div><strong>RestroOne</strong><small>RESTAURANT WORKSPACE</small></div>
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
              ? `<div class="trial-card"><strong>${esc(workspace.plan)}</strong><p>Restaurant subscription</p><button class="inline-link" data-view="subscription">View subscription plans →</button></div>`
              : ""
          }
          <button class="nav-item" data-view="help">${navIcon("lock")}Help &amp; Support</button>
          <button class="nav-item" data-action="logout">${navIcon("logout")}Sign Out</button>
          <button class="nav-item profile-row" data-view="profile">
            <span class="avatar">${esc(activeSession.role.slice(0, 2).toUpperCase())}</span>
            <span><strong>${esc(activeSession.name)}</strong><small>${esc(activeSession.role)} · Connected</small></span>
          </button>
        </div>
      </div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <button class="icon-button mobile-menu" data-action="toggle-nav" aria-label="Open navigation" aria-controls="workspace-sidebar" aria-expanded="false"><span class="hamburger-icon" aria-hidden="true"><span></span><span></span><span></span></span></button>
          <div class="topbar-title"><span class="topbar-title-main">${topbarIcon(VIEW_META[activeView][1], "topbar-title-icon")}${VIEW_META[activeView][0]}</span><small>Restaurant operations</small></div>
        </div>
        <div class="topbar-right">
          ${["Owner", "Manager", "Waiter", "Cashier"].includes(activeSession.role) ? '<button type="button" class="button small secondary scan-qr-button" data-action="scan-qr" title="Scan Table QR" aria-label="Scan Table QR"><span class="scan-qr-icon" aria-hidden="true">📷</span><span class="scan-qr-label">Scan Table QR</span></button>' : ""}
          <span class="date-label muted"><img class="topbar-svg" src="./assets/svg/calendar.svg" alt="" aria-hidden="true"><small>${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</small></span>
          <label class="workspace-picker"><img class="topbar-svg" src="./assets/svg/restaurant.svg" alt="" aria-hidden="true"><select class="workspace-select" id="workspace-select" aria-label="Restaurant workspace">
            ${snapshot.restaurants
              .filter((r) => !["DISABLED", "DELETED", "SUSPENDED"].includes(r.status))
              .map(
                (r) =>
                  `<option value="${esc(r.id)}" ${snapshot.activeRestaurantId === r.id ? "selected" : ""}>${esc(r.name)}</option>`,
              )
              .join("")}
          </select></label>
          <button class="icon-button notification-dot" data-action="notifications" aria-label="Notifications" title="Notifications">${topbarIcon("bell")}</button>
          <div class="global-search">
            <button class="icon-button" data-action="toggle-search" aria-label="Open universal search" aria-expanded="false" aria-controls="universal-search-panel" title="Search (Ctrl+K)">${topbarIcon("search")}</button>
            <div class="global-search-panel" id="universal-search-panel" hidden>
              <label class="global-search-field"><span class="sr-only">Search workspace</span><img class="topbar-svg" src="./assets/svg/search.svg" alt="" aria-hidden="true"><input id="universal-search" type="search" autocomplete="off" placeholder="Search pages and workspace records…"><button type="button" class="global-search-close" data-action="close-search" aria-label="Close search">${topbarIcon("close")}</button></label>
              <div class="global-search-results" id="universal-search-results" role="listbox" aria-label="Search results"></div>
              <small class="global-search-hint">Search pages and records available in this workspace view</small>
            </div>
          </div>
        </div>
      </header>
      <section class="content">
        ${content}
      </section>
    </main>
  </div>`;
}

export function mountWorkspaceShell(activeSession, snapshot, workspace, activeView, allowedViews, content) {
  const root = document.querySelector("#root");
  if (!root || !activeSession) return;
  root.innerHTML = renderShell(activeSession, snapshot, workspace, activeView, allowedViews, content);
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
    const route = PAGE_ROUTES[targetView];
    const currentFile = window.location.pathname.split("/").pop();
    if (route && currentFile === route) {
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
    window.location.href = `dashboard.html${query}#${targetView}`;
  };

  setNavOpen(false);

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
    setNavOpen(false);
  });

  document.addEventListener("click", async (event) => {
    if (!event.target.closest(".global-search")) closeUniversalSearch();
    const el = event.target.closest("[data-view],[data-action],[data-search-view]");
    if (!el) return;
    const activeSession = getSession();
    if (!activeSession) return;

    if (el.dataset.searchView) {
      navigateToSearchResult(el.dataset.searchView, el.dataset.searchQuery || "");
      return;
    }

    if (el.dataset.view) {
      if (mobileNavigation) setNavOpen(false);
      const targetView = el.dataset.view;
      if (PAGE_ROUTES[targetView]) {
        if (page !== targetView) {
          window.location.href = PAGE_ROUTES[targetView];
          return;
        }
      } else if (page !== "dashboard") {
        window.location.href = `dashboard.html#${targetView}`;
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
        setNavOpen(false);
        return;
      }
      if (a === "scan-qr") {
        await openQRScannerModal();
        return;
      }
      if (a === "print") {
        window.print();
        return;
      }
      if (a === "notifications") {
        const w = getWorkspace();
        showModal("Notifications", renderNotifications(w));
        return;
      }
      if (a === "notification-filter") {
        showModal("Notifications", renderNotifications(getWorkspace(), id));
        return;
      }
      if (a === "mark-notification-read") {
        const read = getReadNotifications();
        read.add(id);
        saveReadNotifications(read);
        showModal("Notifications", renderNotifications(getWorkspace()));
        return;
      }
      if (a === "mark-all-notifications") {
        const w = getWorkspace();
        const read = getReadNotifications();
        [...(w.orders || []).filter((o) => ["NEW", "READY", "PREPARING"].includes(o.status)).map((o) => `order-${o.id}`), ...(w.logs || []).map((l, index) => `log-${l.id || index}-${l.createdAt || ""}`)].forEach((notificationId) => read.add(notificationId));
        saveReadNotifications(read);
        showModal("Notifications", renderNotifications(w));
        return;
      }
      if (a === "clear-notifications") {
        const w = getWorkspace();
        const read = getReadNotifications();
        [...(w.orders || []).map((o) => `order-${o.id}`), ...(w.logs || []).map((l, index) => `log-${l.id || index}-${l.createdAt || ""}`)].forEach((notificationId) => read.add(notificationId));
        saveReadNotifications(read);
        showModal("Notifications", renderNotifications(w));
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
    if (event.target.id === "universal-search") renderUniversalSearch();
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
