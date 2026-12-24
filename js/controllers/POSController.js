/**
 * Waiter Table POS Controller (`/pages/operations/pos.html`)
 * Manages POS cart state, add-on customization, and KOT dispatch via POSView & WorkspaceCoordinator.
 */
import { appUrl } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { POSView } from "../views/POSView.js";
import {
  bindSharedShellEvents,
  closeModal,
  confirmAction,
  formatOrderId,
  getInitialSearchQuery,
  mountWorkspaceShell,
  notify,
  renderWithSearchFocus,
  requireManagerPin,
  showReceiptModal,
  showSubscriptionLockoutModal,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

const DRAFT_STORAGE_KEY = "restroone-draft-v2";
const HELD_STORAGE_KEY = "restroone-held-orders-v1";
const root = document.querySelector("#root");

let session = null;
let category = "All";
let diet = "All";
let query = getInitialSearchQuery();
let cart = { restaurantId: "", items: [], orderType: "Dine In", tableId: "", customerName: "", customerPhone: "", note: "", paymentMethod: "Cash", complimentary: false };

function loadHeldOrders() {
  try {
    const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;
    const all = JSON.parse(localStorage.getItem(HELD_STORAGE_KEY) || "[]");
    return Array.isArray(all) ? all.filter((h) => h.restaurantId === rid) : [];
  } catch {
    return [];
  }
}

function saveAllHeldOrders(list) {
  localStorage.setItem(HELD_STORAGE_KEY, JSON.stringify(list));
}

function linkOccupiedTableIfNeeded(tableId) {
  const w = WorkspaceCoordinator.getWorkspace();
  const active = w.orders.find(
    (o) => o.tableId === tableId && !o.paid && !["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(o.sourceStatus),
  );
  cart.appendOrderId = active ? active.id : "";
  if (active) {
    if (!cart.customerName && active.customerName) cart.customerName = active.customerName;
    if (!cart.customerPhone && active.customerPhone) cart.customerPhone = active.customerPhone;
    notify(`Table has active ${formatOrderId(active)} — items will be appended.`);
  }
}

function blankCart() {
  return {
    restaurantId: WorkspaceCoordinator.getSnapshot().activeRestaurantId,
    items: [],
    orderType: "Dine In",
    tableId: "",
    customerName: "",
    customerPhone: "",
    note: "",
    paymentMethod: "Cash",
    complimentary: false,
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
    const body = POSView.render({ workspace: w, cart, category, diet, query, heldOrders: loadHeldOrders() });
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
      WorkspaceCoordinator.disconnect();
      if (typeof sessionStorage !== "undefined") sessionStorage.clear();
      localStorage.removeItem("restroone_staff_permissions");
      await AuthRepository.signOut();
    },
    onSwitchRestaurant: async (id) => {
      await WorkspaceCoordinator.switchRestaurant(id);
      cart = blankCart();
      saveCart();
      renderPOSPage();
      if (!["Owner", "Manager", "Admin"].includes(activeSession.role) && WorkspaceCoordinator.isSubscriptionExpired()) {
        showSubscriptionLockoutModal(activeSession);
      }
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
        document.querySelector(".pos-menu-dropdown")?.classList.remove("open");
        renderPOSPage();
        return;
      }
      if (a === "pos-diet") {
        diet = id;
        renderPOSPage();
        return;
      }
      if (["customize", "clear-cart", "confirm-clear-cart", "cart-plus", "cart-minus", "pick-table", "send-kot"].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }
      if (a === "set-order-type") {
        cart.orderType = id;
        if (id !== "Dine In") {
          cart.tableId = "";
          cart.appendOrderId = "";
        }
        saveCart();
        renderPOSPage();
        return;
      }
      if (a === "toggle-menu") {
        const menu = document.querySelector(".pos-menu-dropdown");
        const isOpen = menu?.classList.toggle("open");
        el.setAttribute("aria-expanded", isOpen ? "true" : "false");
        return;
      }
      if (a === "open-table-picker") {
        POSView.openSelectTableModal(WorkspaceCoordinator.getWorkspace().tables, cart.tableId);
        return;
      }
      if (a === "filter-table-floor") {
        const dialog = el.closest("dialog");
        if (!dialog) return;
        dialog.querySelectorAll(".pos-floor-chip").forEach((chip) => {
          chip.classList.toggle("active", chip.dataset.id === id);
        });
        dialog.querySelectorAll(".pos-table-card").forEach((card) => {
          const match = id === "All" || card.dataset.floor === id;
          card.hidden = !match;
        });
        return;
      }
      if (a === "browse-menu") {
        document.querySelector(".pos-catalog-column")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (a === "jump-to-cart") {
        document.querySelector(".bill-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (a === "payment-method") {
        cart.paymentMethod = id;
        saveCart();
        renderPOSPage();
        return;
      }
      if (a === "hold-order") {
        if (!cart.items.length) return;
        const allHeld = JSON.parse(localStorage.getItem(HELD_STORAGE_KEY) || "[]");
        const heldEntry = { ...cart, heldId: WorkspaceCoordinator.id("hold"), heldAt: Date.now() };
        saveAllHeldOrders([heldEntry, ...(Array.isArray(allHeld) ? allHeld : [])]);
        cart = blankCart();
        saveCart();
        renderPOSPage();
        notify("Order put on hold");
        return;
      }
      if (a === "view-held") {
        POSView.openHeldOrdersModal(loadHeldOrders(), WorkspaceCoordinator.getWorkspace());
        return;
      }
      if (a === "resume-held") {
        const allHeld = JSON.parse(localStorage.getItem(HELD_STORAGE_KEY) || "[]");
        const match = (Array.isArray(allHeld) ? allHeld : []).find((h) => h.heldId === id);
        if (match) {
          const { heldId: _hid, heldAt: _hat, ...restored } = match;
          cart = restored;
          saveAllHeldOrders(allHeld.filter((h) => h.heldId !== id));
          saveCart();
          closeModal();
          renderPOSPage();
          notify("Held order resumed");
        }
        return;
      }
      if (a === "discard-held") {
        const allHeld = JSON.parse(localStorage.getItem(HELD_STORAGE_KEY) || "[]");
        saveAllHeldOrders((Array.isArray(allHeld) ? allHeld : []).filter((h) => h.heldId !== id));
        POSView.openHeldOrdersModal(loadHeldOrders(), WorkspaceCoordinator.getWorkspace());
        renderPOSPage();
        notify("Held order discarded");
        return;
      }
      if (a === "save-order") {
        saveCart();
        notify("Order draft saved");
        return;
      }
      if (a === "save-print") {
        if (!cart.items.length) return;
        saveCart();
        POSView.openDraftPrintModal(cart, WorkspaceCoordinator.getWorkspace());
        return;
      }
      if (a === "cart-note") {
        const line = cart.items.find((x) => x.id === id);
        if (line) POSView.openItemNoteModal(line);
        return;
      }
      if (a === "customize") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter", "Cashier"]);
        Logger.debug("POS", "Opening item customize modal", { foodId: id });
        await WorkspaceCoordinator.loadAddons(id);
        const food = WorkspaceCoordinator.getWorkspace().menu.find((x) => x.id === id);
        if (!food?.available) throw new Error("Item unavailable");
        if (!food.variants?.length && !food.addons?.length) {
          const existing = cart.items.find(
            (x) => x.foodId === food.id && !x.variant && !(x.addons || []).length && !x.note,
          );
          if (existing) {
            existing.quantity += 1;
          } else {
            cart.items.push({
              id: WorkspaceCoordinator.id("line"),
              foodId: food.id,
              itemId: food.id,
              catalogItemId: food.id,
              categoryId: food.categoryId || "general",
              name: food.name,
              itemName: food.name,
              price: Number(food.price),
              quantity: 1,
              variant: "",
              addons: [],
              isVeg: Boolean(food.veg),
              note: "",
            });
          }
          saveCart();
          renderPOSPage();
          notify(`${food.name} added`);
          return;
        }
        POSView.openCustomizeModal(food);
        return;
      }
      if (a === "clear-cart") {
        if (cart.items.length) confirmAction("Clear Current Order", "Discard the unsent items in this order?", "clear-cart", "");
        return;
      }
      if (a === "confirm-clear-cart") {
        if (cart.appendOrderId) {
          const verified = await requireManagerPin(WorkspaceCoordinator.getWorkspace().settings, "Cancel Appended Order Draft");
          if (!verified) {
            notify("Manager PIN verification cancelled");
            return;
          }
        }
        cart = blankCart();
        saveCart();
        Logger.info("POS", "Cleared POS cart");
        closeModal();
        renderPOSPage();
        return;
      }
      if (a === "cart-delete") {
        if (cart.appendOrderId) {
          const verified = await requireManagerPin(WorkspaceCoordinator.getWorkspace().settings, "Void Cart Item");
          if (!verified) {
            notify("Manager PIN verification cancelled");
            return;
          }
        }
        cart.items = cart.items.filter((x) => x.id !== id);
        saveCart();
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
        if (id) {
          linkOccupiedTableIfNeeded(id);
        } else {
          cart.appendOrderId = "";
        }
        saveCart();
        Logger.debug("POS", "Selected table for POS order", { tableId: id || "(cleared)" });
        closeModal();
        renderPOSPage();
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
          POSView.openSelectTableModal(
            WorkspaceCoordinator.getWorkspace().tables,
            cart.tableId,
            "Select a dining table before sending this KOT to the kitchen.",
          );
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
      if (a === "success-orders") { closeModal(); window.location.href = appUrl("pages/admin/dashboard.html#orders"); return; }
      if (a === "success-tables") { closeModal(); window.location.href = appUrl("pages/admin/dashboard.html#tables"); }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        showSubscriptionLockoutModal(session);
        return;
      }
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
    if (form.dataset?.form === "cart-note") {
      event.preventDefault();
      const line = cart.items.find((x) => x.id === form.dataset.id);
      if (line) {
        line.note = String(new FormData(form).get("note") || "").trim();
        saveCart();
        closeModal();
        renderPOSPage();
        notify("Item note updated");
      }
      return;
    }
    if (form.dataset?.form !== "customize") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const fd = new FormData(form);
    const numVal = (k) => Number(String(fd.get(k) || "").trim());

    try {
      WorkspaceCoordinator.assertActiveSubscription();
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
      if (isSubscriptionExpiredError(err)) {
        closeModal();
        showSubscriptionLockoutModal(session);
        return;
      }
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
      cart[el.name] = el.type === "checkbox" ? el.checked : el.value;
      saveCart();
    }
  });

  document.addEventListener("change", (event) => {
    const el = event.target;
    if (el.hasAttribute("data-cart-field")) {
      cart[el.name] = el.type === "checkbox" ? el.checked : el.value;
      if (el.name === "orderType") {
        if (el.value !== "Dine In") {
          cart.tableId = "";
          cart.appendOrderId = "";
        }
        Logger.debug("POS", "Changed order type", { orderType: el.value, tableId: cart.tableId });
        renderPOSPage();
      } else if (el.name === "tableId") {
        linkOccupiedTableIfNeeded(el.value);
        renderPOSPage();
      } else if (el.name === "complimentary") {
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
      if (!["Owner", "Manager", "Admin"].includes(activeSession.role) && WorkspaceCoordinator.isSubscriptionExpired()) {
        showSubscriptionLockoutModal(activeSession);
      }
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
