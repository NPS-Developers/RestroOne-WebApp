/**
 * Waiter Table POS Controller (`pos.html`)
 * Manages POS cart state, add-on customization, and KOT dispatch via POSView & WorkspaceCoordinator.
 */
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { POSView } from "../views/POSView.js";
import {
  bindSharedShellEvents,
  closeModal,
  confirmAction,
  getInitialSearchQuery,
  mountWorkspaceShell,
  notify,
  renderWithSearchFocus,
  showReceiptModal,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

const DRAFT_STORAGE_KEY = "restroone-draft-v2";
const root = document.querySelector("#root");

let session = null;
let category = "All";
let query = getInitialSearchQuery();
let cart = { restaurantId: "", items: [], orderType: "Dine In", tableId: "", customerName: "", customerPhone: "", note: "" };

function blankCart() {
  return {
    restaurantId: WorkspaceCoordinator.getSnapshot().activeRestaurantId,
    items: [],
    orderType: "Dine In",
    tableId: "",
    customerName: "",
    customerPhone: "",
    note: "",
  };
}

function loadCart() {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY));
    if (saved?.restaurantId === WorkspaceCoordinator.getSnapshot().activeRestaurantId && Array.isArray(saved?.items)) {
      cart = saved;
      return;
    }
  } catch {
    /* ignore */
  }
  cart = blankCart();
}

function saveCart() {
  localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(cart));
}

function renderPOSPage() {
  if (!session) return;
  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    const body = POSView.render({ workspace: w, cart, category, query });
    mountWorkspaceShell(session, s, w, "pos", ROLE_VIEWS[session.role], body);
  });
}

function applyHashIntent() {
  const hash = location.hash.slice(1);
  if (!hash) return;
  const params = new URLSearchParams(hash);
  const w = WorkspaceCoordinator.getWorkspace();
  if (params.has("table")) {
    const tableId = params.get("table");
    const t = w.tables.find((x) => x.id === tableId);
    if (t) {
      cart = {
        ...blankCart(),
        tableId,
        customerName: t.reservation?.customerName || "",
        customerPhone: t.reservation?.phone || "",
      };
      saveCart();
      Logger.debug("POS", "Applied table hash intent", { tableId, tableName: t.name });
    }
  } else if (params.has("append")) {
    const orderId = params.get("append");
    const o = w.orders.find((x) => x.id === orderId);
    if (o) {
      cart = {
        ...blankCart(),
        tableId: o.tableId,
        orderType: o.orderType,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        appendOrderId: orderId,
      };
      saveCart();
      Logger.debug("POS", "Applied append-order hash intent", { appendOrderId: orderId, tableId: o.tableId, orderType: o.orderType });
    }
  }
}

