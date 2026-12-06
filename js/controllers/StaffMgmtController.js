/**
 * Staff Management Controller (`staff.html`)
 * Orchestrates live Firestore staff data via StaffRepository and StaffView.
 * Supports create, edit, toggle status, and delete staff members.
 */
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { StaffRepository } from "../repo/StaffRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { StaffView } from "../views/StaffView.js";
import {
  bindSharedShellEvents,
  closeModal,
  notify,
} from "../views/UIHelper.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";

let session = null;
let query = "";

function renderPage() {
  if (!session) return;
  StaffView.render({
    session,
    snapshot: WorkspaceCoordinator.getSnapshot(),
    workspace: WorkspaceCoordinator.getWorkspace(),
    allowedViews: ROLE_VIEWS[session.role],
    query,
  });
}

function initStaffPage() {
  if (document.body?.dataset.page !== "staff") return;

  bindSharedShellEvents({
    page: "staff",
    getSession: () => session,
    getWorkspace: () => WorkspaceCoordinator.getWorkspace(),
    onSignOut: async () => {
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
    },
    onSwitchRestaurant: async (id) => {
      await WorkspaceCoordinator.switchRestaurant(id);
      query = "";
      renderPage();
    },
    onNavigateLocal: (view) => {
      if (view !== "staff") window.location.href = `dashboard.html#${view}`;
    },
  });

  let busy = false;

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    if (["close", "logout", "toggle-nav", "print", "notifications"].includes(a)) return;

    const guarded = ["toggle-staff", "confirm-delete-staff"].includes(a);
    if (guarded && busy) return;
    if (guarded) { busy = true; el.disabled = true; }

    try {
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (a === "edit-staff") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        StaffView.openStaffModal(id, w);
        return;
      }

      if (a === "staff-detail") {
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff member not found");
        StaffView.openDetailModal(p);
        return;
      }

      if (a === "toggle-staff") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff member not found");
        const updatedData = { ...p, active: !p.active };
        await StaffRepository.updateStaff(rid, id, updatedData, p);
        notify(`${p.name} ${p.active ? "disabled" : "activated"}`);
        return;
      }

      if (a === "delete-staff") {
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff member not found");
        StaffView.openDeleteConfirm(id, p.name);
        return;
      }

      if (a === "confirm-delete-staff") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        await StaffRepository.deleteStaff(rid, id);
        closeModal();
        notify("Staff member deleted");
        return;
      }
    } catch (err) {
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) { busy = false; el.disabled = false; }
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (action !== "staff-entity") return;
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
        mobile: val("mobile"),
        email: val("email"),
        shift: val("shift"),
        salary: numVal("salary"),
        joiningDate: val("joiningDate"),
        active: checked("active"),
        permissions: fd.getAll("permissions"),
      };

      if (id) {
        await StaffRepository.updateStaff(rid, id, staffData, existing);
      } else {
        const password = val("password");
        if (!password || password.length < 6) throw new Error("Password must be at least 6 characters");
        await StaffRepository.createStaff(rid, { ...staffData, password });
      }

      closeModal();
      notify(id ? "Staff member updated" : "Staff member added");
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

initStaffPage();
