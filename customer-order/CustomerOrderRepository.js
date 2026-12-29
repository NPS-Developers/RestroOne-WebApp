/**
 * Public Customer QR Ordering Repository
 * Reuses existing Firebase config, MenuRepository, OrderRepository, and OrderModel.
 */
import { appUrl } from "../js/config/appPaths.js";
import { auth, authSDK, db, firestoreSDK, callFunction } from "../js/config/firebase.js";
import { OrderModel } from "../js/models/OrderModel.js";
import { MenuRepository } from "../js/repo/MenuRepository.js";
import { settingsFromSource } from "../js/repo/OrderRepository.js";
import { Logger } from "../js/utils/Logger.js";
import { SessionCache } from "../js/utils/SessionCache.js";

export class CustomerOrderRepository {
  static async ensureGuestSession() {
    if (auth.currentUser) return auth.currentUser;
    try {
      Logger.info("CustomerOrder", "Signing in guest anonymously...");
      await authSDK.signInAnonymously(auth);
      Logger.success("CustomerOrder", "Guest anonymous sign-in active!", auth.currentUser?.uid);
      return auth.currentUser;
    } catch (err) {
      Logger.warn("CustomerOrder", "Anonymous auth fallback:", err?.message || err);
      return null;
    }
  }
  static async fetchRestaurantContext(restaurantId, floorId = "", { forceRefresh = false } = {}) {
    const f = firestoreSDK;
    let raw = !forceRefresh ? SessionCache.getRestaurant(restaurantId) : null;
    if (raw) {
      console.log("⚡ [WEB-DEBUG] Fast-Load: Serving details from 5-min session cache (0 Firestore reads)");
      Logger.debug("CustomerOrder", "Using 5-min sessionStorage cache for restaurant context (0 Firestore reads)", { restaurantId });
    } else {
      console.debug("🌐 [WEB-DEBUG] Fetching fresh data from Firestore...", { scope: "customerOrderRestaurantContext", restaurantId });
      const resSnap = await f.getDoc(f.doc(db, "restaurants", restaurantId));
      if (!resSnap.exists()) {
        throw new Error("Restaurant not found for this QR code.");
      }
      raw = resSnap.data();
      SessionCache.setRestaurant(restaurantId, raw);
      Logger.info("CustomerOrder", "Fetched & cached restaurant context from Firestore", { restaurantId });
    }
    let floorName = "";
    if (floorId && floorId !== "default" && floorId !== "default_floor") {
      const floorSnap = await f.getDoc(f.doc(db, "restaurants", restaurantId, "res_floors", floorId)).catch(() => null);
      if (floorSnap?.exists()) {
        floorName = floorSnap.data().floorName || floorSnap.data().name || "";
      }
    }
    return {
      restaurantId,
      restaurantName: raw.restaurantName || raw.name || "MultiRestro Restaurant",
      logoUrl: raw.restaurantLogoUri || raw.logoUrl || appUrl("assets/images/app_logo.jpeg"),
      floorName,
      settings: settingsFromSource(raw),
    };
  }

  static async loadAddons(foodCloudPath) {
    if (!foodCloudPath) return [];
    return MenuRepository.loadAddons(foodCloudPath);
  }

  static watchAvailableMenu(restaurantId, { onCategories, onMenu }, onError) {
    return MenuRepository.watchCategoriesAndItems(
      restaurantId,
      {
        onCategories,
        onMenu: (items) => {
          onMenu((items || []).filter((item) => item.available !== false));
        },
      },
      onError,
    );
  }

  static async submitQrOrder(payload) {
    Logger.info("CustomerOrder", "Submitting QR order via submitRestaurantOrder", {
      restaurantId: payload.restaurantId,
      floorId: payload.floorId,
      tableId: payload.tableId,
      items: payload.order?.items?.length || 0,
    });
    const res = await callFunction("submitRestaurantOrder", payload);
    Logger.success("CustomerOrder", "QR order submitted successfully", res);
    return res;
  }

  static watchOrderStatus(docPath, onUpdate, onError) {
    if (!docPath) return () => {};
    return firestoreSDK.onSnapshot(
      firestoreSDK.doc(db, docPath),
      (docSnap) => {
        // When an order is settled and moved to completed_orders, the active_orders doc is deleted;
        // treat removal as SERVED so the customer's live tracker completes gracefully.
        if (!docSnap.exists()) {
          onUpdate({ status: "SERVED", removed: true });
          return;
        }
        onUpdate(OrderModel.fromFirestore(docSnap));
      },
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("CustomerOrder", `Order status listener stopped gracefully (${err.code})`, { docPath });
          return;
        }
        if (onError) onError(err);
      },
    );
  }

  static async requestBillNotification({ restaurantId, tableId, tableName, orderId, orderDocPath }) {
    const f = firestoreSDK;
    const notificationData = {
      title: "Bill Requested",
      message: `Table ${tableName} requested the bill for Order ${orderId}`,
      type: "bill_request",
      tableId,
      tableName,
      orderId,
      orderDocPath: orderDocPath || `restaurants/${restaurantId}/active_orders/${orderId}`,
      targetRole: "cashier",
      isRead: false,
      createdAt: f.serverTimestamp(),
    };
    await f.addDoc(f.collection(db, "restaurants", restaurantId, "notifications"), notificationData);
    Logger.success("CustomerOrder", "Bill request sent to Cashier & Waiter!", notificationData);
    return notificationData;
  }
}
