/**
 * Cashier Settlement & Receipt Controller (`/pages/operations/billing.html`)
 * Orchestrates bill adjustments, order settlement, and receipt printing via BillingView & WorkspaceCoordinator.
 */
import { appUrl } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { BillingView } from "../views/BillingView.js";
import {
  bindSharedShellEvents,
  closeModal,
  confirmAction,
  fmt,
  getInitialSearchQuery,
  notify,
  requireManagerPin,
  showOrderDetailModal,
  showReceiptModal,
  showSubscriptionLockoutModal,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let filter = "Active Bills";
let query = getInitialSearchQuery();

function openSettlementForOrder(id) {
  WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
  const w = WorkspaceCoordinator.getWorkspace();
  const o = WorkspaceCoordinator.findOrder(id);
  Logger.debug("Billing", "Opening order settlement/receipt", { orderId: id, paid: Boolean(o.paid), status: o.status });
  if (o.paid) {
    showReceiptModal(o, w);
    return;
  }
  BillingView.openSettlementModal(o, w);
}

function renderBillingPage() {
  if (!session) return;
  BillingView.render({
    session,
    snapshot: WorkspaceCoordinator.getSnapshot(),
    workspace: WorkspaceCoordinator.getWorkspace(),
    allowedViews: ROLE_VIEWS[session.role],
    filter,
    query,
  });
}

function initBillingPage() {
  if (document.body?.dataset.page !== "billing") return;
  Logger.info("Billing", "Billing page initialized", { hash: location.hash || "(none)" });

  bindSharedShellEvents({
    page: "billing",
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
      renderBillingPage();
      if (!["Owner", "Manager", "Admin"].includes(activeSession.role) && WorkspaceCoordinator.isSubscriptionExpired()) {
        showSubscriptionLockoutModal(activeSession);
        return;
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
    if (["close", "logout", "toggle-nav", "print", "notifications", "receipt"].includes(a)) return;

    const guarded = ["request-bill", "handover", "confirm-cancel-order"].includes(a);
    if (guarded && busy) return;
    if (guarded) {
      busy = true;
      el.disabled = true;
    }

    try {
      if (a === "filter") {
        filter = id;
        Logger.debug("Billing", "Changed billing filter", { filter });
        renderBillingPage();
      if (!["Owner", "Manager", "Admin"].includes(activeSession.role) && WorkspaceCoordinator.isSubscriptionExpired()) {
        showSubscriptionLockoutModal(activeSession);
        return;
      }
        return;
      }
      if (a === "new-order") {
        window.location.href = appUrl("pages/operations/pos.html");
        return;
      }
      if (a === "settle") {
        openSettlementForOrder(id);
        return;
      }
      if (a === "order-detail") {
        Logger.debug("Billing", "Opening order detail modal", { orderId: id });
        showOrderDetailModal(WorkspaceCoordinator.findOrder(id), WorkspaceCoordinator.getWorkspace(), session);
        return;
      }
      if (["settle", "append-order", "request-bill", "handover", "cancel-order", "confirm-cancel-order"].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }
      if (a === "append-order") {
        Logger.info("Billing", "Navigating to append items in POS", { orderId: id });
        window.location.href = appUrl(`pages/operations/pos.html#append=${encodeURIComponent(id)}`);
        return;
      }
      if (a === "request-bill") {
        Logger.info("Billing", "Requesting bill", { orderId: id });
        await WorkspaceCoordinator.transitionOrder(id, "BILLING");
        Logger.success("Billing", "Bill requested", { orderId: id });
        closeModal();
        notify("Bill requested");
        return;
      }
      if (a === "handover") {
        Logger.info("Billing", "Marking counter order handed over", { orderId: id });
        await WorkspaceCoordinator.markPickup(id);
        Logger.success("Billing", "Counter order handed over", { orderId: id });
        notify("Counter order handed over");
        return;
      }
      if (a === "cancel-order") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier"]);
        confirmAction(
          "Cancel Order",
          "Cancel this unpaid order and free its table? Use this to clear invalid or obsolete orders.",
          "cancel-order",
          id,
        );
        return;
      }
      if (a === "confirm-cancel-order") {
        const w = WorkspaceCoordinator.getWorkspace();
        const verified = await requireManagerPin(w.settings, "Cancel Active Order");
        if (!verified) {
          notify("Manager PIN verification cancelled");
          return;
        }
        Logger.info("Billing", "Cancelling unpaid order", { orderId: id });
        await WorkspaceCoordinator.transitionOrder(id, "CANCELLED", "Cancelled from billing");
        Logger.success("Billing", "Order cancelled", { orderId: id });
        closeModal();
        notify("Order cancelled");
      }
      if (a === "void-item") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Cashier", "Waiter"]);
        const [orderId, lineId, itemIdx] = JSON.parse(id);
        const w = WorkspaceCoordinator.getWorkspace();
        const verified = await requireManagerPin(w.settings, "Void Order Item");
        if (!verified) {
          notify("Manager PIN verification cancelled");
          return;
        }
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, "VOIDED", "Voided by staff");
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        notify("Item voided");
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        showSubscriptionLockoutModal(session);
        return;
      }
      Logger.error("Billing", "Billing click action failed", err);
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
    if (!["adjust-bill", "settle"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    const numVal = (k) => Number(val(k));
    const orderId = form.dataset.id;

    try {
      WorkspaceCoordinator.assertActiveSubscription();
      if (action === "adjust-bill") {
        const discount = numVal("discount");
        const waiveService = fd.has("waiveService");
        const w = WorkspaceCoordinator.getWorkspace();
        if (discount > 0) {
          const verified = await requireManagerPin(w.settings, `Apply ₹${discount.toFixed(2)} Discount`);
          if (!verified) {
            notify("Manager PIN verification cancelled");
            openSettlementForOrder(orderId);
            return;
          }
        }
        Logger.info("Billing", "Adjusting bill", { orderId, discount, waiveService });
        await WorkspaceCoordinator.adjustBill(orderId, discount, waiveService);
        Logger.success("Billing", "Bill adjusted", { orderId, discount, waiveService });
        openSettlementForOrder(orderId);
      } else if (action === "settle") {
        const method = val("method");
        if (method !== "Cash" && !fd.has("paymentConfirmed")) {
          throw new Error("Confirm that the external payment was received before recording this settlement");
        }
        Logger.info("Billing", "Settling order", { orderId, method });
        await WorkspaceCoordinator.settleBill(orderId, method, numVal("received"));
        Logger.success("Billing", "Bill settled & archived", { orderId, method });
        showReceiptModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), { settledJustNow: true });
        notify("Bill settled");
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        closeModal();
        showSubscriptionLockoutModal(session);
        return;
      }
      Logger.error("Billing", "Billing action failed", err);
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  let timer;
  document.addEventListener("input", (event) => {
    const el = event.target;
    if (el.id === "view-search") {
      query = el.value;
      clearTimeout(timer);
      timer = setTimeout(() => renderBillingPage(), 120);
    }
    if (el.name === "received") {
      const form = el.closest("form");
      if (form?.dataset.form === "settle") {
        const w = WorkspaceCoordinator.getWorkspace();
        const o = w.orders.find((x) => x.id === form.dataset.id);
        const changeEl = document.querySelector("#cash-change");
        if (o && changeEl) {
          changeEl.textContent = fmt(Math.max(0, Number(el.value) - OrderModel.calculateTotals(o, w.settings).grandTotal));
        }
      }
    }
  });

  document.addEventListener("change", (event) => {
    const el = event.target;
    if (el.name === "method") {
      const form = el.closest("form");
      const isCash = el.value === "Cash";
      const received = form?.querySelector('[name="received"]');
      if (received) received.disabled = !isCash;
      form?.querySelector("#cash-fields-wrap")?.classList.toggle("hidden", !isCash);
      form?.querySelector("#external-verify-wrap")?.classList.toggle("hidden", isCash);
      form?.querySelector("#upi-qr-wrap")?.classList.toggle("hidden", el.value !== "UPI");
      const changeEl = document.querySelector("#cash-change");
      if (changeEl) changeEl.textContent = fmt(0);
    }
  });

  WorkspaceCoordinator.bootstrap(
    (activeSession) => {
      session = activeSession;
      Logger.success("Billing", "Entered Billing screen", {
        uid: activeSession.uid,
        name: activeSession.name,
        role: activeSession.role,
        sourceRole: activeSession.sourceRole,
        restaurantId: WorkspaceCoordinator.getSnapshot().activeRestaurantId,
        ordersCount: WorkspaceCoordinator.getWorkspace().orders.length,
      });
      renderBillingPage();
      if (!["Owner", "Manager", "Admin"].includes(activeSession.role) && WorkspaceCoordinator.isSubscriptionExpired()) {
        showSubscriptionLockoutModal(activeSession);
        return;
      }
      const targetId = decodeURIComponent(location.hash.slice(1) || "");
      if (targetId && WorkspaceCoordinator.getWorkspace().orders.some((o) => o.id === targetId)) {
        try {
          openSettlementForOrder(targetId);
        } catch {
          /* ignore */
        }
      }
    },
    () => {
      if (session) renderBillingPage();
    },
  );
}

initBillingPage();
