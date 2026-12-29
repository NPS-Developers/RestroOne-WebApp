/**
 * Notification Center View, Alert Chime & Browser Push Manager
 */
import { appUrl } from "../config/appPaths.js";
import { modalEl, showModal } from "./ModalManager.js";
import { ago, badge, empty, esc, fmt, formatOrderId, notify, tableName } from "./UIPrimitives.js";

const notificationReadKey = "restroone_read_notifications";
const notificationDismissedKey = "restroone_dismissed_notifications";
const notificationSoundKey = "restroone_sound_alerts";
const notificationPushKey = "restroone_browser_push";

let cloudNotificationSyncFn = null;
let liveNotificationKeys = null;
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

export function getLiveNotificationKeys(workspace) {
  return new Set(
    buildUniqueNotifications(workspace)
      .filter((item) => item.category !== "system" && !item.isRead)
      .map((item) => item.id),
  );
}

export function syncBellBadge(workspace) {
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

export function renderNotifications(workspace) {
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

export function refreshOpenNotificationsModal(workspace) {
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

export function playAlertChime() {
  try {
    if (typeof localStorage !== "undefined" && localStorage.getItem(notificationSoundKey) === "0") return;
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

export function processNotificationUpdates(workspace) {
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
          new window.Notification("MultiRestro Alert", { body: msg, icon: appUrl("assets/images/app_logo.jpeg") });
        } catch {
          /* ignore OS notification errors */
        }
      }
    }
  }
  liveNotificationKeys = currentKeys;
  refreshOpenNotificationsModal(workspace);
}

export function setNotificationSearchQuery(query) {
  notificationViewState.query = query || "";
}

export async function handleNotificationAction(action, id, workspace) {
  if (action === "notifications") {
    showModal("Notifications", renderNotifications(workspace));
    syncBellBadge(workspace);
    return true;
  }
  if (action === "notification-filter") {
    notificationViewState.filter = id || "all";
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "notification-unread-toggle") {
    notificationViewState.unreadOnly = !notificationViewState.unreadOnly;
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "toggle-notification-sound") {
    const { soundEnabled } = getNotificationPreferences();
    localStorage.setItem(notificationSoundKey, soundEnabled ? "0" : "1");
    if (!soundEnabled) playAlertChime();
    notify(soundEnabled ? "Notification sound muted" : "Notification sound enabled");
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "toggle-browser-push") {
    if (!("Notification" in window)) {
      notify("Browser desktop notifications are not supported here");
      return true;
    }
    const { pushEnabled } = getNotificationPreferences();
    if (pushEnabled) {
      localStorage.setItem(notificationPushKey, "0");
      notify("Desktop alerts paused");
      showModal("Notifications", renderNotifications(workspace));
      return true;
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
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "mark-notification-read") {
    const read = getReadNotifications();
    read.add(id);
    saveReadNotifications(read);
    if (id.startsWith("cloud-") && cloudNotificationSyncFn) {
      void cloudNotificationSyncFn([id.slice(6)]);
    }
    syncBellBadge(workspace);
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "dismiss-notification") {
    const read = getReadNotifications();
    const dismissed = getDismissedNotifications();
    read.add(id);
    dismissed.add(id);
    saveReadNotifications(read);
    saveDismissedNotifications(dismissed);
    if (id.startsWith("cloud-") && cloudNotificationSyncFn) {
      void cloudNotificationSyncFn([id.slice(6)]);
    }
    syncBellBadge(workspace);
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "mark-all-notifications") {
    const read = getReadNotifications();
    const allItems = buildUniqueNotifications(workspace);
    allItems.forEach((item) => read.add(item.id));
    saveReadNotifications(read);
    const cloudIds = allItems.filter((item) => item.cloudId && !item.isRead).map((item) => item.cloudId);
    if (cloudIds.length && cloudNotificationSyncFn) void cloudNotificationSyncFn(cloudIds);
    syncBellBadge(workspace);
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "clear-read-notifications") {
    const dismissed = getDismissedNotifications();
    const readItems = buildUniqueNotifications(workspace).filter((item) => item.isRead);
    readItems.forEach((item) => dismissed.add(item.id));
    saveDismissedNotifications(dismissed);
    syncBellBadge(workspace);
    showModal("Notifications", renderNotifications(workspace));
    notify(readItems.length ? `Cleared ${readItems.length} read notification(s)` : "No read notifications to clear");
    return true;
  }
  if (action === "clear-notifications") {
    const read = getReadNotifications();
    const dismissed = getDismissedNotifications();
    const allItems = buildUniqueNotifications(workspace);
    allItems.forEach((item) => {
      read.add(item.id);
      dismissed.add(item.id);
    });
    saveReadNotifications(read);
    saveDismissedNotifications(dismissed);
    const cloudIds = allItems.filter((item) => item.cloudId && !item.isRead).map((item) => item.cloudId);
    if (cloudIds.length && cloudNotificationSyncFn) void cloudNotificationSyncFn(cloudIds);
    syncBellBadge(workspace);
    showModal("Notifications", renderNotifications(workspace));
    return true;
  }
  if (action === "restore-notifications") {
    saveDismissedNotifications(new Set());
    syncBellBadge(workspace);
    showModal("Notifications", renderNotifications(workspace));
    notify("Cleared notification history restored");
    return true;
  }
  return false;
}
