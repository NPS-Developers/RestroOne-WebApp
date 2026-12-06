/**
 * Manager & Owner Workspace Controller (`dashboard.html`)
 * Coordinates real-time Firestore Repositories, Workspace state, and DashboardView.
 */
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { InventoryRepository } from "../repo/InventoryRepository.js";
import { MenuRepository } from "../repo/MenuRepository.js";
import { OrderRepository, settingsFromSource } from "../repo/OrderRepository.js";
import { StaffRepository } from "../repo/StaffRepository.js";
import { TableRepository } from "../repo/TableRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { StorageService } from "../services/StorageService.js";
import { CustomerView } from "../views/CustomerView.js";
import { DashboardView } from "../views/DashboardView.js";
import { InventoryView } from "../views/InventoryView.js";
import { MenuView } from "../views/MenuView.js";
import { StaffView } from "../views/StaffView.js";
import {
  bindSharedShellEvents,
  closeModal,
  confirmAction,
  downloadCSV,
  enforceRoleRouteGuard,
  mountWorkspaceShell,
  notify,
  renderWithSearchFocus,
  showOrderDetailModal,
  showReceiptModal,
} from "../views/UIHelper.js";

const page = document.body?.dataset.page || "";
const root = document.querySelector("#root");
const genId = (prefix) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

let session = null;
let state = null;
let unsubs = [];
let subscriberCallbacks = new Set();

let view = "dashboard";
let query = "";
let filter = "All";
let typeFilter = "All";
let floor = "All";
let category = "All";

const emitUpdate = () => subscriberCallbacks.forEach((cb) => cb());

export const WorkspaceCoordinator = {
  id: genId,
  getSession: () => session,
  getSnapshot: () => (state ? state : { activeRestaurantId: "", restaurants: [], workspaces: {}, logs: [] }),
  getWorkspace: () => state?.workspaces?.[state.activeRestaurantId] || { settings: settingsFromSource({}), menu: [], categories: [], categoryRecords: [], floors: [], floorRecords: [], tables: [], orders: [], staff: [], inventory: [], customers: [], plan: "Account Plan" },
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
      return response?.orderId || response?.id || "Submitted";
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

function parseOptions(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, amount, ...rest] = line.split("|");
      const price = Number(amount);
      if (!name?.trim() || amount === undefined || rest.length || !Number.isFinite(price) || price < 0) {
        throw new Error("Use name | price for each variant/add-on");
      }
      return { name: name.trim(), price };
    });
}

function reportOrders(w) {
  const now = Date.now();
  const day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return w.orders.filter(
    (o) =>
      o.paid &&
      (filter === "All" ||
        (filter === "Today" ? day(o.paidAt) === day(now) : now - o.paidAt < (filter === "7 Days" ? 7 : 30) * 86400000)),
  );
}

function computeOverviewData(w) {
  const day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const paid = w.orders.filter((o) => o.paid && day(o.paidAt) === day(Date.now()));
  const metrics = {
    paid,
    sales: paid.reduce((s, o) => s + OrderModel.calculateTotals(o, w.settings).grandTotal, 0),
    active: w.orders.filter((o) => !o.paid && !["CANCELLED", "REJECTED", "COMPLETED", "PAID"].includes(o.status)),
    occupied: w.tables.filter((t) => t.isOccupied()).length,
    lowStockCount: w.inventory.filter((i) => i.isLowStock()).length,
  };
  const trendBars = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + i);
    const targetDay = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return {
      label: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }),
      value: w.orders
        .filter((o) => o.paid && new Date(o.paidAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === targetDay)
        .reduce((sum, o) => sum + OrderModel.calculateTotals(o, w.settings).grandTotal, 0),
    };
  });
  const shiftTotals = [
    ["Morning", 8, 12],
    ["Lunch Rush", 12, 16],
    ["Evening", 16, 20],
    ["Dinner Rush", 20, 24],
  ].map(([label, a, b]) => [
    label,
    paid
      .filter((o) => {
        const hour = Number(new Date(o.paidAt).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }));
        return hour >= a && hour < b;
      })
      .reduce((n, o) => n + OrderModel.calculateTotals(o, w.settings).grandTotal, 0),
  ]);
  return { metrics, trendBars, shiftTotals };
}

