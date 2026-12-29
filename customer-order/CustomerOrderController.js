/**
 * Public Customer QR Ordering Controller (`customer-order.html`)
 * Reads table QR URL parameters, loads live menu, manages cart, submits orders, and tracks live status.
 */
import { appUrl } from "../js/config/appPaths.js";
import { OrderModel } from "../js/models/OrderModel.js";
import { ErrorHandler } from "../js/utils/ErrorHandler.js";
import { Logger } from "../js/utils/Logger.js";
import { closeModal, formatOrderId, notify, setFormBusy } from "../js/views/UIHelper.js";
import {
  resolveCategoryAtScroll,
  scrollToCategorySection,
  syncActiveCategoryTab,
} from "./CustomerOrderHelper.js";
import { CustomerOrderRepository } from "./CustomerOrderRepository.js";
import { CustomerOrderView } from "./CustomerOrderView.js";

const genLineId = () => `qr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

async function initCustomerOrderPage() {
  if (document.body?.dataset.page !== "customer-order") return;

  await CustomerOrderRepository.ensureGuestSession();

  const ACTIVE_QR_SESSION_KEY = "restroone_qr_active_context";
  const params = new URLSearchParams(window.location.search);
  const urlRestaurantId = String(params.get("restaurantId") || "").trim();

  let savedQrContext = null;
  if (!urlRestaurantId) {
    try {
      savedQrContext = JSON.parse(sessionStorage.getItem(ACTIVE_QR_SESSION_KEY) || "null");
    } catch {
      savedQrContext = null;
    }
  }

  const restaurantId = urlRestaurantId || String(savedQrContext?.restaurantId || "").trim();
  const floorId = urlRestaurantId
    ? String(params.get("floorId") || "default_floor").trim() || "default_floor"
    : String(savedQrContext?.floorId || "default_floor").trim() || "default_floor";
  const tableId = urlRestaurantId
    ? String(params.get("tableId") || "counter").trim() || "counter"
    : String(savedQrContext?.tableId || "counter").trim() || "counter";
  const tableName = urlRestaurantId
    ? String(params.get("tableName") || (tableId === "counter" ? "Counter" : `Table ${tableId}`)).trim()
    : String(savedQrContext?.tableName || (tableId === "counter" ? "Counter" : `Table ${tableId}`)).trim();
  const paramFloorName = urlRestaurantId
    ? String(params.get("floorName") || "").trim()
    : String(savedQrContext?.floorName || "").trim();

  if (!restaurantId) {
    CustomerOrderView.renderError(
      "Invalid Table QR Code",
      "This QR link is missing a restaurant identifier. Please scan the table QR code again or ask staff for assistance.",
    );
    return;
  }

  if (urlRestaurantId) {
    try {
      sessionStorage.setItem(
        ACTIVE_QR_SESSION_KEY,
        JSON.stringify({ restaurantId, floorId, tableId, tableName, floorName: paramFloorName }),
      );
    } catch {
      /* ignore storage errors */
    }
    if (window.location.search && window.history?.replaceState) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }

  Logger.info("CustomerOrder", "QR ordering page initialized", { restaurantId, floorId, tableId, tableName });

  // Scope cart, guest identity, and active order tracking per restaurant + table
  // so scanning a different table QR never mixes items or customer details.
  const CART_KEY = `restroone_qr_cart_${restaurantId}_${tableId}`;
  const TRACK_KEY = `restroone_qr_track_${restaurantId}_${tableId}`;
  const GUEST_KEY = `restroone_qr_guest_${restaurantId}_${tableId}`;

  let context = {
    restaurantId,
    restaurantName: "MultiRestro",
    logoUrl: appUrl("assets/images/app_logo.jpeg"),
    floorName: paramFloorName,
    settings: {},
  };
  let categories = [];
  let menu = [];
  let activeCategory = "All";
  let dietFilter = "all";
  let query = "";
  let guest = { name: "", mobile: "" };
  let cart = { items: [], customerName: "", customerMobile: "", specialNotes: "" };
  let trackedOrder = null;
  let stopMenuWatch = () => {};
  let stopOrderWatch = () => {};

  const getTableBadge = () => {
    const floorLabel = context.floorName || paramFloorName;
    return floorLabel ? `${tableName} • ${floorLabel}` : tableName;
  };

  const hasGuestInfo = () =>
    context.settings?.qrRequireGuestInfo === false ||
    (String(guest.name || "").trim().length >= 2 && /^\d{10}$/.test(String(guest.mobile || "").trim()));

  const loadGuest = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(GUEST_KEY));
      if (saved && typeof saved === "object") {
        guest = { name: String(saved.name || ""), mobile: String(saved.mobile || "") };
      }
    } catch {
      /* ignore */
    }
  };

  const saveGuest = () => {
    try {
      localStorage.setItem(GUEST_KEY, JSON.stringify(guest));
    } catch {
      /* ignore */
    }
  };

  const loadCart = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(CART_KEY));
      if (saved && Array.isArray(saved.items)) {
        cart = saved;
      }
    } catch {
      /* ignore */
    }
  };

  const saveCart = () => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
    } catch {
      /* ignore */
    }
  };

  const render = () => {
    CustomerOrderView.render({
      context,
      tableLabel: tableName,
      floorLabel: context.floorName || paramFloorName,
      guest,
      categories,
      menu,
      activeCategory,
      dietFilter,
      query,
      cart,
      trackedOrder,
    });
  };

  const startOrderTracking = (docPath, initialOrder) => {
    stopOrderWatch();
    trackedOrder = { ...initialOrder, docPath: docPath || initialOrder?.docPath || "" };
    try {
      localStorage.setItem(TRACK_KEY, JSON.stringify({ docPath: trackedOrder.docPath, order: trackedOrder }));
    } catch {
      /* ignore */
    }
    if (docPath) {
      stopOrderWatch = CustomerOrderRepository.watchOrderStatus(
        docPath,
        (updated) => {
          trackedOrder = { ...trackedOrder, ...updated };
          render();
          if (document.querySelector("#modal")?.open && document.querySelector(".qr-status-steps")) {
            CustomerOrderView.openTrackingModal(trackedOrder);
          }
        },
        (err) => Logger.warn("CustomerOrder", "Order status watch error", err),
      );
    }
  };

  loadGuest();
  loadCart();
  if (hasGuestInfo()) {
    cart.customerName = cart.customerName || guest.name;
    cart.customerMobile = cart.customerMobile || guest.mobile;
  }
  try {
    const savedTrack = JSON.parse(localStorage.getItem(TRACK_KEY));
    if (savedTrack?.docPath && savedTrack?.order) {
      startOrderTracking(savedTrack.docPath, savedTrack.order);
    }
  } catch {
    /* ignore */
  }

  CustomerOrderRepository.fetchRestaurantContext(restaurantId, floorId)
    .then((resCtx) => {
      context = { ...resCtx, floorName: paramFloorName || resCtx.floorName };
      render();
      // Prompt for guest name + 10-digit mobile before ordering so kitchen/billing
      // always receive verified table customer details without requiring a login.
      if (!hasGuestInfo()) {
        CustomerOrderView.openGuestInfoModal(context, getTableBadge(), guest);
      }
      stopMenuWatch = CustomerOrderRepository.watchAvailableMenu(
        restaurantId,
        {
          onCategories: (records) => {
            categories = records.map((c) => c.name);
            render();
          },
          onMenu: (items) => {
            menu = items;
            render();
          },
        },
        (err) => {
          Logger.error("CustomerOrder", "Menu watch error", err);
          notify(ErrorHandler.format(err));
        },
      );
    })
    .catch((err) => {
      Logger.error("CustomerOrder", "Failed to load restaurant QR menu", err);
      CustomerOrderView.renderError("Menu Unavailable", ErrorHandler.format(err));
    });

  const adjustLineQty = (lineId, delta, refreshCartModal = false) => {
    const line = cart.items.find((x) => x.lineId === lineId);
    if (!line) return;
    line.quantity = Number(line.quantity || 0) + delta;
    cart.items = cart.items.filter((x) => x.quantity > 0);
    saveCart();
    render();
    if (refreshCartModal) {
      if (cart.items.length) {
        CustomerOrderView.openCartModal(cart, context.settings, tableName);
      } else {
        closeModal();
      }
    }
  };

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    const id = el.dataset.id || "";

    if (action === "close") {
      closeModal();
      return;
    }
    if (action === "qr-category") {
      activeCategory = id || "All";
      syncActiveCategoryTab(activeCategory);
      scrollToCategorySection(activeCategory);
      return;
    }
    if (action === "qr-diet") {
      dietFilter = id || "all";
      activeCategory = "All";
      render();
      return;
    }
    if (action === "qr-add-item") {
      if (context.settings?.isOpen === false || context.settings?.qrOrderingEnabled === false) {
        notify(
          context.settings?.qrOrderingEnabled === false
            ? "QR self-ordering is currently paused. Please order with our table staff."
            : "This restaurant is currently closed for ordering.",
        );
        return;
      }
      if (!hasGuestInfo()) {
        CustomerOrderView.openGuestInfoModal(context, getTableBadge(), guest);
        notify("Enter your name and mobile number first");
        return;
      }
      const item = menu.find((m) => m.id === id);
      if (!item) return;
      let addons = item.addons || [];
      if (item.cloudPath) {
        try {
          addons = await CustomerOrderRepository.loadAddons(item.cloudPath);
          item.addons = addons;
        } catch {
          /* non-fatal if addons fail */
        }
      }
      if (item.variants?.length || addons.length) {
        CustomerOrderView.openCustomizeModal(item);
        return;
      }
      const existing = cart.items.find((c) => c.itemId === item.id && !c.variant && !c.itemNote);
      if (existing) {
        existing.quantity += 1;
      } else {
        cart.items.push({
          lineId: genLineId(),
          itemId: item.id,
          catalogItemId: item.id,
          categoryId: item.categoryId || "general",
          itemName: item.name,
          price: Number(item.price),
          quantity: 1,
          variant: "",
          itemNote: "",
          isVeg: Boolean(item.veg),
        });
      }
      saveCart();
      render();
      notify(`${item.name} added`);
      return;
    }
    if (action === "qr-line-plus") {
      if (!hasGuestInfo()) {
        CustomerOrderView.openGuestInfoModal(context, getTableBadge(), guest);
        return;
      }
      adjustLineQty(id, 1, false);
      return;
    }
    if (action === "qr-line-minus") {
      adjustLineQty(id, -1, false);
      return;
    }
    if (action === "qr-cart-plus") {
      adjustLineQty(id, 1, true);
      return;
    }
    if (action === "qr-cart-minus") {
      adjustLineQty(id, -1, true);
      return;
    }
    if (action === "qr-open-cart") {
      if (!hasGuestInfo()) {
        CustomerOrderView.openGuestInfoModal(context, getTableBadge(), guest);
        notify("Enter your name and mobile number first");
        return;
      }
      if (!cart.items.length) return;
      CustomerOrderView.openCartModal(cart, context.settings, tableName);
      return;
    }
    if (action === "qr-track-order" && trackedOrder) {
      CustomerOrderView.openTrackingModal(trackedOrder);
      return;
    }
    if (action === "qr-request-bill" && trackedOrder) {
      const status = String(trackedOrder.status || "").toUpperCase();
      if (["BILLING", "PAID", "COMPLETED"].includes(status) || trackedOrder.paid || trackedOrder.billRequested) {
        return;
      }
      el.disabled = true;
      try {
        const orderId = formatOrderId(trackedOrder);
        await CustomerOrderRepository.requestBillNotification({
          restaurantId,
          tableId,
          tableName,
          orderId,
          orderDocPath: trackedOrder.cloudPath || trackedOrder.docPath || "",
        });
        trackedOrder = { ...trackedOrder, billRequested: true };
        render();
        if (document.querySelector("#modal")?.open && document.querySelector(".qr-status-steps")) {
          CustomerOrderView.openTrackingModal(trackedOrder);
        }
        notify("Bill requested! Staff will bring your bill shortly.");
      } catch (err) {
        el.disabled = false;
        Logger.error("CustomerOrder", "Failed to send bill request", err);
        notify(ErrorHandler.format(err));
      }
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!["qr-guest-info", "qr-customize", "qr-checkout"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();

    if (action === "qr-guest-info") {
      const name = val("customerName");
      const mobile = val("customerMobile");
      if (name.length < 2) {
        ErrorHandler.setFormError(form, new Error("Please enter your name"));
        return;
      }
      if (!/^\d{10}$/.test(mobile)) {
        ErrorHandler.setFormError(form, new Error("Please enter a valid 10-digit mobile number"));
        return;
      }
      guest = { name, mobile };
      cart.customerName = name;
      cart.customerMobile = mobile;
      saveGuest();
      saveCart();
      closeModal();
      render();
      notify(`Welcome, ${name}! You can now place your order.`);
      return;
    }

    if (action === "qr-customize") {
      const item = menu.find((m) => m.id === form.dataset.id);
      if (!item) return;
      const qty = Number(val("quantity"));
      if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
        ErrorHandler.setFormError(form, new Error("Quantity must be between 1 and 50"));
        return;
      }
      const variantIdx = val("variant");
      const variant = item.variants?.[Number(variantIdx)];
      const addons = fd.getAll("addon").map((idx) => item.addons?.[Number(idx)]).filter(Boolean);
      const addonSum = addons.reduce((sum, a) => sum + Number(a.price || 0), 0);
      const addonLabel = addons.map((a) => a.name).join(", ");
      const itemNote = [addonLabel ? `Add-ons: ${addonLabel}` : "", val("itemNote")].filter(Boolean).join(" · ");
      cart.items.push({
        lineId: genLineId(),
        itemId: item.id,
        catalogItemId: item.id,
        categoryId: item.categoryId || "general",
        itemName: item.name,
        price: Number(variant?.price ?? item.price) + addonSum,
        quantity: qty,
        variant: variant?.name || "",
        addons,
        itemNote,
        isVeg: Boolean(item.veg),
      });
      saveCart();
      closeModal();
      render();
      notify(`${item.name} added`);
      return;
    }

    if (action === "qr-checkout") {
      if (context.settings?.isOpen === false || context.settings?.qrOrderingEnabled === false) {
        ErrorHandler.setFormError(
          form,
          new Error(
            context.settings?.qrOrderingEnabled === false
              ? "QR self-ordering is currently disabled by the restaurant."
              : "This outlet is currently closed and not accepting orders.",
          ),
        );
        return;
      }
      if (!cart.items.length) {
        ErrorHandler.setFormError(form, new Error("Your cart is empty"));
        return;
      }
      setFormBusy(form, true);
      try {
        const customerName = val("customerName") || "Table Guest";
        const customerMobile = val("customerMobile");
        const specialNotes = val("specialNotes");
        cart.customerName = val("customerName");
        cart.customerMobile = customerMobile;
        cart.specialNotes = specialNotes;

        const totals = OrderModel.calculateTotals(
          { orderType: "Dine In", items: cart.items, discount: 0 },
          context.settings,
        );
        const generatedOrderId = "ORD-" + Math.floor(1000 + Math.random() * 9000);

        const payload = {
          restaurantId,
          floorId,
          tableId,
          order: {
            orderId: generatedOrderId,
            orderType: "DINE_IN",
            tableName: tableName || "Table Order",
            // Identify unauthenticated QR orders distinctly from staff-entered KOTs
            waiterId: "qr_guest",
            waiterName: "QR Guest Order",
            customerName,
            customerMobile,
            specialNotes,
            items: cart.items.map((i) => ({
              itemId: i.itemId,
              // Backend settleRestaurantOrder validates items against menu_categories/{categoryId}/menu_food_items/{catalogItemId}
              catalogItemId: i.catalogItemId || i.itemId,
              categoryId: i.categoryId || "general",
              itemName: i.itemName,
              variantName: i.variant || "",
              price: Number(i.price),
              quantity: Number(i.quantity),
              rowTotal: OrderModel.calculateRowTotal(i.price, i.quantity),
              itemNote: i.itemNote || "",
              isVeg: Boolean(i.isVeg),
              itemStatus: "PENDING",
              orderedQuantity: 0,
              readyQuantity: 0,
              lineId: i.lineId,
            })),
            subtotal: Number(totals.subtotal),
            tax: Number(totals.tax),
            serviceChargeAmount: Number(totals.serviceCharge),
            grandTotal: Number(totals.grandTotal),
          },
        };

        const response = await CustomerOrderRepository.submitQrOrder(payload);
        const docPath =
          response?.docPath ||
          response?.orderPath ||
          (response?.orderDocId
            ? floorId && tableId && tableId !== "counter"
              ? `restaurants/${restaurantId}/res_floors/${floorId}/floor_tables/${tableId}/active_orders/${response.orderDocId}`
              : `restaurants/${restaurantId}/active_orders/${response.orderDocId}`
            : "");

        const initialTracked = {
          id: response?.orderId || generatedOrderId,
          orderId: response?.orderId || generatedOrderId,
          cloudId: response?.orderDocId || "",
          status: "PENDING",
          items: payload.order.items.map((i) => ({ ...i, name: i.itemName })),
        };

        // Keep verified guest name/mobile pre-filled if they order additional rounds
        cart = {
          items: [],
          customerName: guest.name || customerName,
          customerMobile: guest.mobile || customerMobile,
          specialNotes: "",
        };
        saveCart();
        startOrderTracking(docPath, initialTracked);
        render();
        CustomerOrderView.openTrackingModal(trackedOrder);
        notify(`Order ${formatOrderId(trackedOrder)} sent to kitchen!`);
      } catch (err) {
        Logger.error("CustomerOrder", "QR order checkout failed", err);
        ErrorHandler.setFormError(form, err);
      } finally {
        setFormBusy(form, false);
      }
    }
  });

  let searchTimer;
  document.addEventListener("input", (event) => {
    const el = event.target;
    if (el.id === "qr-search") {
      query = el.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => render(), 120);
      return;
    }
    if (el.name === "customerMobile" && el.closest('[data-form="qr-guest-info"], [data-form="qr-checkout"]')) {
      const digitsOnly = el.value.replace(/\D/g, "").slice(0, 10);
      if (el.value !== digitsOnly) el.value = digitsOnly;
    }
  });

  // Scroll-spy updates only the active tab class (via rAF) instead of re-rendering
  // the full menu DOM so mobile scrolling stays smooth.
  let scrollTicking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (scrollTicking) return;
      scrollTicking = true;
      requestAnimationFrame(() => {
        scrollTicking = false;
        const currentCat = resolveCategoryAtScroll(220);
        if (currentCat && currentCat !== activeCategory) {
          activeCategory = currentCat;
          syncActiveCategoryTab(activeCategory);
        }
      });
    },
    { passive: true },
  );

  window.addEventListener("pagehide", () => {
    stopMenuWatch();
    stopOrderWatch();
  });
}

initCustomerOrderPage();
