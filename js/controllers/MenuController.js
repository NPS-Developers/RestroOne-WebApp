/**
 * Menu Management Controller (`/pages/admin/menu.html`)
 * Orchestrates live Firestore menu data via MenuRepository and MenuView.
 * Supports add/edit/delete of categories and food items.
 */
import { appUrl } from "../config/appPaths.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { MenuRepository } from "../repo/MenuRepository.js";
import { StorageService } from "../services/StorageService.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { MenuView } from "../views/MenuView.js";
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
let category = "All";
let diet = "All";
let query = getInitialSearchQuery();

function parseVariants(text) {
  if (!text || !text.trim()) return [];
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, amount, ...rest] = line.split("|");
      const price = Number(String(amount || "").trim());
      if (!name?.trim() || amount === undefined || rest.length || !Number.isFinite(price) || price < 0) {
        throw new Error("Use name | price for each variant (e.g. Regular | 149)");
      }
      return { name: name.trim(), price };
    });
}

function parseOptions(text) {
  if (!text || !text.trim()) return [];
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, amount, ...rest] = line.split("|");
      const price = Number(String(amount || "").trim());
      if (!name?.trim() || amount === undefined || rest.length || !Number.isFinite(price) || price < 0) {
        throw new Error("Use name | price for each add-on (e.g. Extra cheese | 30)");
      }
      return { name: name.trim(), price };
    });
}

function renderPage() {
  if (!session) return;
  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    const body = MenuView.render({ workspace: w, category, diet, query });
    mountWorkspaceShell(session, s, w, "menu", ROLE_VIEWS[session.role], body);
  });
}

function initMenuPage() {
  if (document.body?.dataset.page !== "menu") return;

  bindSharedShellEvents({
    page: "menu",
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
      category = "All";
      query = "";
      renderPage();
    },
    onNavigateLocal: (view) => {
      if (view !== "menu") window.location.href = appUrl(`pages/admin/dashboard.html#${view}`);
    },
  });

  let busy = false;

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    if (["close", "logout", "toggle-nav", "print", "notifications"].includes(a)) return;

    const guarded = ["toggle-menu", "confirm-delete-menu"].includes(a);
    if (guarded && busy) return;
    if (guarded) { busy = true; el.disabled = true; }

    try {
      WorkspaceCoordinator.assertActiveSubscription();
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (a === "category") { category = id; renderPage(); return; }
      if (a === "menu-diet") { diet = id; renderPage(); return; }

      if (["add-category", "edit-menu", "toggle-menu", "delete-menu", "confirm-delete-menu"].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }

      if (a === "add-category") { MenuView.openAddCategoryModal(); return; }

      if (a === "edit-menu") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const item = w.menu.find((i) => i.id === id) || {};
        if (item.cloudPath) item.addons = await WorkspaceCoordinator.loadAddons(item.id);
        MenuView.openModal(item, w);
        return;
      }

      if (a === "toggle-menu") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const item = w.menu.find((i) => i.id === id);
        if (!item) throw new Error("Menu item not found");
        const cat = w.categoryRecords.find((c) => c.id === item.categoryId || c.name === item.category);
        if (!cat) throw new Error("Category not found");
        await MenuRepository.saveMenuItem(rid, cat, { ...item, available: !item.available }, item);
        notify(`${item.name} ${item.available ? "disabled" : "enabled"}`);
        return;
      }

      if (a === "delete-menu") {
        const item = w.menu.find((i) => i.id === id);
        if (!item) throw new Error("Menu item not found");
        MenuView.openDeleteConfirm(id, item.name);
        return;
      }

      if (a === "confirm-delete-menu") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const item = WorkspaceCoordinator.getWorkspace().menu.find((i) => i.id === id);
        if (!item) throw new Error("Menu item not found");
        await MenuRepository.deleteMenuItem(rid, item);
        closeModal();
        notify("Menu item deleted");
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
    if (!["menu-item", "add-category"].includes(action)) return;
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
      WorkspaceCoordinator.assertActiveSubscription();
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (action === "menu-item") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const cat = w.categoryRecords.find((c) => c.name === val("category"));
        if (!cat) throw new Error("Create a menu category first");
        const existing = w.menu.find((r) => r.id === id);
        if (existing && existing.categoryId !== cat.id) throw new Error("Cannot change live item category — delete and re-add");
        if (!Number.isFinite(numVal("price")) || numVal("price") < 0) throw new Error("Enter a valid price");
        let imageUrl = val("imageUrl");
        let compressedNote = "";
        const imageFile = fd.get("imageFile");
        if (imageFile instanceof File && imageFile.size > 0) {
          imageUrl = await StorageService.uploadMenuImage(rid, imageFile);
          if (StorageService.lastCompressionReport?.summary) {
            compressedNote = ` · Photo ${StorageService.lastCompressionReport.summary}`;
          }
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
            imageUrl,
            description: val("description"),
            veg: checked("veg"),
            available: checked("available"),
            variants: parseVariants(val("variants")),
            addons: parseOptions(val("addons")),
            replaceAddons: true,
          },
          existing,
        );
        closeModal();
        notify((id ? "Menu item updated" : "Menu item added") + compressedNote);
      } else if (action === "add-category") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const name = val("name");
        if (!name || w.categories.some((n) => n.toLowerCase() === name.toLowerCase())) {
          throw new Error("Category name is empty or already exists");
        }
        await MenuRepository.addCategory(rid, name);
        closeModal();
        notify("Category added");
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

initMenuPage();