function renderDashboardPage() {
  if (!root || !session) return;
  if (!ROLE_VIEWS[session.role].includes(view)) view = ROLE_VIEWS[session.role][0];

  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    let content = "";
    if (view === "dashboard") {
      content = DashboardView.renderOverview({ session, snapshot: s, workspace: w, ...computeOverviewData(w) });
    } else if (view === "restaurants") {
      content = DashboardView.renderRestaurants({ snapshot: s, filter, query });
    } else if (view === "tables") {
      content = DashboardView.renderTables({ workspace: w, session, floor, filter, query });
    } else if (view === "orders") {
      content = DashboardView.renderOrders({ workspace: w, session, filter, typeFilter, query });
    } else if (view === "menu") {
      content = MenuView.render({ workspace: w, category, query });
    } else if (view === "staff") {
      content = StaffView.render({ workspace: w, query });
    } else if (view === "inventory") {
      content = InventoryView.render({ workspace: w, query });
    } else if (view === "customers") {
      content = CustomerView.render({ workspace: w, query });
    } else if (view === "reports") {
      content = DashboardView.renderReports({ workspace: w, paidOrders: reportOrders(w), filter });
    } else if (view === "logs") {
      content = DashboardView.renderLogs({ snapshot: s, session, query });
    } else if (view === "settings") {
      content = DashboardView.renderSettings();
    } else if (view === "profile") {
      content = DashboardView.renderProfile({ session, workspace: w });
    } else if (view === "subscription") {
      content = DashboardView.renderSubscription({ workspace: w });
    } else {
      content = DashboardView.renderHelp();
    }
    mountWorkspaceShell(session, s, w, view, ROLE_VIEWS[session.role], content);
  });
}

