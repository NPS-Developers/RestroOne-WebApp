/**
 * Staff Management Controller (`/pages/admin/staff.html`)
 * Orchestrates live Firestore staff data via StaffRepository and StaffView.
 * Supports create, edit, toggle status, and delete staff members.
 */
import { appUrl } from "../config/appPaths.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { StaffRepository } from "../repo/StaffRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { PhoneFormatter } from "../utils/PhoneFormatter.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { ROLE_PERMISSION_PRESETS, StaffView } from "../views/StaffView.js";
import {
  bindSharedShellEvents,
  closeModal,
  confirmAction,
  downloadCSV,
  getInitialSearchQuery,
  mountWorkspaceShell,
  notify,
  renderWithSearchFocus,
  showSubscriptionLockoutModal,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let roleFilter = "All";
let statusFilter = "All";
let query = getInitialSearchQuery();

function applyRolePresetToForm(form, role) {
  if (!form) return;
  const preset = ROLE_PERMISSION_PRESETS[role] || [];
  for (const cb of form.querySelectorAll('input[name="permissions"]')) {
    cb.checked = preset.includes(cb.value);
  }
  const deptSelect = form.querySelector('select[name="department"]');
  const deptMap = { Manager: "Management", Waiter: "Floor", Kitchen: "Kitchen", Cashier: "Billing" };
  if (deptSelect && deptMap[role] && [...deptSelect.options].some((o) => o.value === deptMap[role])) {
    deptSelect.value = deptMap[role];
  }
}

function renderPage() {
  if (!session) return;
  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    const body = StaffView.render({ workspace: w, roleFilter, statusFilter, query });
    mountWorkspaceShell(session, s, w, "staff", ROLE_VIEWS[session.role], body);
  });
}

function initStaffPage() {
  if (document.body?.dataset.page !== "staff") return;
  Logger.info("Staff", "Staff management page initialized");

  bindSharedShellEvents({
    page: "staff",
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
      if (view !== "staff") window.location.href = appUrl(`pages/admin/dashboard.html#${view}`);
    },
  });

  let busy = false;

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    if (["close", "logout", "toggle-nav", "print", "notifications"].includes(a)) return;

    const guarded = ["toggle-staff-status", "confirm-delete-staff"].includes(a);
    if (guarded && busy) return;
    if (guarded) { busy = true; el.disabled = true; }

    try {
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (a === "staff-role-filter") {
        roleFilter = id || "All";
        renderPage();
        return;
      }

      if (a === "staff-status-filter") {
        statusFilter = id || "All";
        renderPage();
        return;
      }

      if (a === "export-staff") {
        const rows = [
          ["Staff ID", "Name", "Role", "Department", "Shift", "Mobile", "Email", "Salary", "Status", "Permissions"],
          ...(w.staff || []).map((p) => [
            p.staffId || "",
            p.name || "",
            p.role || "",
            p.department || "",
            p.shift || "",
            p.mobile || "",
            p.email || "",
            p.salary || 0,
            p.active ? "Active" : "Disabled",
            (p.permissions || []).join(" | "),
          ]),
        ];
        downloadCSV("multirestro-staff-roster.csv", rows);
        notify("Staff roster CSV exported");
        return;
      }

      if (a === "toggle-password") {
        const input = el.parentElement?.querySelector("input");
        if (input) input.type = input.type === "password" ? "text" : "password";
        return;
      }
      if (["edit-staff", "toggle-staff-status", "delete-staff", "confirm-delete-staff"].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }

      if (a === "apply-role-preset") {
        const form = el.closest("form");
        const role = form?.querySelector('select[name="role"]')?.value || "Waiter";
        applyRolePresetToForm(form, role);
        notify(`Applied ${role} default permissions`);
        return;
      }

      if (a === "select-all-perms") {
        el.closest("form")?.querySelectorAll('input[name="permissions"]').forEach((cb) => (cb.checked = true));
        return;
      }

      if (a === "clear-all-perms") {
        el.closest("form")?.querySelectorAll('input[name="permissions"]').forEach((cb) => (cb.checked = false));
        return;
      }

      if (a === "copy-staff-id") {
        if (navigator.clipboard?.writeText && id) {
          await navigator.clipboard.writeText(id);
          notify(`Copied Staff ID: ${id}`);
        }
        return;
      }

      if (a === "edit-staff") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const record = id ? w.staff.find((x) => x.id === id) || {} : {};
        Logger.info("Staff", "Opening staff modal", { id: id || "(new)" });
        StaffView.openModal(record);
        return;
      }

      if (a === "staff-detail") {
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff member not found");
        StaffView.openDetailModal(p);
        return;
      }

      if (a === "toggle-staff-status") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff member not found");
        const updatedData = { ...p, active: !p.active };
        Logger.info("Staff", "Toggling staff status", { id, active: updatedData.active });
        await StaffRepository.updateStaff(rid, id, updatedData, p);
        if (document.querySelector("#modal")?.open) closeModal();
        notify(`${p.name} ${p.active ? "disabled" : "activated"}`);
        return;
      }

      if (a === "delete-staff") {
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff member not found");
        confirmAction("Delete Staff Member", `Remove ${p.name} from staff roster?`, "delete-staff", id);
        return;
      }

      if (a === "confirm-delete-staff") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        Logger.info("Staff", "Deleting staff member", { id });
        await StaffRepository.deleteStaff(rid, id);
        closeModal();
        notify("Staff member deleted");
        return;
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        showSubscriptionLockoutModal(session);
        return;
      }
      Logger.error("Staff", "Staff action failed", err);
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) { busy = false; el.disabled = false; }
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (action !== "entity" || form.dataset?.kind !== "staff") return;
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
      WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (numVal("salary") < 0) throw new Error("Salary cannot be negative");
      const existing = w.staff.find((r) => r.id === id);
      const staffData = {
        ...existing,
        id: id || undefined,
        name: val("name"),
        staffId: val("staffId") || existing?.staffId || undefined,
        role: val("role"),
        department: val("department") || existing?.department || "Floor",
        mobile: val("mobile") ? PhoneFormatter.format(val("mobile")) : "",
        email: val("email"),
        shift: val("shift"),
        salary: numVal("salary"),
        joiningDate: val("joiningDate"),
        active: checked("active"),
        permissions: fd.getAll("permissions"),
      };

      Logger.info("Staff", id ? "Updating staff member" : "Creating staff member", {
        restaurantId: rid,
        id: id || "(new)",
        name: staffData.name,
        role: staffData.role,
      });

      if (id) {
        await StaffRepository.updateStaff(rid, id, staffData, existing);
      } else {
        const password = val("password");
        if (!password || password.length < 4) throw new Error("Password must be at least 4 characters");
        await StaffRepository.createStaff(rid, { ...staffData, password });
      }

      Logger.success("Staff", id ? "Staff member updated" : "Staff member added", { name: staffData.name });
      closeModal();
      notify(id ? "Staff member updated" : "Staff member added");
    } catch (err) {
      Logger.error("Staff", "Staff form submission failed", err);
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  document.addEventListener("change", (event) => {
    const el = event.target;
    if (el.name === "role") {
      const form = el.closest('form[data-kind="staff"]');
      if (form?.dataset.isNew === "1") {
        applyRolePresetToForm(form, el.value);
      }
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

initStaffPage();
