/**
 * Web Push & Background KOT Notification Service (`NotificationService`)
 * Monitors new KOTs/orders added to Firestore and triggers native desktop notifications
 * via the Service Worker (for background/minimized tabs) along with sound alerts.
 */
import { appUrl } from "../config/appPaths.js";
import { Logger } from "../utils/Logger.js";
import { formatOrderId, playAlertChime } from "../views/UIHelper.js";

const PUSH_PREF_KEY = "restroone_browser_push";
const SOUND_PREF_KEY = "restroone_sound_alerts";

const seenOrdersByRestaurant = new Map();

export class NotificationService {
  static isPushEnabled() {
    if (typeof window === "undefined" || !("Notification" in window)) return false;
    if (window.Notification.permission !== "granted") return false;
    return typeof localStorage === "undefined" || localStorage.getItem(PUSH_PREF_KEY) !== "0";
  }

  static isSoundEnabled() {
    return typeof localStorage === "undefined" || localStorage.getItem(SOUND_PREF_KEY) !== "0";
  }

  static async requestPermission() {
    if (typeof window === "undefined" || !("Notification" in window)) return "denied";
    if (window.Notification.permission === "granted") {
      localStorage.setItem(PUSH_PREF_KEY, "1");
      return "granted";
    }
    const perm = await window.Notification.requestPermission();
    localStorage.setItem(PUSH_PREF_KEY, perm === "granted" ? "1" : "0");
    return perm;
  }

  static async showDesktopNotification({ title, body, tag, url }) {
    if (!NotificationService.isPushEnabled()) return;
    const targetUrl = url || appUrl("pages/operations/kds.html");
    const options = {
      body: body || "New KOT received",
      icon: appUrl("assets/images/app_logo.jpeg"),
      badge: appUrl("assets/images/app_logo.jpeg"),
      tag: tag || `restroone-kot-${Date.now()}`,
      renotify: true,
      requireInteraction: false,
      data: { url: targetUrl },
    };

    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.ready;
        if (reg?.showNotification) {
          await reg.showNotification(title, options);
          return;
        }
      }
      const n = new window.Notification(title, options);
      n.onclick = () => {
        window.focus();
        n.close();
      };
    } catch (err) {
      Logger.warn("Notifications", "Desktop notification failed", err);
    }
  }

  /**
   * Compares incoming Firestore orders against previously seen IDs for this restaurant.
   * Fires sound + desktop notification for newly arrived KOTs/orders (especially in background tabs).
   */
  static processOrderSnapshot(rid, orders = []) {
    if (!rid || !Array.isArray(orders)) return;

    let seen = seenOrdersByRestaurant.get(rid);
    if (!seen) {
      // Initial hydration: seed existing IDs without firing notifications.
      seen = new Set(orders.map((o) => o.id));
      seenOrdersByRestaurant.set(rid, seen);
      return;
    }

    const newKots = [];
    for (const o of orders) {
      if (!o?.id || seen.has(o.id)) continue;
      seen.add(o.id);
      if (o.status === "NEW" && !o.paid) {
        newKots.push(o);
      }
    }

    if (!newKots.length) return;

    if (NotificationService.isSoundEnabled()) {
      playAlertChime();
    }

    const shouldNotifyDesktop =
      typeof document !== "undefined" && (document.hidden || NotificationService.isPushEnabled());

    if (shouldNotifyDesktop && NotificationService.isPushEnabled()) {
      const latest = newKots[0];
      const itemCount = (latest.items || []).reduce((s, i) => s + (Number(i.quantity) || 1), 0);
      const orderLabel = formatOrderId(latest);
      const tableOrType = latest.tableName || latest.orderType || "Order";
      const title =
        newKots.length === 1
          ? `New KOT ${orderLabel} · ${tableOrType}`
          : `${newKots.length} New KOTs Received`;
      const body =
        newKots.length === 1
          ? `${itemCount} item${itemCount === 1 ? "" : "s"} waiting in Kitchen Display.`
          : `Latest: ${orderLabel} (${tableOrType}) — ${itemCount} items.`;

      void NotificationService.showDesktopNotification({
        title,
        body,
        tag: `restroone-kot-${latest.id}`,
        url: appUrl("pages/operations/kds.html"),
      });
    }
  }
}
