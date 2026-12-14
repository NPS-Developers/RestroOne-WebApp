/**
 * Kitchen Display System (KDS) Controller (`kds.html`)
 * Orchestrates live incoming KOTs, status transitions, and item progress via KDSView & WorkspaceCoordinator.
 */
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { KDSView } from "../views/KDSView.js";
import { bindSharedShellEvents, closeModal, getInitialSearchQuery, notify, showOrderDetailModal, showReceiptModal } from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let filter = "All";
let typeFilter = "All";
let query = getInitialSearchQuery();

function renderKDSPage() {
  if (!session) return;
  KDSView.render({
    session,
    snapshot: WorkspaceCoordinator.getSnapshot(),
    workspace: WorkspaceCoordinator.getWorkspace(),
    allowedViews: ROLE_VIEWS[session.role],
    filter,
    typeFilter,
    query,
  });
}

function initKDSPage() {
  if (document.body?.dataset.page !== "kds") return;

  bindSharedShellEvents({
    page: "kds",
    getSession: () => session,
    getSnapshot: () => WorkspaceCoordinator.getSnapshot(),
    getWorkspace: () => WorkspaceCoordinator.getWorkspace(),
    onSignOut: async () => {
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
    },
    onSwitchRestaurant: async (id) => {
      await WorkspaceCoordinator.switchRestaurant(id);
      renderKDSPage();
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
        renderKDSPage();
        return;
      }
      if (a === "type-filter") {
        typeFilter = id;
        renderKDSPage();
        return;
      }
      if (a === "order-detail") {
        showOrderDetailModal(WorkspaceCoordinator.findOrder(id), WorkspaceCoordinator.getWorkspace(), session);
        return;
      }
      if (a === "transition") {
        const [orderId, status] = id.split(":");
        await WorkspaceCoordinator.transitionOrder(orderId, status);
        Logger.success("KDS", `Order ${orderId} updated`, { status });
        closeModal();
        notify("Order updated: " + status);
        return;
      }
      if (a === "reject-order") {
        KDSView.openRejectOrderModal(id);
        return;
      }
      if (a === "item-progress") {
        const [orderId, lineId, status, itemIdx] = JSON.parse(id);
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, status);
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        notify("Item updated: " + status);
        return;
      }
      if (a === "item-reject") {
        const [orderId, lineId, itemIdx] = JSON.parse(id);
        KDSView.openRejectItemModal(orderId, lineId, itemIdx);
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
    if (!["reject", "item-reject"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    const reason = String(fd.get("reason") || "").trim();

    try {
      if (action === "reject") {
        await WorkspaceCoordinator.transitionOrder(form.dataset.id, "REJECTED", reason);
        closeModal();
        notify("Order rejected");
      } else {
        const [orderId, lineId, itemIdx] = JSON.parse(form.dataset.id);
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, "REJECTED", reason);
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        notify("Item rejected");
      }
    } catch (err) {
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
      renderKDSPage();
    },
    () => {
      if (session) renderKDSPage();
    },
  );
}

initKDSPage();
