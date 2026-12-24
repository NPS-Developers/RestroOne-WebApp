/**
 * Kitchen Display System (KDS) Controller (`/pages/operations/kds.html`)
 * Orchestrates live incoming KOTs, status transitions, and item progress via KDSView & WorkspaceCoordinator.
 */
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { KDSView } from "../views/KDSView.js";
import { bindSharedShellEvents, closeModal, getInitialSearchQuery, notify, showOrderDetailModal, showReceiptModal, showSubscriptionLockoutModal } from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let filter = "All";
let typeFilter = "All";
let query = getInitialSearchQuery();

function renderKDSPage() {
  if (!session) return;
  try {
    const snapshot = WorkspaceCoordinator.getSnapshot();
    const workspace = WorkspaceCoordinator.getWorkspace();
    Logger.debug("KDS", "Rendering KDS view", {
      filter,
      typeFilter,
      activeRestaurantId: snapshot.activeRestaurantId,
      orders: workspace.orders.length,
      tables: workspace.tables.length,
    });
    KDSView.render({
      session,
      snapshot,
      workspace,
      allowedViews: ROLE_VIEWS[session.role],
      filter,
      typeFilter,
      query,
    });
  } catch (err) {
    Logger.error("KDS", "Failed to render KDS view", err);
  }
}

function initKDSPage() {
  if (document.body?.dataset.page !== "kds") return;
  Logger.info("KDS", "KDS page initialized");

  bindSharedShellEvents({
    page: "kds",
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
      renderKDSPage();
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
    if (["close", "logout", "toggle-nav", "print", "notifications", "receipt"].includes(a)) return;

    const guarded = ["transition", "item-progress"].includes(a);
    if (guarded && busy) return;
    if (guarded) {
      busy = true;
      el.disabled = true;
    }

    try {
      if (a === "filter") {
        filter = id;
        Logger.debug("KDS", "Changed KDS status filter", { filter });
        renderKDSPage();
        return;
      }
      if (a === "type-filter") {
        typeFilter = id;
        Logger.debug("KDS", "Changed KDS order-type filter", { typeFilter });
        renderKDSPage();
        return;
      }
      if (a === "order-detail") {
        Logger.debug("KDS", "Opening order detail modal", { orderId: id });
        showOrderDetailModal(WorkspaceCoordinator.findOrder(id), WorkspaceCoordinator.getWorkspace(), session);
        return;
      }
      if (["transition", "reject-order", "item-progress", "item-reject"].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }
      if (a === "transition") {
        const [orderId, status] = id.split(":");
        Logger.info("KDS", "Transitioning order status", { orderId, status });
        await WorkspaceCoordinator.transitionOrder(orderId, status);
        Logger.success("KDS", `Order ${orderId} updated`, { status });
        closeModal();
        notify("Order updated: " + status);
        return;
      }
      if (a === "reject-order") {
        Logger.debug("KDS", "Opening reject order modal", { orderId: id });
        KDSView.openRejectOrderModal(id);
        return;
      }
      if (a === "item-progress") {
        const [orderId, lineId, status, itemIdx] = JSON.parse(id);
        Logger.info("KDS", "Updating kitchen item status", { orderId, lineId, itemIdx, status });
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, status);
        Logger.success("KDS", "Kitchen item updated", { orderId, lineId, itemIdx, status });
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        notify("Item updated: " + status);
        return;
      }
      if (a === "item-reject") {
        const [orderId, lineId, itemIdx] = JSON.parse(id);
        Logger.debug("KDS", "Opening reject item modal", { orderId, lineId, itemIdx });
        KDSView.openRejectItemModal(orderId, lineId, itemIdx);
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        showSubscriptionLockoutModal(session);
        return;
      }
      Logger.error("KDS", "KDS action failed", err);
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) {
        busy = false;
        el.disabled = false;
      }
    }
  });

  document.addEventListener("change", (event) => {
    const radio = event.target;
    if (radio?.name !== "reasonPreset") return;
    const form = radio.closest("form");
    const customWrap = form?.querySelector(".custom-reason-wrap");
    const textarea = form?.querySelector('textarea[name="reason"]');
    const isCustom = radio.value === "Custom Reason";
    if (customWrap) customWrap.hidden = !isCustom;
    if (textarea) {
      textarea.required = isCustom;
      if (isCustom) textarea.focus();
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!["reject", "item-reject"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    const preset = String(fd.get("reasonPreset") || "").trim();
    const custom = String(fd.get("reason") || "").trim();
    const reason = preset === "Custom Reason" ? custom : preset || custom;

    try {
      WorkspaceCoordinator.assertActiveSubscription();
      if (!reason) throw new Error("Please enter a rejection reason");
      if (action === "reject") {
        Logger.info("KDS", "Rejecting order", { orderId: form.dataset.id, reason });
        await WorkspaceCoordinator.transitionOrder(form.dataset.id, "REJECTED", reason);
        Logger.success("KDS", "Order rejected", { orderId: form.dataset.id });
        closeModal();
        notify("Order rejected");
      } else {
        const [orderId, lineId, itemIdx] = JSON.parse(form.dataset.id);
        Logger.info("KDS", "Rejecting kitchen item", { orderId, lineId, itemIdx, reason });
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, "REJECTED", reason);
        Logger.success("KDS", "Kitchen item rejected", { orderId, lineId, itemIdx });
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        notify("Item rejected");
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        closeModal();
        showSubscriptionLockoutModal(session);
        return;
      }
      Logger.error("KDS", `KDS ${action} failed`, err);
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  let timer;
  document.addEventListener("input", (event) => {
    if (event.target.id !== "view-search") return;
    query = event.target.value;
    clearTimeout(timer);
    timer = setTimeout(() => renderKDSPage(), 120);
  });

  WorkspaceCoordinator.bootstrap(
    (activeSession) => {
      session = activeSession;
      Logger.success("KDS", "Entered KDS screen", {
        uid: activeSession.uid,
        name: activeSession.name,
        role: activeSession.role,
        sourceRole: activeSession.sourceRole,
        restaurantId: WorkspaceCoordinator.getSnapshot().activeRestaurantId,
        ordersCount: WorkspaceCoordinator.getWorkspace().orders.length,
      });
      renderKDSPage();
      if (!["Owner", "Manager", "Admin"].includes(activeSession.role) && WorkspaceCoordinator.isSubscriptionExpired()) {
        showSubscriptionLockoutModal(activeSession);
      }
    },
    () => {
      if (session) renderKDSPage();
    },
  );
}

initKDSPage();
