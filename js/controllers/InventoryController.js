/**
 * Inventory Management Controller (`/pages/admin/inventory.html`)
 * Orchestrates live Firestore inventory data via InventoryRepository and InventoryView.
 * Supports add/adjust stock quantities, set thresholds, and delete items.
 * Items at or below minThreshold are highlighted red.
 */
import { appUrl } from "../config/appPaths.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { InventoryRepository } from "../repo/InventoryRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { InventoryView } from "../views/InventoryView.js";
import {
  bindSharedShellEvents,
  closeModal,
  getInitialSearchQuery,
  mountWorkspaceShell,
  notify,
  renderWithSearchFocus,
  showSubscriptionLockoutModal,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let filter = "All";
let query = getInitialSearchQuery();

function renderPage() {
  if (!session) return;
  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    const body = InventoryView.render({ workspace: w, filter, query });
    mountWorkspaceShell(session, s, w, "inventory", ROLE_VIEWS[session.role], body);
  });
}

function initInventoryPage() {
  if (document.body?.dataset.page !== "inventory") return;

  bindSharedShellEvents({
    page: "inventory",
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
      filter = "All";
      query = "";
      renderPage();
    },
    onNavigateLocal: (view) => {
      if (view !== "inventory") window.location.href = appUrl(`pages/admin/dashboard.html#${view}`);
    },
  });

  let busy = false;

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    if (["close", "logout", "toggle-nav", "print", "notifications"].includes(a)) return;

    const guarded = ["confirm-delete-inventory", "inv-adjust"].includes(a);
    if (guarded && busy) return;
    if (guarded) { busy = true; el.disabled = true; }

    try {
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      // Inventory-specific filter chip
      if (a === "inv-filter") { filter = id; renderPage(); return; }

      if (["inv-adjust", "edit-inventory", "delete-inventory", "confirm-delete-inventory"].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }

      if (a === "inv-adjust") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Kitchen"]);
        const [itemId, deltaStr] = id.split(":");
        const delta = Number(deltaStr);
        const item = w.inventory.find((x) => x.id === itemId);
        if (!item || !Number.isFinite(delta)) throw new Error("Inventory item not found");
        const nextQty = Math.max(0, Math.round((item.quantity + delta) * 100) / 100);
        await InventoryRepository.saveInventoryItem(rid, {
          id: item.id,
          name: item.name,
          quantity: nextQty,
          unit: item.unit,
          threshold: item.threshold,
        });
        notify(`${item.name}: ${nextQty} ${item.unit}`);
        return;
      }

      if (a === "edit-inventory") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Kitchen"]);
        InventoryView.openModal(w.inventory.find((item) => item.id === id) || {});
        return;
      }

      if (a === "delete-inventory") {
        const item = w.inventory.find((i) => i.id === id);
        if (!item) throw new Error("Inventory item not found");
        InventoryView.openDeleteConfirm(id, item.name);
        return;
      }

      if (a === "confirm-delete-inventory") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Kitchen"]);
        const item = WorkspaceCoordinator.getWorkspace().inventory.find((i) => i.id === id);
        if (!item) throw new Error("Inventory item not found");
        await InventoryRepository.deleteInventoryItem(item.cloudPath);
        closeModal();
        notify("Inventory item deleted");
        return;
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        showSubscriptionLockoutModal(session);
        return;
      }
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) { busy = false; el.disabled = false; }
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (action !== "inventory-entity") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;

    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    const numVal = (k) => Number(val(k));
    const id = form.dataset.id;

    try {
      WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Kitchen"]);
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (numVal("quantity") < 0 || numVal("threshold") < 0) {
        throw new Error("Stock values cannot be negative");
      }

      await InventoryRepository.saveInventoryItem(rid, {
        id: id || undefined,
        name: val("name"),
        quantity: numVal("quantity"),
        unit: val("unit"),
        threshold: numVal("threshold"),
      });

      closeModal();
      notify(id ? "Stock adjusted" : "Inventory item added");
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
      searchTimer = setTimeout(() => renderPage(), 120);
    }
  });

  WorkspaceCoordinator.bootstrap(
    (activeSession) => {
      session = activeSession;
      renderPage();
    },
    () => {
      if (session) renderPage();
    },
  );
}

initInventoryPage();