function initDashboardPage() {
  if (page !== "dashboard") return;

  const navigate = (v) => {
    if (!session || !ROLE_VIEWS[session.role].includes(v)) return;
    if (["pos", "kitchen", "billing", "menu", "staff", "inventory", "customers"].includes(v)) {
      const routes = { pos: "pos.html", kitchen: "kds.html", billing: "billing.html", menu: "menu.html", staff: "staff.html", inventory: "inventory.html", customers: "customers.html" };
      window.location.href = routes[v];
      return;
    }
    view = v;
    query = "";
    filter = "All";
    category = "All";
    location.hash = v;
    renderDashboardPage();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  bindSharedShellEvents({
    page,
    getSession: () => session,
    getWorkspace: () => WorkspaceCoordinator.getWorkspace(),
    onSignOut: async () => {
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
    },
    onSwitchRestaurant: async (id) => {
      await WorkspaceCoordinator.switchRestaurant(id);
      query = "";
      filter = "All";
      floor = "All";
      renderDashboardPage();
    },
    onNavigateLocal: navigate,
    onShowReceipt: (id) => showReceiptModal(WorkspaceCoordinator.findOrder(id), WorkspaceCoordinator.getWorkspace()),
  });

  let busy = false;
  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    const guarded = ["item-progress", "transition", "request-bill", "handover", "toggle-open-status", "launch-restaurant"].includes(a);
    if (guarded && busy) return;
    if (guarded) {
      busy = true;
      el.disabled = true;
    }

    try {
      const w = WorkspaceCoordinator.getWorkspace();
      const s = WorkspaceCoordinator.getSnapshot();
      const rid = s.activeRestaurantId;
      if (["close", "logout", "toggle-nav", "print", "notifications", "receipt"].includes(a)) return;
      if (a === "filter" || a === "type-filter" || a === "floor" || a === "category") {
        if (a === "filter") filter = id;
        if (a === "type-filter") typeFilter = id;
        if (a === "floor") floor = id;
        if (a === "category") category = id;
        renderDashboardPage();
        return;
      }
      if (a === "new-order") { window.location.href = "pos.html"; return; }
      if (a === "table-order") { window.location.href = `pos.html#table=${encodeURIComponent(id)}`; return; }
      if (a === "toggle-open-status") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const nextStatus = w.settings.isOpen === false ? "OPEN" : "CLOSED";
        await OrderRepository.updateOpenStatus(rid, nextStatus);
        w.settings.isOpen = nextStatus === "OPEN";
        w.settings.operationalStatus = nextStatus;
        renderDashboardPage();
        notify(`Restaurant marked ${nextStatus}`);
        return;
      }
      if (a === "order-detail") { showOrderDetailModal(WorkspaceCoordinator.findOrder(id), w, session); return; }
      if (a === "append-order") { window.location.href = `pos.html#append=${encodeURIComponent(id)}`; return; }
      if (a === "settle") { window.location.href = `billing.html#${encodeURIComponent(id)}`; return; }
      if (a === "transition") {
        const [orderId, status] = id.split(":");
        await WorkspaceCoordinator.transitionOrder(orderId, status);
        closeModal();
        notify("Order updated: " + status);
        return;
      }
      if (a === "cancel-order") { confirmAction("Cancel Order", "This cancels the unpaid new order and releases its table.", "cancel-order", id); return; }
      if (a === "confirm-cancel-order") { await WorkspaceCoordinator.transitionOrder(id, "CANCELLED"); closeModal(); notify("Order cancelled"); return; }
      if (a === "request-bill") { await WorkspaceCoordinator.transitionOrder(id, "BILLING"); closeModal(); notify("Bill requested for cashier"); return; }
      if (a === "handover") { await WorkspaceCoordinator.markPickup(id); notify("Order handed over"); return; }
      if (a === "item-progress") {
        const [orderId, lineId, status, itemIdx] = JSON.parse(id);
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, status);
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        return;
      }
      if (a.startsWith("edit-")) {
        const kind = a.slice(5);
        const roles = kind === "inventory" ? ["Owner", "Manager", "Kitchen"] : ["Owner", "Manager"];
        WorkspaceCoordinator.roleGuard(roles);
        if (kind === "menu") MenuView.openModal(w.menu.find((r) => r.id === id) || {}, w);
        else if (kind === "staff") StaffView.openModal(w.staff.find((r) => r.id === id) || {});
        else if (kind === "inventory") InventoryView.openModal(w.inventory.find((r) => r.id === id) || {});
        else if (kind === "table") DashboardView.openTableModal(w.tables.find((r) => r.id === id) || {}, w);
        return;
      }
      if (a.startsWith("delete-")) { confirmAction("Delete Record", "Delete this record?", a, id); return; }
      if (a.startsWith("confirm-delete-")) {
        const kind = a.slice(15);
        WorkspaceCoordinator.roleGuard(kind === "inventory" ? ["Owner", "Manager", "Kitchen"] : ["Owner", "Manager"]);
        if (kind === "staff") {
          await StaffRepository.deleteStaff(rid, id);
        } else if (kind === "table") {
          const table = w.tables.find((t) => t.id === id);
          if (!table) throw new Error("Table not found");
          await TableRepository.deleteTable(rid, table);
        } else if (kind === "menu") {
          const item = w.menu.find((m) => m.id === id);
          if (!item) throw new Error("Menu item not found");
          await MenuRepository.deleteMenuItem(rid, item);
        } else if (kind === "inventory") {
          const inv = w.inventory.find((x) => x.id === id);
          if (!inv) throw new Error("Inventory item not found");
          await InventoryRepository.deleteInventoryItem(inv.cloudPath);
        }
        closeModal();
        notify("Record deleted");
        return;
      }
      if (a === "toggle-menu") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const item = w.menu.find((i) => i.id === id);
        if (!item) throw new Error("Menu item not found");
        const cat = w.categoryRecords.find((c) => c.id === item.categoryId || c.name === item.category);
        await MenuRepository.saveMenuItem(rid, cat, { ...item, available: !item.available }, item);
        notify("Availability updated");
        return;
      }
      if (a === "staff-detail") {
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff not found");
        StaffView.openDetailModal(p);
        return;
      }
      if (a === "toggle-staff-status") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff not found");
        await StaffRepository.updateStaff(rid, id, { active: !p.active }, p);
        notify(`Staff marked ${!p.active ? "Active" : "Disabled"}`);
        return;
      }
      if (a === "add-floor" || a === "add-category") { DashboardView.openAddNameModal(a); return; }
      if (a === "reserve") { DashboardView.openReserveModal(id); return; }
      if (a === "release-table") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter"]);
        const t = w.tables.find((x) => x.id === id);
        if (!t) throw new Error("Table not found");
        await TableRepository.releaseReservation(t.cloudPath);
        notify("Reservation released");
        return;
      }
      if (a === "settings") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        DashboardView.openSettingsModal(id, w.settings);
        return;
      }
      if (a === "launch-restaurant") {
        await WorkspaceCoordinator.switchRestaurant(id);
        navigate(session.role === "Admin" ? "restaurants" : "dashboard");
        return;
      }
      if (a === "export-reports") {
        downloadCSV("restroone-reports.csv", [
          ["Order ID", "Date", "Customer", "Payment", "Subtotal", "Discount", "Tax", "Service Charge", "Grand Total"],
          ...reportOrders(w).map((o) => {
            const t = OrderModel.calculateTotals(o, w.settings);
            return [o.id, dateStr(o.paidAt), o.customerName, o.paymentMethod, t.subtotal, t.discount, t.tax, t.serviceCharge, t.grandTotal];
          }),
        ]);
        return;
      }
      if (a === "export-logs") {
        downloadCSV("restroone-logs.csv", [
          ["Action", "User", "Date"],
          ...s.logs.filter((l) => session.role === "Admin" || l.restaurantId === rid).map((l) => [l.message, l.actor, dateStr(l.createdAt)]),
        ]);
      }
    } catch (err) {
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) {
        busy = false;
        el.disabled = false;
      }
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!action) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;

    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    const numVal = (k) => Number(val(k));
    const checked = (k) => fd.has(k);
    const id = form.dataset.id;

    try {
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (action === "entity") {
        const kind = form.dataset.kind;
        WorkspaceCoordinator.roleGuard(kind === "inventory" ? ["Owner", "Manager", "Kitchen"] : ["Owner", "Manager"]);
        if (kind === "menu") {
          const cat = w.categoryRecords.find((c) => c.name === val("category"));
          if (!cat) throw new Error("Create a menu category first");
          const existing = w.menu.find((r) => r.id === id);
          if (existing && existing.categoryId !== cat.id) throw new Error("Cannot change live item category");
          if (!Number.isFinite(numVal("price")) || numVal("price") < 0) throw new Error("Enter a valid price");
          const imageFile = fd.get("imageFile");
          let imageUrl = val("imageUrl") || existing?.imageUrl || "";
          if (imageFile instanceof File && imageFile.size > 0) {
            imageUrl = await StorageService.uploadMenuImage(rid, imageFile);
          }
          await MenuRepository.saveMenuItem(
            rid,
            cat,
            {
              ...existing,
              id: id || undefined,
              name: val("name"),
              category: cat.name,
              price: numVal("price"),
              emoji: val("emoji"),
              imageUrl,
              veg: checked("veg"),
              available: checked("available"),
              variants: parseOptions(val("variants")),
              addons: parseOptions(val("addons")),
            },
            existing,
          );
        } else if (kind === "table") {
          const fl = w.floorRecords.find((x) => x.name === val("floor"));
          if (!fl) throw new Error("Create a floor first");
          const existing = w.tables.find((r) => r.id === id);
          if (existing && existing.floorId !== fl.id) throw new Error("Recreate table to change floors");
          if (!Number.isInteger(numVal("seats")) || numVal("seats") < 1) throw new Error("Valid table capacity required");
          await TableRepository.saveTable(
            rid,
            fl,
            { ...existing, id: id || undefined, name: val("name"), floor: fl.name, seats: numVal("seats"), type: val("type") },
            existing,
          );
        } else if (kind === "inventory") {
          if (numVal("quantity") < 0 || numVal("threshold") < 0) throw new Error("Stock values cannot be negative");
          await InventoryRepository.saveInventoryItem(rid, {
            id: id || undefined,
            name: val("name"),
            quantity: numVal("quantity"),
            unit: val("unit"),
            threshold: numVal("threshold"),
          });
        } else if (kind === "staff") {
          if (numVal("salary") < 0) throw new Error("Salary cannot be negative");
          const existing = w.staff.find((r) => r.id === id);
          const password = val("password");
          const staffData = {
            ...existing,
            id: id || undefined,
            staffId: val("staffId") || existing?.staffId || undefined,
            name: val("name"),
            role: val("role"),
            department: val("department") || existing?.department || "Floor",
            mobile: val("mobile"),
            email: val("email"),
            ...(password ? { password } : {}),
            shift: val("shift"),
            salary: numVal("salary"),
            joiningDate: val("joiningDate"),
            active: checked("active"),
            permissions: fd.getAll("permissions"),
          };
          if (id) await StaffRepository.updateStaff(rid, id, staffData, existing);
          else await StaffRepository.createStaff(rid, staffData);
        }
        closeModal();
        notify("Record saved");
      } else if (action === "reserve") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter"]);
        const t = w.tables.find((x) => x.id === id);
        if (!t) throw new Error("Table not found");
        await TableRepository.reserveTable(t.cloudPath, val("customerName"), val("phone"));
        closeModal();
        notify("Table reserved");
      } else if (action === "add-floor") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const name = val("name");
        if (!name || w.floors.some((n) => n.toLowerCase() === name.toLowerCase())) {
          throw new Error("Floor name is empty or already exists");
        }
        await TableRepository.addFloor(rid, name, w.floors.length);
        closeModal();
        notify("Floor added");
      } else if (action === "add-category") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const name = val("name");
        if (!name || w.categories.some((n) => n.toLowerCase() === name.toLowerCase())) {
          throw new Error("Category name is empty or already exists");
        }
        await MenuRepository.addCategory(rid, name);
        closeModal();
        notify("Category added");
      } else if (action === "settings") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const kind = form.dataset.kind;
        const s = { ...w.settings };
        for (const k of ({ business: ["restaurantName", "ownerName", "phone", "address", "gstin", "fssai"], receipt: ["receiptPrefix", "receiptFooter"], upi: ["upiId"] }[kind] || [])) s[k] = val(k);
        for (const k of ({ tax: ["taxEnabled", "inclusiveTax"], service: ["serviceEnabled", "dineInOnly", "serviceTax"], receipt: ["showLogo", "showCustomer"] }[kind] || [])) s[k] = checked(k);
        if (kind === "tax") s.taxRate = numVal("taxRate");
        if (kind === "service") s.serviceRate = numVal("serviceRate");
        if (!s.restaurantName?.trim()) throw new Error("Restaurant name is required");
        if (s.taxRate < 0 || s.taxRate > 100 || s.serviceRate < 0 || s.serviceRate > 100) throw new Error("Rates must be 0–100");
        await OrderRepository.saveSettings(rid, {
          restaurantName: s.restaurantName,
          ownerName: s.ownerName,
          contactPhone: s.phone,
          address: s.address,
          gstNumber: s.gstin,
          fssaiNumber: s.fssai,
          chargeTaxOnBills: s.taxEnabled,
          defaultTaxRate: String(s.taxRate),
          priceIncludesTax: s.inclusiveTax,
          taxSettings: { chargeTaxOnBills: s.taxEnabled, defaultTaxRate: s.taxRate, gstNumber: s.gstin, fssaiNumber: s.fssai, priceIncludesTax: s.inclusiveTax, taxLabel: "GST" },
          billingPrinterSettings: { invoicePrefix: s.receiptPrefix, customFooterMessage: s.receiptFooter, showLogoOnReceipts: s.showLogo, showCustomerInfo: s.showCustomer },
          serviceChargeEnabled: s.serviceEnabled,
          serviceChargePercent: s.serviceRate,
          serviceChargeDineInOnly: s.dineInOnly,
          serviceChargeApplyTax: s.serviceTax,
          serviceChargeSettings: { enabled: s.serviceEnabled, percent: s.serviceRate, dineInOnly: s.dineInOnly, applyTax: s.serviceTax, label: "Service Charge" },
          upiSettings: { upiId: s.upiId },
        });
        closeModal();
        notify("Settings saved");
      }
    } catch (err) {
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  let searchTimer;
  document.addEventListener("input", (event) => {
    if (event.target.id === "view-search") {
      query = event.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderDashboardPage(), 120);
    }
  });

  window.addEventListener("hashchange", () => {
    const target = location.hash.slice(1);
    if (session && ROLE_VIEWS[session.role].includes(target) && view !== target) {
      view = target;
      query = "";
      filter = "All";
      renderDashboardPage();
    }
  });

  WorkspaceCoordinator.bootstrap(
    (activeSession) => {
      session = activeSession;
      const requested = location.hash.slice(1);
      view = ROLE_VIEWS[session.role].includes(requested) ? requested : ROLE_VIEWS[session.role][0];
      renderDashboardPage();
    },
    () => {
      if (session) renderDashboardPage();
    },
  );
}

initDashboardPage();
