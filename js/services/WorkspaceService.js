/**
 * Shared Workspace State, Real-Time Firestore Sync & Cross-Page Operations Service
 * Used by all authenticated workspace controllers (`dashboard`, `pos`, `kds`, `billing`, `menu`, `staff`, `inventory`, `customers`).
 */
import { InventoryModel } from "../models/InventoryModel.js";
import { MenuItemModel } from "../models/MenuItemModel.js";
import { appUrl } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { StaffModel } from "../models/StaffModel.js";
import { TableModel } from "../models/TableModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { InventoryRepository } from "../repo/InventoryRepository.js";
import { MenuRepository } from "../repo/MenuRepository.js";
import { OrderRepository, settingsFromSource } from "../repo/OrderRepository.js";
import { StaffRepository } from "../repo/StaffRepository.js";
import { TableRepository } from "../repo/TableRepository.js";
import { CacheStore } from "../utils/CacheStore.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { SessionCache } from "../utils/SessionCache.js";
import { NotificationService } from "./NotificationService.js";
import { evaluateSubscription, SubscriptionExpiredError } from "./SubscriptionGuard.js";
import { enforceRoleRouteGuard, formatOrderId, notify, registerCloudNotificationSync } from "../views/UIHelper.js";

const genId = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

let session = null;
let state = null;
let unsubs = [];
let activeWatchedRid = "";
let activeWatchSignature = "";
let subscriberCallbacks = new Set();
let updateScheduled = false;
let burstCoalesceUntil = 0;
let batchTimer = null;
let settingsOnlyDashboardWatch = false;

const flushUpdate = () => {
  updateScheduled = false;
  batchTimer = null;
  subscriberCallbacks.forEach((cb) => cb());
  if (state?.activeRestaurantId && state.workspaces?.[state.activeRestaurantId]) {
    CacheStore.scheduleWorkspaceSave(state.activeRestaurantId, state.workspaces[state.activeRestaurantId]);
  }
};

function hydrateCachedWorkspace(target, cached = {}) {
  if (!target || !cached) return false;
  let hydrated = false;
  if (cached.settings && Object.keys(cached.settings).length) {
    target.settings = { ...target.settings, ...cached.settings };
    hydrated = true;
  }
  if (!target.categoryRecords.length && Array.isArray(cached.categoryRecords) && cached.categoryRecords.length) {
    target.categoryRecords = cached.categoryRecords;
    target.categories = Array.isArray(cached.categories) && cached.categories.length
      ? cached.categories
      : cached.categoryRecords.map((c) => c.name);
    hydrated = true;
  }
  if (!target.menu.length && Array.isArray(cached.menu) && cached.menu.length) {
    target.menu = cached.menu.map((m) => new MenuItemModel(m));
    hydrated = true;
  }
  if (!target.floorRecords.length && Array.isArray(cached.floorRecords) && cached.floorRecords.length) {
    target.floorRecords = cached.floorRecords;
    target.floors = Array.isArray(cached.floors) && cached.floors.length
      ? cached.floors
      : cached.floorRecords.map((f) => f.name);
    hydrated = true;
  }
  if (!target.tables.length && Array.isArray(cached.tables) && cached.tables.length) {
    target.tables = cached.tables.map((t) => new TableModel(t));
    hydrated = true;
  }
  if (!target.orders.length && Array.isArray(cached.orders) && cached.orders.length) {
    target.orders = cached.orders.map((o) => new OrderModel(o));
    hydrated = true;
  }
  if (!target.inventory.length && Array.isArray(cached.inventory) && cached.inventory.length) {
    target.inventory = cached.inventory.map((i) => new InventoryModel(i));
    hydrated = true;
  }
  if (!target.staff.length && Array.isArray(cached.staff) && cached.staff.length) {
    target.staff = cached.staff.map((s) => new StaffModel(s));
    hydrated = true;
  }
  if (!target.customers.length && Array.isArray(cached.customers) && cached.customers.length) {
    target.customers = cached.customers;
    hydrated = true;
  }
  return hydrated;
}

