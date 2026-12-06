/**
 * Shared Workspace State, Real-Time Firestore Sync & Cross-Page Operations Service
 * Used by all authenticated workspace controllers (`dashboard`, `pos`, `kds`, `billing`, `menu`, `staff`, `inventory`, `customers`).
 */
import { OrderModel } from "../models/OrderModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { InventoryRepository } from "../repo/InventoryRepository.js";
import { MenuRepository } from "../repo/MenuRepository.js";
import { OrderRepository, settingsFromSource } from "../repo/OrderRepository.js";
import { StaffRepository } from "../repo/StaffRepository.js";
import { TableRepository } from "../repo/TableRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { enforceRoleRouteGuard, formatOrderId, notify } from "../views/UIHelper.js";

const genId = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

let session = null;
let state = null;
let unsubs = [];
let subscriberCallbacks = new Set();

const emitUpdate = () => subscriberCallbacks.forEach((cb) => cb());

export const WorkspaceCoordinator = {
  id: genId,
  getSession: () => session,
  getSnapshot: () => (state ? state : { activeRestaurantId: "", restaurants: [], workspaces: {}, logs: [] }),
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
      plan: "Account Plan",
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
    );
    emitUpdate();
  },
  stopListeners() {
    unsubs.splice(0).forEach((fn) => fn());
  },
  disconnect() {
    WorkspaceCoordinator.stopListeners();
    session = null;
    state = null;
  },
  async watchRestaurant(rid) {
    WorkspaceCoordinator.stopListeners();
    const w = state.workspaces[rid];
    const activeGroup = new Map();
    const activeRoot = new Map();
    const tableActive = new Map();
    const completed = new Map();
    let tableOrderUnsubs = [];

    const combineOrders = () => {
      const map = new Map(
        [...activeRoot.values(), ...tableActive.values(), ...activeGroup.values(), ...completed.values()].map((o) => [
          o.id,
          o,
        ]),
      );
      w.orders = [...map.values()].sort((a, b) => b.createdAt - a.createdAt);
      emitUpdate();
    };

    const onError = (err) => notify(ErrorHandler.format(err));

    unsubs.push(
      () => tableOrderUnsubs.splice(0).forEach((fn) => fn()),
      OrderRepository.watchRestaurantData(
        rid,
        {
          onSettings: (settings) => {
            w.settings = settings;
            const res = state.restaurants.find((r) => r.id === rid);
            if (res) res.status = settings.operationalStatus;
            emitUpdate();
          },
          onActiveRoot: (list) => {
            activeRoot.clear();
            for (const o of list) activeRoot.set(o.cloudPath, o);
            combineOrders();
          },
          onActiveGroup: (list) => {
            activeGroup.clear();
            for (const o of list) activeGroup.set(o.cloudPath, o);
            combineOrders();
          },
          onCompleted: (list) => {
            completed.clear();
            for (const o of list) completed.set(o.cloudPath, o);
            combineOrders();
          },
          onCustomers: (list) => {
            w.customers = list;
            emitUpdate();
          },
          onLogs: (list) => {
            state.logs = list;
            emitUpdate();
          },
        },
        onError,
      ),
      MenuRepository.watchCategoriesAndItems(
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
        onError,
      ),
      TableRepository.watchFloorsAndTables(
        rid,
        {
          onFloors: (records) => {
            w.floorRecords = records;
            w.floors = records.map((f) => f.name);
            emitUpdate();
          },
          onTables: (tables) => {
            w.tables = tables;
            tableOrderUnsubs.splice(0).forEach((fn) => fn());
            tableActive.clear();
            for (const t of tables) {
              tableOrderUnsubs.push(
                OrderRepository.watchTableOrders(t.cloudPath, (orders) => {
                  for (const p of [...tableActive.keys()]) {
                    if (p.startsWith(t.cloudPath + "/")) tableActive.delete(p);
                  }
                  for (const o of orders) tableActive.set(o.cloudPath, o);
                  combineOrders();
                }),
              );
            }
            emitUpdate();
          },
        },
        onError,
      ),
      InventoryRepository.watchInventory(
        rid,
        (items) => {
          w.inventory = items;
          emitUpdate();
        },
        onError,
      ),
      StaffRepository.subscribe(
        rid,
        (roster) => {
          w.staff = roster;
          emitUpdate();
        },
        onError,
      ),
    );
  },
  async switchRestaurant(id) {
    if (!state?.workspaces?.[id]) throw new Error("Restaurant not linked to this session");
    state.activeRestaurantId = id;
    await WorkspaceCoordinator.watchRestaurant(id);
  },
  async transitionOrder(orderId, status, reason = "") {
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
    await WorkspaceCoordinator.refreshOrders();
  },
  async updateKitchenStatus(orderId, lineId, itemIdx, nextStatus, reason = "") {
    WorkspaceCoordinator.roleGuard(nextStatus === "SERVED" ? ["Owner", "Manager", "Waiter"] : ["Owner", "Manager", "Kitchen"]);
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
        await WorkspaceCoordinator.refreshOrders();
        return;
      } catch (err) {
        if (err?.code !== "functions/not-found" && !String(err?.message || "").includes("not-found")) throw err;
      }
    }
    await OrderRepository.updateItemProgressTransaction({
      order,
      lineId,
      nextStatus,
      reason,
      settings: WorkspaceCoordinator.getWorkspace().settings,
      siblingPath: WorkspaceCoordinator.siblingOrderPath(order),
    });
    await WorkspaceCoordinator.refreshOrders();
  },
  async submitOrder(draft) {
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
      { ...draft, items: enrichedItems, discount: existing?.discount || 0 },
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
        customerName: draft.customerName || "",
        customerMobile: draft.customerPhone || "",
        specialNotes: draft.note || "",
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
      await WorkspaceCoordinator.refreshOrders();
      const docPathFromRes = response?.docPath || response?.orderPath || "";
      const pathDocId = docPathFromRes ? String(docPathFromRes).split("/").pop() : "";
      const candidateIds = [
        response?.orderDocId,
        response?.docId,
        response?.id,
        pathDocId,
        response?.orderId,
        response?.orderNumber,
        generatedOrderNumber,
      ]
        .filter(Boolean)
        .map(String);

      const orders = WorkspaceCoordinator.getWorkspace().orders || [];
      let savedOrder = orders.find(
        (o) =>
          (docPathFromRes && o.cloudPath === docPathFromRes) ||
          candidateIds.includes(String(o.cloudId || "")) ||
          candidateIds.includes(String(o.id || "")),
      );
      if (!savedOrder && orders.length) {
        const targetTableId = table?.id || "";
        const matching = targetTableId ? orders.filter((o) => o.tableId === targetTableId && !o.paid) : orders;
        const pool = matching.length ? matching : orders;
        savedOrder = [...pool].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
      }
      return savedOrder
        ? formatOrderId(savedOrder)
        : formatOrderId({ id: candidateIds[0] || "", orderId: response?.orderId || response?.orderNumber || generatedOrderNumber });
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
    await WorkspaceCoordinator.refreshOrders();
    return orderId;
  },
  async adjustBill(orderId, discount, waiveService) {
    WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
    const order = WorkspaceCoordinator.findOrder(orderId);
    await OrderRepository.adjustBillTransaction({
      order,
      discount,
      waiveService,
      settings: WorkspaceCoordinator.getWorkspace().settings,
      siblingPath: WorkspaceCoordinator.siblingOrderPath(order),
    });
    await WorkspaceCoordinator.refreshOrders();
  },
  async settleBill(orderId, method, received) {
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
      await WorkspaceCoordinator.refreshOrders();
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
    await WorkspaceCoordinator.refreshOrders();
  },
  async markPickup(orderId) {
    WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
    const order = WorkspaceCoordinator.findOrder(orderId);
    if (!order.paid || order.orderType === "Dine In") {
      throw new Error("Only paid takeaway/delivery orders can be handed over");
    }
    await OrderRepository.markCounterPickup(order.cloudPath);
    await WorkspaceCoordinator.refreshOrders();
  },
  async loadAddons(foodId) {
    const food = WorkspaceCoordinator.getWorkspace().menu.find((i) => i.id === foodId);
    if (!food) throw new Error("Food item not found");
    food.addons = await MenuRepository.loadAddons(food.cloudPath);
    return food.addons;
  },
  async bootstrap(onReady, onData) {
    subscriberCallbacks.add(onData);
    try {
      const user = await AuthRepository.observeAuthState();
      if (!user) {
        window.location.replace("index.html");
        return;
      }
      session = await AuthRepository.resolveSession(user);
      if (!enforceRoleRouteGuard(session)) {
        return;
      }
      const restaurants = await OrderRepository.fetchAuthorizedRestaurants(session);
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
          plan: r.raw.subscription?.status || "Account Plan",
        };
      }
      state = {
        activeRestaurantId: restaurants[0].id,
        restaurants,
        workspaces,
        logs: [],
      };
      await WorkspaceCoordinator.watchRestaurant(state.activeRestaurantId);
      Logger.success("Workspace", "Live Firestore sync active", {
        restaurantId: state.activeRestaurantId,
        role: session.role,
      });
      onReady(session);
    } catch (err) {
      Logger.error("Workspace", "Failed to bootstrap workspace", err);
      notify(ErrorHandler.format(err));
      await AuthRepository.signOut().catch(() => { });
      window.location.replace("index.html");
    }
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => WorkspaceCoordinator.disconnect());
}
