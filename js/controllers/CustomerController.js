/**
 * Customer Directory Controller (`/pages/admin/customers.html`)
 * Orchestrates live Firestore customer data via OrderRepository (customers collection)
 * and CustomerView. Read-only view — no CRUD operations on customers.
 */
import { appUrl } from "../config/appPaths.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { CustomerView } from "../views/CustomerView.js";
import {
  bindSharedShellEvents,
  dateStr,
  downloadCSV,
  getInitialSearchQuery,
  mountWorkspaceShell,
  notify,
  renderWithSearchFocus,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let query = getInitialSearchQuery();

function renderPage() {
  if (!session) return;
  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    const body = CustomerView.render({ workspace: w, query });
    mountWorkspaceShell(session, s, w, "customers", ROLE_VIEWS[session.role], body);
  });
}

function initCustomerPage() {
  if (document.body?.dataset.page !== "customers") return;

  bindSharedShellEvents({
    page: "customers",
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
      query = "";
      renderPage();
    },
    onNavigateLocal: (view) => {
      if (view !== "customers") window.location.href = appUrl(`pages/admin/dashboard.html#${view}`);
    },
  });

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    if (["close", "logout", "toggle-nav", "print", "notifications"].includes(a)) return;

    try {
      const w = WorkspaceCoordinator.getWorkspace();

      if (a === "export-customers") {
        downloadCSV("multirestro-customers.csv", [
          ["Name", "Mobile", "Visits", "Total Spend", "Last Visit"],
          ...(w.customers || []).map((c) => [c.name || "Guest", c.phone || "", c.visits || 0, c.totalSpent || 0, c.lastVisit ? dateStr(c.lastVisit) : ""]),
        ]);
        notify("Customers CSV exported");
        return;
      }

      if (a === "customer-detail") {
        // Find by id or phone (customers may use phone as key)
        const c = w.customers.find((x) => x.id === id || x.phone === id);
        if (!c) throw new Error("Customer not found");
        CustomerView.openDetailModal(c, w);
        return;
      }
    } catch (err) {
      notify(ErrorHandler.format(err));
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

initCustomerPage();