const emitUpdate = (immediate = false) => {
  const inBurst = !immediate && Date.now() < burstCoalesceUntil;
  if (inBurst) {
    if (batchTimer) return;
    batchTimer = setTimeout(flushUpdate, 140);
    return;
  }
  if (batchTimer) {
    clearTimeout(batchTimer);
    batchTimer = null;
  }
  if (updateScheduled) return;
  updateScheduled = true;
  requestAnimationFrame(flushUpdate);
};

export const WorkspaceCoordinator = {
  id: genId,
  getSession: () => session,
  getSnapshot: () => (state ? state : { activeRestaurantId: "", restaurants: [], workspaces: {}, logs: [] }),
  getCacheStats: () => CacheStore.getStats(state?.activeRestaurantId || ""),
  getWorkspace: () =>
    state?.workspaces?.[state.activeRestaurantId] || {
      settings: settingsFromSource({}),
      menu: [],
      categories: [],
      categoryRecords: [],
      floors: [],
      floorRecords: [],
      tables: [],
      orders: [],
      staff: [],
      inventory: [],
      customers: [],
      notifications: [],
      plan: "Account Plan",
      subscription: null,
    },
  getSubscriptionStatus() {
    const w = WorkspaceCoordinator.getWorkspace();
    const res = state?.restaurants?.find((r) => r.id === state.activeRestaurantId)?.raw || {};
    return evaluateSubscription({
      ...res,
      plan: w.plan,
      subscription: w.subscription || res.subscription,
    });
  },
  isSubscriptionExpired() {
    if (session?.role === "Admin") return false;
    return WorkspaceCoordinator.getSubscriptionStatus().isExpired;
  },
  assertActiveSubscription() {
    if (WorkspaceCoordinator.isSubscriptionExpired()) {
      throw new SubscriptionExpiredError("SUBSCRIPTION_EXPIRED");
    }
  },
  roleGuard(allowed) {
    if (!state || !session || !AuthRepository.currentUser()) {
      throw new Error("An active authenticated Firebase workspace session is required.");
    }
    if (!allowed.includes(session.role)) {
      throw new Error("This role cannot perform this operation");
    }
  },
  findOrder(orderId) {
    const o = WorkspaceCoordinator.getWorkspace().orders.find((x) => x.id === orderId);
    if (!o) throw new Error("Order not found");
    return o;
  },
  siblingOrderPath(o) {
    if (!o?.cloudId || !state) return null;
    const rid = state.activeRestaurantId;
    const rootPath = `restaurants/${rid}/active_orders/${o.cloudId}`;
    if (o.cloudPath === rootPath && o.floorId && o.tableId) {
      return `restaurants/${rid}/res_floors/${o.floorId}/floor_tables/${o.tableId}/active_orders/${o.cloudId}`;
    }
    if (o.cloudPath !== rootPath) return rootPath;
    return null;
  },
  async refreshOrders() {
    if (!state) return;
    const rid = state.activeRestaurantId;
    const w = WorkspaceCoordinator.getWorkspace();
    w.orders = await OrderRepository.fetchAllOrders(
      rid,
      w.tables.map((t) => t.cloudPath),
      w.orders,
    );
    emitUpdate();
  },
  stopListeners() {
    const targetRid = activeWatchedRid || state?.activeRestaurantId || "";
    if (unsubs.length || activeWatchedRid) {
      console.log("📦 [WEB-DEBUG] Dismantling active Firestore snapshot listeners for restaurant:", targetRid);
      Logger.info("Workspace", "Dismantling active Firestore snapshot listeners", {
        restaurantId: targetRid,
        count: unsubs.length,
      });
    }
    activeWatchedRid = "";
    activeWatchSignature = "";
    unsubs.splice(0).forEach((fn) => fn());
  },
  suspend() {
    WorkspaceCoordinator.stopListeners();
  },
  resume() {
    if (!state || !session) return;
    WorkspaceCoordinator.watchRestaurant(state.activeRestaurantId);
    emitUpdate();
  },
  disconnect() {
    WorkspaceCoordinator.stopListeners();
    session = null;
    state = null;
  },
  async watchRestaurant(rid, options = {}) {
    const page = typeof document !== "undefined" ? document.body?.dataset.page || "" : "";
    const settingsOnly = page === "dashboard" && (options.settingsOnly ?? location.hash.slice(1) === "settings");
    const nextSignature = `${rid}:${settingsOnly ? "settings" : "full"}`;

    if (
      !options.forceRestart &&
      rid &&
      activeWatchedRid === rid &&
      unsubs.length > 0 &&
      (activeWatchSignature === nextSignature || activeWatchSignature === `${rid}:full`)
    ) {
      console.log("📦 [WEB-DEBUG] Real-time stream already active. Skipping redundant restart.");
      Logger.debug("Workspace", "Real-time stream already active; skipping redundant restart", { rid, signature: activeWatchSignature });
      emitUpdate(true);
      return;
    }

    WorkspaceCoordinator.stopListeners();
    burstCoalesceUntil = Date.now() + 400;
    if (!rid || typeof rid !== "string" || !state?.workspaces?.[rid]) {
      Logger.warn("Workspace", "Skipping listeners: invalid or missing activeRestaurantId", { rid });
      return;
    }
    activeWatchedRid = rid;
    activeWatchSignature = nextSignature;
    console.log("📦 [WEB-DEBUG] Opening real-time stream for restaurant:", rid, {
      page: page || "(unknown)",
      settingsOnly,
    });
    const w = state.workspaces[rid];
    CacheStore.loadWorkspaceSnapshot(rid).then((cached) => {
      if (!cached?.data || state?.activeRestaurantId !== rid) return;
      if (hydrateCachedWorkspace(w, cached.data)) {
        Logger.debug("Workspace", "Hydrated from compressed local snapshot", cached.stats);
        emitUpdate(true);
      }
    }).catch(() => {});
    const activeRoot = new Map();
    const tableActive = new Map();
    const completed = new Map();
    const tableOrderUnsubs = new Map();
    settingsOnlyDashboardWatch = settingsOnly;
    const needsDashboardData = page === "dashboard" && !settingsOnly;
    const needsOrders = !page || needsDashboardData || ["pos", "kds", "billing"].includes(page);
    const needsCompleted = !page || needsDashboardData || ["billing", "customers"].includes(page);
    const needsMenu = !page || needsDashboardData || ["pos", "menu"].includes(page);
    const needsTables = needsOrders;
    const needsInventory = !page || needsDashboardData || page === "inventory";
    const needsStaff = !page || needsDashboardData || page === "staff";
    const needsCustomers = !page || page === "customers" || (page === "dashboard" && location.hash.slice(1) === "customers");
    const needsLogs = !page || needsDashboardData;
    const needsNotifications = !page || ["dashboard", "billing", "pos", "kds", "menu", "staff", "inventory", "customers"].includes(page);

    Logger.debug("Workspace", "Starting Firestore listeners", {
      rid,
      page: page || "(unknown)",
      settingsOnly,
      needsOrders,
      needsCompleted,
      needsMenu,
      needsTables,
      needsInventory,
      needsStaff,
      needsCustomers,
      needsLogs,
    });

    const combineOrders = () => {
      const map = new Map(
        [...activeRoot.values(), ...tableActive.values(), ...completed.values()].map((o) => [
          o.id,
          o,
        ]),
      );
      w.orders = [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
      NotificationService.processOrderSnapshot(rid, w.orders);
      emitUpdate();
    };

    const handleListenerError = (err, tag = "workspace") => {
      if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
        Logger.warn("Workspace", `Listener ${tag} stopped or unpermitted (${err.code}); ignoring gracefully.`);
        return;
      }
      Logger.error("Workspace", `${tag} listener error`, err);
      notify(ErrorHandler.format(err));
    };
    const onSourceError = (tag) => (err) => handleListenerError(err, tag);

    const applyRestaurantStaticData = (settings, raw = {}) => {
      w.settings = settings;
      const liveSub = raw?.subscription || {};
      const currentSub = w.subscription || {};
      const hasSubChanged =
        liveSub.status !== currentSub.status ||
        liveSub.expiryDateTimestamp !== currentSub.expiryDateTimestamp;

      if (hasSubChanged && (currentSub.status || currentSub.expiryDateTimestamp)) {
        console.log("🔄 [Workspace] Subscription changed in Firestore. Invalidating local IndexedDB snapshot...");
        CacheStore.remove(`snapshot_${rid}`);
        CacheStore.remove(`restaurant_${rid}`);
      }
      if (raw.subscription !== undefined) w.subscription = raw.subscription;
      if (raw.subscription?.status) w.plan = raw.subscription.status;
      const res = state?.restaurants?.find((r) => r.id === rid);
      if (res) {
        res.status = settings.operationalStatus;
        if (raw && Object.keys(raw).length) res.raw = raw;
      }
      const subStatus = evaluateSubscription({
        ...raw,
        plan: w.plan,
        subscription: w.subscription || raw.subscription,
      });
      console.log("💳 [WEB-DEBUG] Subscription status updated:", subStatus);
      Logger.info("Workspace", "Subscription status evaluated", { rid, ...subStatus });
    };

    const cachedStatic = !options.forceRefresh ? SessionCache.getRestaurant(rid) : null;
    if (cachedStatic) {
      applyRestaurantStaticData(settingsFromSource(cachedStatic), cachedStatic);
      console.log("⚡ [WEB-DEBUG] Fast-Load: Serving details from 5-min session cache (0 Firestore reads)");
      Logger.debug("Workspace", "Hydrated static restaurant/tax/subscription data from 5-min sessionStorage cache (0 Firestore reads)", { rid });
      emitUpdate();
    } else {
      console.debug("🌐 [WEB-DEBUG] Fetching fresh data from Firestore...", { rid });
      OrderRepository.fetchRestaurantSettings(rid, { forceRefresh: true })
        .then((res) => {
          if (!res || state?.activeRestaurantId !== rid) return;
          applyRestaurantStaticData(res.settings, res.raw);
          emitUpdate();
        })
        .catch((err) => handleListenerError(err, "restaurant_settings"));
    }

    unsubs.push(
      () => tableOrderUnsubs.forEach((stop) => stop()),
      OrderRepository.watchRestaurantData(
        rid,
        {
          onActiveRoot: needsOrders ? (list) => {
            activeRoot.clear();
            for (const o of list) activeRoot.set(o.cloudPath, o);
            combineOrders();
          } : undefined,
          onCompleted: needsCompleted ? (list) => {
            completed.clear();
            for (const o of list) completed.set(o.cloudPath, o);
            combineOrders();
          } : undefined,
          onCustomers: needsCustomers ? (list) => {
            w.customers = list;
            emitUpdate();
          } : undefined,
          onLogs: needsLogs ? (list) => {
            state.logs = list;
            emitUpdate();
          } : undefined,
          onNotifications: needsNotifications ? (list) => {
            w.notifications = list;
            emitUpdate();
          } : undefined,
        },
        handleListenerError,
      ),
    );

    if (needsMenu) {
      unsubs.push(MenuRepository.watchCategoriesAndItems(
        rid,
        {
          onCategories: (records) => {
            w.categoryRecords = records;
            w.categories = records.map((c) => c.name);
            emitUpdate();
          },
          onMenu: (items) => {
            w.menu = items;
            emitUpdate();
          },
        },
        onSourceError("menu"),
      ));
    }

    if (needsTables) {
      unsubs.push(TableRepository.watchFloorsAndTables(
        rid,
        {
          onFloors: (records) => {
            w.floorRecords = records;
            w.floors = records.map((f) => f.name);
            emitUpdate();
          },
          onTables: (tables) => {
            w.tables = tables;
            const nextPaths = new Set(tables.map((table) => table.cloudPath));
            let removedOrders = false;
            for (const [path, stop] of tableOrderUnsubs) {
              if (!nextPaths.has(path)) {
                stop();
                tableOrderUnsubs.delete(path);
                for (const orderPath of [...tableActive.keys()]) {
                  if (orderPath.startsWith(path + "/")) {
                    tableActive.delete(orderPath);
                    removedOrders = true;
                  }
                }
              }
            }
            for (const t of tables) {
              if (tableOrderUnsubs.has(t.cloudPath)) continue;
              tableOrderUnsubs.set(
                t.cloudPath,
                OrderRepository.watchTableOrders(t.cloudPath, (orders) => {
                  for (const p of [...tableActive.keys()]) {
                    if (p.startsWith(t.cloudPath + "/")) tableActive.delete(p);
                  }
                  for (const o of orders) tableActive.set(o.cloudPath, o);
                  combineOrders();
                }, onSourceError("table_orders")),
              );
            }
            if (removedOrders) combineOrders();
            emitUpdate();
          },
        },
        onSourceError("res_floors"),
      ));
    }

    if (needsInventory) {
      unsubs.push(InventoryRepository.watchInventory(
        rid,
        (items) => {
          w.inventory = items;
          emitUpdate();
        },
        onSourceError("inventory"),
      ));
    }

    if (needsStaff) {
      unsubs.push(StaffRepository.subscribe(
        rid,
        (roster) => {
          w.staff = roster;
          emitUpdate();
        },
        onSourceError("staff"),
      ));
    }
  },
  async switchRestaurant(id) {
    if (!state?.workspaces?.[id]) throw new Error("Restaurant not linked to this session");
    state.activeRestaurantId = id;
    await WorkspaceCoordinator.watchRestaurant(id);
  },
  async refreshRestaurantSettings() {
    if (!state?.activeRestaurantId) return null;
    const rid = state.activeRestaurantId;
    const w = WorkspaceCoordinator.getWorkspace();
    const res = await OrderRepository.fetchRestaurantSettings(rid, { forceRefresh: true });
    if (res) {
      const liveSub = res.raw?.subscription || {};
      const currentSub = w.subscription || {};
      const hasSubChanged =
        liveSub.status !== currentSub.status ||
        liveSub.expiryDateTimestamp !== currentSub.expiryDateTimestamp;

      if (hasSubChanged) {
        console.log("🔄 [Workspace] Subscription changed in Firestore. Invalidating local IndexedDB snapshot...");
        await CacheStore.remove(`snapshot_${rid}`);
        await CacheStore.remove(`restaurant_${rid}`);
      }
      w.settings = res.settings;
      if (res.raw?.subscription !== undefined) w.subscription = res.raw.subscription;
      if (res.raw?.subscription?.status) w.plan = res.raw.subscription.status;
      const r = state.restaurants.find((x) => x.id === rid);
      if (r) {
        r.status = res.settings.operationalStatus;
        if (res.raw) r.raw = res.raw;
      }
      const subStatus = evaluateSubscription({
        ...(res.raw || {}),
        plan: w.plan,
        subscription: w.subscription || res.raw?.subscription,
      });
      console.log("💳 [WEB-DEBUG] Subscription status updated:", subStatus);
      emitUpdate();
    }
    return res;
  },
  async setDashboardView(view) {
    if (!state) return;
    const rid = state.activeRestaurantId;
    if (view === "subscription" && rid) {
      await CacheStore.remove(`restaurant_${rid}`);
      await CacheStore.remove(`snapshot_${rid}`);
      await WorkspaceCoordinator.refreshRestaurantSettings();
      return;
    }
    if (view === "logs" && rid && (session?.isMultiOwner || session?.role === "Admin")) {
      if (!state._auditLogsLoaded) {
        state._auditLogsLoaded = true;
        const globalLogs = await OrderRepository.fetchPlatformAuditLogs(100);
        if (globalLogs.length) {
          const merged = new Map([...(state.logs || []), ...globalLogs].map((l) => [l.id, l]));
          state.logs = [...merged.values()].sort((a, b) => b.createdAt - a.createdAt);
          emitUpdate();
        }
      }
      return;
    }
    if (view === "customers" && rid) {
      const w = WorkspaceCoordinator.getWorkspace();
      if (!w._customersLoaded) {
        w._customersLoaded = true;
        w.customers = await OrderRepository.fetchCustomers(rid, 100).catch(() => w.customers || []);
        emitUpdate();
      }
    }
    if (view === "settings" || !settingsOnlyDashboardWatch) return;
    await WorkspaceCoordinator.watchRestaurant(rid, { settingsOnly: false });
  },
  async transitionOrder(orderId, status, reason = "") {
    WorkspaceCoordinator.assertActiveSubscription();
    WorkspaceCoordinator.roleGuard(
      status === "CANCELLED"
        ? ["Owner", "Manager", "Waiter", "Cashier"]
        : status === "SERVED" || status === "BILLING"
          ? ["Owner", "Manager", "Waiter"]
          : ["Owner", "Manager", "Kitchen"],
    );
    const order = WorkspaceCoordinator.findOrder(orderId);
    await OrderRepository.transitionOrderTransaction({
      rid: state.activeRestaurantId,
      order,
      nextStatus: status,
      reason,
      siblingPath: WorkspaceCoordinator.siblingOrderPath(order),
    });
  },
  async updateKitchenStatus(orderId, lineId, itemIdx, nextStatus, reason = "") {
    WorkspaceCoordinator.assertActiveSubscription();
    WorkspaceCoordinator.roleGuard(
      nextStatus === "SERVED"
        ? ["Owner", "Manager", "Waiter"]
        : nextStatus === "VOIDED"
          ? ["Owner", "Manager", "Cashier", "Waiter"]
          : ["Owner", "Manager", "Kitchen"],
    );
    const order = WorkspaceCoordinator.findOrder(orderId);
    if (!reason && order.floorId && order.tableId) {
      try {
        await OrderRepository.callUpdateKitchenOrder({
          restaurantId: state.activeRestaurantId,
          floorId: order.floorId,
          tableId: order.tableId,
          orderId,
          itemIndex: itemIdx,
          status: nextStatus,
        });
        return;
      } catch (err) {
        if (err?.code !== "functions/not-found" && !String(err?.message || "").includes("not-found")) throw err;
      }
    }
    await OrderRepository.updateItemProgressTransaction({
      rid: state.activeRestaurantId,
      order,
      lineId,
      nextStatus,
      reason,
      settings: WorkspaceCoordinator.getWorkspace().settings,
      siblingPath: WorkspaceCoordinator.siblingOrderPath(order),
    });
  },
  async submitOrder(draft) {
    WorkspaceCoordinator.assertActiveSubscription();
    WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter", "Cashier"]);
    if (!draft.items?.length) throw new Error("Cannot place order: Cart is empty");
    const rid = state.activeRestaurantId;
    if (!rid) throw new Error("No active restaurant selected");
    const w = WorkspaceCoordinator.getWorkspace();
    const isDineIn = OrderModel.isDineIn(draft.orderType);
    const table = isDineIn ? w.tables.find((t) => t.id === draft.tableId) : null;
    if (isDineIn && !table) throw new Error("Please select a table for Dine-In order");

    const existing = draft.appendOrderId ? WorkspaceCoordinator.findOrder(draft.appendOrderId) : null;
    const enrichedItems = [];
    for (const line of draft.items) {
      const foodId = line.foodId || line.itemId;
      const menu = w.menu.find((i) => i.id === foodId && i.available);
      if (!menu) throw new Error("A selected menu item is unavailable");
      if (!Number.isInteger(Number(line.quantity)) || Number(line.quantity) < 1) throw new Error("Invalid quantity");
      const hydratedAddons = (line.addons || []).map((sel) => {
        const match = (menu.addons || []).find((a) => a.name === sel.name);
        if (!match?.id) throw new Error("Reload add-on prices before ordering");
        return { ...sel, id: match.id };
      });
      enrichedItems.push({
        ...line,
        foodId,
        itemId: foodId,
        catalogItemId: menu.id || line.catalogItemId || foodId,
        categoryId: menu.categoryId || line.categoryId || "general",
        name: line.name || menu.name,
        itemName: line.itemName || line.name || menu.name,
        isVeg: Boolean(menu.veg),
        addons: hydratedAddons,
        menuCloudPath: menu.cloudPath,
        itemStatus: "PENDING",
        orderedQuantity: 0,
        readyQuantity: 0,
        category: menu.veg ? "Veg" : "Non-Veg",
      });
    }

    const totals = OrderModel.calculateTotals(
      { ...draft, items: enrichedItems, discount: existing?.discount || 0, complimentary: Boolean(draft.complimentary) },
      w.settings,
    );
    const orderTypeCode = OrderModel.typeCode(draft.orderType) || "DINE_IN";
    const tableName = table?.name || (OrderModel.isDelivery(draft.orderType) ? "Delivery" : "Takeaway");

    const generatedOrderNumber =
      draft.orderId || draft.appendOrderId || "ORD-" + Math.floor(1000 + Math.random() * 9000);
    const itemsPayload = OrderModel.toItemsPayload(enrichedItems);
    const cfPayload = {
      restaurantId: rid,
      floorId: table?.floorId || "default_floor",
      tableId: table?.id || "counter",
      order: {
        orderId: generatedOrderNumber,
        orderType: orderTypeCode,
        tableName,
        items: itemsPayload,
        waiterId: session.uid || session.staffDocId || "",
        waiterName: session.name || "Staff",
        customerName: draft.customerName || existing?.customerName || "",
        customerMobile: draft.customerPhone || existing?.customerPhone || "",
        specialNotes: draft.note || existing?.note || "",
        complimentary: Boolean(draft.complimentary),
        appendOrderId: draft.appendOrderId || "",
        subtotal: Number(totals.subtotal),
        tax: Number(totals.tax),
        serviceChargeAmount: Number(totals.serviceCharge),
        grandTotal: Number(totals.grandTotal),
      },
    };
    Logger.info("POS", "Calling submitRestaurantOrder", {
      restaurantId: cfPayload.restaurantId,
      floorId: cfPayload.floorId,
      tableId: cfPayload.tableId,
      orderType: cfPayload.order.orderType,
      items: cfPayload.order.items.length,
    });

    try {
      const response = await OrderRepository.callSubmitOrder(cfPayload);
      Logger.success("POS", "Order created via Cloud Function", response);
      const docPathFromRes = response?.docPath || response?.orderPath || "";
      const pathDocId = docPathFromRes ? String(docPathFromRes).split("/").pop() : "";
      const returnedDocId = response?.orderDocId || response?.docId || response?.id || pathDocId || "";
      const returnedOrderId = response?.orderId || response?.orderNumber || "";
      const candidateIds = [returnedDocId, returnedOrderId].filter(Boolean).map(String);

      const orders = WorkspaceCoordinator.getWorkspace().orders || [];
      const savedOrder = orders.find(
        (o) =>
          (docPathFromRes && o.cloudPath === docPathFromRes) ||
          candidateIds.includes(String(o.cloudId || "")) ||
          candidateIds.includes(String(o.id || "")),
      );
      return savedOrder
        ? formatOrderId(savedOrder)
        : formatOrderId({ id: returnedDocId, orderId: returnedOrderId || generatedOrderNumber });
    } catch (err) {
      if (err?.code !== "functions/not-found" && !String(err?.message || "").includes("not-found")) throw err;
      Logger.warn("POS", "submitRestaurantOrder not deployed; using Firestore transaction");
    }

    const orderId = await OrderRepository.submitOrderTransaction({
      rid,
      draft,
      table,
      existing,
      enrichedItems,
      session,
      settings: w.settings,
    });
    return orderId;
  },
  async adjustBill(orderId, discount, waiveService) {
    WorkspaceCoordinator.assertActiveSubscription();
    WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
    const order = WorkspaceCoordinator.findOrder(orderId);
    await OrderRepository.adjustBillTransaction({
      order,
      discount,
      waiveService,
      settings: WorkspaceCoordinator.getWorkspace().settings,
      siblingPath: WorkspaceCoordinator.siblingOrderPath(order),
    });
  },
  async settleBill(orderId, method, received) {
    WorkspaceCoordinator.assertActiveSubscription();
    WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
    const order = WorkspaceCoordinator.findOrder(orderId);
    const rid = state.activeRestaurantId;
    const fullDocPath =
      order.cloudPath ||
      order.docPath ||
      order.orderDocPath ||
      `restaurants/${rid}/res_floors/${order.floorId || "default"}/floor_tables/${order.tableId || "counter"}/active_orders/${order.cloudId || order.id}`;
    try {
      await OrderRepository.callSettleOrder({
        restaurantId: rid,
        docPath: fullDocPath,
        paymentMethod: method || "Cash",
        discountAmount: Number(order.discount) || 0,
        applyServiceCharge: !order.waiveService,
        ...(method === "Cash" && Number.isFinite(received) ? { receivedAmount: received } : {}),
      });
      return;
    } catch (err) {
      if (err?.code !== "functions/not-found" && !String(err?.message || "").includes("not-found")) throw err;
    }
    const billingDay = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    await OrderRepository.settleOrderTransaction({
      rid,
      order,
      method,
      received,
      settings: WorkspaceCoordinator.getWorkspace().settings,
      billingDay,
      siblingPath: WorkspaceCoordinator.siblingOrderPath(order),
    });
  },
  async markPickup(orderId) {
    WorkspaceCoordinator.assertActiveSubscription();
    WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
    const order = WorkspaceCoordinator.findOrder(orderId);
    if (!order.paid || order.orderType === "Dine In") {
      throw new Error("Only paid takeaway/delivery orders can be handed over");
    }
    await OrderRepository.markCounterPickup(order.cloudPath);
  },
  async loadAddons(foodId) {
    const food = WorkspaceCoordinator.getWorkspace().menu.find((i) => i.id === foodId);
    if (!food) throw new Error("Food item not found");
    food.addons = await MenuRepository.loadAddons(food.cloudPath);
    return food.addons;
  },
  async markCloudNotificationRead(notificationId) {
    const rid = state?.activeRestaurantId;
    if (!rid || !notificationId) return;
    await OrderRepository.markNotificationRead(rid, notificationId).catch(() => {});
  },
  async markAllCloudNotificationsRead(notificationIds = []) {
    const rid = state?.activeRestaurantId;
    if (!rid || !notificationIds?.length) return;
    await OrderRepository.markAllNotificationsRead(rid, notificationIds).catch(() => {});
  },
  async bootstrap(onReady, onData) {
    subscriberCallbacks.add(onData);
    const currentPage = typeof document !== "undefined" ? document.body?.dataset.page || "" : "";
    Logger.info("Workspace", "Bootstrapping workspace", { page: currentPage });
    try {
      const user = await AuthRepository.observeAuthState();
      if (!user) {
        Logger.warn("Workspace", "No authenticated user; redirecting to portals.html", { page: currentPage });
        window.location.replace(appUrl("pages/auth/portals.html"));
        return;
      }
      session = await AuthRepository.resolveSession(user);
      Logger.debug("Workspace", "Session resolved for workspace", {
        uid: session.uid,
        role: session.role,
        sourceRole: session.sourceRole,
        restaurantId: session.restaurantId,
        restaurantIds: session.restaurantIds,
      });
      if (!enforceRoleRouteGuard(session)) {
        return;
      }
      const restaurants = await OrderRepository.fetchAuthorizedRestaurants(session);
      Logger.debug("Workspace", "Authorized restaurants loaded", {
        count: restaurants.length,
        ids: restaurants.map((r) => r.id),
      });
      if (!restaurants.length) {
        throw new Error("No active authorized restaurant is linked to this account.");
      }
      const workspaces = {};
      for (const r of restaurants) {
        workspaces[r.id] = {
          settings: settingsFromSource(r.raw),
          menu: [],
          categories: [],
          categoryRecords: [],
          floors: [],
          floorRecords: [],
          tables: [],
          orders: [],
          staff: [],
          inventory: [],
          customers: [],
          notifications: [],
          plan: r.raw.subscription?.status || "Account Plan",
          subscription: r.raw.subscription || null,
        };
      }
      state = {
        activeRestaurantId: restaurants[0].id,
        restaurants,
        workspaces,
        logs: [],
      };
      const activeId = state.activeRestaurantId;
      const warmCache = await CacheStore.loadWorkspaceSnapshot(activeId).catch(() => null);
      if (warmCache?.data && hydrateCachedWorkspace(state.workspaces[activeId], warmCache.data)) {
        Logger.debug("Workspace", "Warm boot from gzip snapshot", warmCache.stats);
      }
      WorkspaceCoordinator.watchRestaurant(activeId);
      Logger.success("Workspace", "Live Firestore sync active", {
        restaurantName: restaurants[0]?.name || "Restaurant",
        ownerName: session.name || "Team Member",
        role: session.role,
      });
      onReady(session);
    } catch (err) {
      Logger.error("Workspace", "Failed to bootstrap workspace", err);
      notify(ErrorHandler.format(err));
      await AuthRepository.signOut().catch(() => { });
      window.location.replace(appUrl("pages/auth/portals.html"));
    }
  },
};

if (typeof window !== "undefined") {
  registerCloudNotificationSync(async (cloudIds = []) => {
    if (!cloudIds?.length) return;
    if (cloudIds.length === 1) {
      await WorkspaceCoordinator.markCloudNotificationRead(cloudIds[0]);
      return;
    }
    await WorkspaceCoordinator.markAllCloudNotificationsRead(cloudIds);
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) WorkspaceCoordinator.suspend();
    else WorkspaceCoordinator.disconnect();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) WorkspaceCoordinator.resume();
  });
}