function initPOSPage() {
  if (document.body?.dataset.page !== "pos") return;
  Logger.info("POS", "POS page initialized", { hash: location.hash || "(none)" });

  bindSharedShellEvents({
    page: "pos",
    getSession: () => session,
    getSnapshot: () => WorkspaceCoordinator.getSnapshot(),
    getWorkspace: () => WorkspaceCoordinator.getWorkspace(),
    onSignOut: async () => {
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
    },
    onSwitchRestaurant: async (id) => {
      await WorkspaceCoordinator.switchRestaurant(id);
      cart = blankCart();
      saveCart();
      renderPOSPage();
    },
    onShowReceipt: (id) => showReceiptModal(WorkspaceCoordinator.findOrder(id), WorkspaceCoordinator.getWorkspace()),
  });

  let busy = false;
  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    const guarded = ["send-kot", "customize"].includes(a);
    if (guarded && busy) return;
    if (guarded) {
      busy = true;
      el.disabled = true;
    }

    try {
      if (["close", "logout", "toggle-nav", "print", "notifications", "receipt"].includes(a)) return;
      if (a === "category") {
        category = id;
        renderPOSPage();
        return;
      }
      if (a === "browse-menu") {
        document.querySelector(".pos-menu-grid")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (a === "customize") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter", "Cashier"]);
        Logger.debug("POS", "Opening item customize modal", { foodId: id });
        await WorkspaceCoordinator.loadAddons(id);
        const food = WorkspaceCoordinator.getWorkspace().menu.find((x) => x.id === id);
        if (!food?.available) throw new Error("Item unavailable");
        POSView.openCustomizeModal(food);
        return;
      }
      if (a === "clear-cart") {
        if (cart.items.length) confirmAction("Clear Current Order", "Discard the unsent items in this order?", "clear-cart", "");
        return;
      }
      if (a === "confirm-clear-cart") {
        cart = blankCart();
        saveCart();
        Logger.info("POS", "Cleared POS cart");
        closeModal();
        renderPOSPage();
        return;
      }
      if (a === "cart-plus" || a === "cart-minus") {
        const line = cart.items.find((x) => x.id === id);
        if (line) line.quantity += a === "cart-plus" ? 1 : -1;
        cart.items = cart.items.filter((x) => x.quantity > 0);
        saveCart();
        Logger.debug("POS", "Updated cart line quantity", { lineId: id, action: a, itemsCount: cart.items.length });
        renderPOSPage();
        return;
      }
      if (a === "pick-table") {
        cart.tableId = id;
        saveCart();
        Logger.debug("POS", "Selected table for POS order", { tableId: id });
        closeModal();
        renderPOSPage();
        notify("Table selected");
        return;
      }
      if (a === "send-kot") {
        const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;
        if (!rid) {
          Logger.warn("POS", "Cannot place order: Missing restaurantId");
          notify("No active restaurant selected");
          return;
        }
        if (!cart.items?.length) {
          Logger.warn("POS", "Cannot place order: Cart is empty");
          notify("Cannot place order: Cart is empty");
          return;
        }
        if (OrderModel.isDineIn(cart.orderType) && !cart.tableId) {
          Logger.warn("POS", "Please select a table for Dine-In order");
          POSView.openSelectTableModal(WorkspaceCoordinator.getWorkspace().tables);
          return;
        }
        const numericOrderId = cart.appendOrderId || "ORD-" + Math.floor(1000 + Math.random() * 9000);
        Logger.info("POS", "Submitting KOT order", { orderId: numericOrderId, orderType: cart.orderType, tableId: cart.tableId, items: cart.items.length });
        const savedOrderId = await WorkspaceCoordinator.submitOrder({ ...cart, orderId: numericOrderId });
        Logger.success("POS", "Order saved in Firestore with true ID:", savedOrderId);
        cart = blankCart();
        saveCart();
        renderPOSPage();
        POSView.openOrderSentModal(savedOrderId);
        return;
      }
      if (a === "success-orders") { closeModal(); window.location.href = "dashboard.html#orders"; return; }
      if (a === "success-tables") { closeModal(); window.location.href = "dashboard.html#tables"; }
    } catch (err) {
      Logger.error("POS", "Order submission failed", err);
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) {
        busy = false;
        el.disabled = false;
      }
    }
  });

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (form.dataset?.form !== "customize") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const fd = new FormData(form);
    const numVal = (k) => Number(String(fd.get(k) || "").trim());

    try {
      const food = WorkspaceCoordinator.getWorkspace().menu.find((i) => i.id === form.dataset.id);
      if (!food?.available) throw new Error("Item is no longer available");
      const variant = food.variants[numVal("variant")];
      const addons = fd.getAll("addon").map((index) => food.addons[Number(index)]).filter(Boolean);
      const quantity = numVal("quantity");
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
        throw new Error("Quantity must be between 1 and 100");
      }
      cart.items.push({
        id: WorkspaceCoordinator.id("line"),
        foodId: food.id,
        itemId: food.id,
        catalogItemId: food.id,
        categoryId: food.categoryId || "general",
        name: food.name,
        itemName: food.name,
        price: (variant?.price ?? food.price) + addons.reduce((n, a) => n + a.price, 0),
        quantity,
        variant: variant?.name || "",
        addons,
        isVeg: Boolean(food.veg),
        note: String(fd.get("note") || "").trim(),
      });
      saveCart();
      Logger.success("POS", "Added item to POS cart", {
        foodId: food.id,
        name: food.name,
        quantity,
        variant: variant?.name || "",
        addonsCount: addons.length,
        cartItemsCount: cart.items.length,
      });
      closeModal();
      renderPOSPage();
      notify("Item added to order");
    } catch (err) {
      Logger.error("POS", "Failed to add item to cart", err);
      ErrorHandler.setFormError(form, err);
    }
  });

  let timer;
  document.addEventListener("input", (event) => {
    const el = event.target;
    if (el.id === "view-search") {
      query = el.value;
      clearTimeout(timer);
      timer = setTimeout(() => renderPOSPage(), 120);
    }
    if (el.hasAttribute("data-cart-field")) {
      cart[el.name] = el.value;
      saveCart();
    }
  });

  document.addEventListener("change", (event) => {
    const el = event.target;
    if (el.hasAttribute("data-cart-field")) {
      cart[el.name] = el.value;
      if (el.name === "orderType") {
        if (el.value !== "Dine In") cart.tableId = "";
        Logger.debug("POS", "Changed order type", { orderType: el.value, tableId: cart.tableId });
        renderPOSPage();
      }
      saveCart();
    }
  });

  WorkspaceCoordinator.bootstrap(
    (activeSession) => {
      session = activeSession;
      loadCart();
      applyHashIntent();
      Logger.success("POS", "Entered POS screen", {
        uid: activeSession.uid,
        name: activeSession.name,
        role: activeSession.role,
        sourceRole: activeSession.sourceRole,
        restaurantId: WorkspaceCoordinator.getSnapshot().activeRestaurantId,
        cartItemsCount: cart.items.length,
        orderType: cart.orderType,
        tableId: cart.tableId || "(none)",
      });
      renderPOSPage();
    },
    () => {
      if (cart.restaurantId !== WorkspaceCoordinator.getSnapshot().activeRestaurantId) {
        cart = blankCart();
        saveCart();
      }
      if (session) renderPOSPage();
    },
  );
}

initPOSPage();
