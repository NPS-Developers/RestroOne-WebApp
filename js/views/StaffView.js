/**
 * Staff Roster Management View (`/pages/admin/dashboard.html#staff`)
 * Pure UI rendering for staff accounts, roles, shifts, permissions, and Active/Disabled toggles.
 */
import { appUrl } from "../config/appPaths.js";
import { STAFF_MODULES } from "../repo/StaffRepository.js";
import {
  badge,
  btn,
  check,
  chips,
  empty,
  esc,
  field,
  fmt,
  formActions,
  heading,
  matches,
  searchBar,
  select,
  showModal,
} from "./UIHelper.js";

export const ROLE_PERMISSION_PRESETS = {
  Manager: ["menu", "tables", "orders", "kitchen", "billing", "inventory", "reports", "staff"],
  Waiter: ["tables", "orders", "menu"],
  Kitchen: ["kitchen", "inventory", "menu"],
  Cashier: ["billing", "orders", "tables", "reports"],
};

const ROLE_BADGE_TONE = {
  Manager: "billing",
  Waiter: "blue",
  Kitchen: "orange",
  Cashier: "green",
};

const PERM_LABELS = {
  menu: "Menu",
  tables: "Tables",
  orders: "Orders",
  order_access: "Orders Access",
  kitchen: "Kitchen (KDS)",
  kitchen_access: "Kitchen (KDS)",
  billing: "Billing",
  billing_access: "Billing",
  inventory: "Inventory",
  reports: "Reports",
  staff: "Staff",
};

const formatPerm = (p) => PERM_LABELS[p] || String(p || "").replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());

const initials = (name) =>
  String(name || "ST")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || "")
    .join("")
    .toUpperCase() || "ST";

export class StaffView {
  static render({ workspace, roleFilter = "All", statusFilter = "All", query = "" }) {
    const allStaff = workspace.staff || [];
    const activeCount = allStaff.filter((p) => p.active).length;
    const disabledCount = allStaff.length - activeCount;
    const activePayroll = allStaff.filter((p) => p.active).reduce((s, p) => s + (Number(p.salary) || 0), 0);

    const list = allStaff.filter((p) => {
      if (roleFilter !== "All" && p.role !== roleFilter) return false;
      if (statusFilter === "Active" && !p.active) return false;
      if (statusFilter === "Disabled" && p.active) return false;
      return matches(query, p.name, p.role, p.staffId, p.mobile, p.department, p.shift);
    });

    const roles = ["All", "Manager", "Waiter", "Kitchen", "Cashier"];

    return (
      heading("Staff Management", "Manage staff accounts, roles, shifts, and module permissions.") +
      `<div class="roster-summary-strip">
        <button type="button" class="roster-stat-card" data-action="staff-status-filter" data-id="All"><span>Total Team</span><strong>${allStaff.length}</strong></button>
        <button type="button" class="roster-stat-card green" data-action="staff-status-filter" data-id="Active"><span>Active Staff</span><strong>${activeCount}</strong></button>
        <button type="button" class="roster-stat-card red" data-action="staff-status-filter" data-id="Disabled"><span>Disabled</span><strong>${disabledCount}</strong></button>
        <div class="roster-stat-card blue"><span>Active Payroll</span><strong>${fmt(activePayroll)}</strong></div>
      </div>` +
      `<div class="toolbar">${chips(
        roles.map((r) => ({
          value: r,
          label: r === "All" ? `All Roles (${allStaff.length})` : `${r} (${allStaff.filter((p) => p.role === r).length})`,
        })),
        "staff-role-filter",
        roleFilter,
      )}<div class="toolbar-end">${btn("Export CSV", "export-staff", "", "secondary", "export")}${btn("Add Staff", "edit-staff", "", "", "add")}</div></div>` +
      `<div class="toolbar">${chips(["All", "Active", "Disabled"], "staff-status-filter", statusFilter)}${searchBar("Search staff, ID, mobile or shift…", query)}<div class="toolbar-end"><small class="muted">${list.length} of ${allStaff.length} member${allStaff.length === 1 ? "" : "s"}</small></div></div>` +
      (list.length
        ? `<div class="staff-cards-grid">${list
            .map((p) => {
              const roleCls = esc(p.role.toLowerCase());
              const perms = (p.permissions || []).map(formatPerm);
              const permHtml = perms.length
                ? `<div class="perm-chips-inline">${perms.slice(0, 3).map((label) => `<span class="perm-pill">${esc(label)}</span>`).join("")}${perms.length > 3 ? `<span class="perm-pill">+${perms.length - 3}</span>` : ""}</div>`
                : `<small class="muted">No modules assigned</small>`;
              return `<article class="card staff-card role-${roleCls}">
                <div class="staff-card-head">
                  <div class="staff-user-cell">
                    <span class="staff-avatar ${roleCls}">${esc(initials(p.name))}</span>
                    <div class="staff-user-copy">
                      <h3>${esc(p.name)}</h3>
                      <div class="row-start" style="gap:6px">${badge(p.role, ROLE_BADGE_TONE[p.role] || "purple")}</div>
                    </div>
                  </div>
                  ${badge(p.active ? "Active" : "Disabled", p.active ? "active" : "inactive")}
                </div>

                <div class="staff-card-meta">
                  <div><small>Staff ID</small><strong title="${esc(p.staffId || "No ID")}">${esc(p.staffId || "—")}</strong></div>
                  <div><small>Mobile</small><strong>${esc(p.mobile || "—")}</strong></div>
                  <div><small>Department &amp; Shift</small><strong>${esc(p.department || "Floor")} · ${esc(p.shift || "Evening")}</strong></div>
                  <div><small>Monthly Salary</small><strong>${fmt(p.salary)}</strong></div>
                </div>

                <div class="staff-card-perms">
                  <small class="muted">Module Access</small>
                  ${permHtml}
                </div>

                <div class="staff-card-actions">
                  ${btn("Details", "staff-detail", p.id, "small secondary")}
                  ${btn("Edit", "edit-staff", p.id, "small secondary")}
                  ${btn(p.active ? "Disable" : "Enable", "toggle-staff-status", p.id, "small secondary")}
                  ${btn("Delete", "delete-staff", p.id, "small danger")}
                </div>
              </article>`;
            })
            .join("")}</div>`
        : `<article class="card">${empty("No staff members match this filter", "staffs")}</article>`)
    );
  }

  static openModal(record) {
    const id = record?.id || "";
    const role = record.role || "Waiter";
    const depts = [...new Set(["Floor", "Service", "Kitchen", "Billing", "Management", "Housekeeping", record.department].filter(Boolean))];
    const defaultPerms = id ? record.permissions || [] : ROLE_PERMISSION_PRESETS[role] || [];
    const fields = `
      <div class="span-2 form-section-label">1. Identity &amp; Contact</div>
      ${field("Full Name *", "name", record.name, "text", 'required maxlength="100" placeholder="e.g. Rahul Sharma"')}
      ${field("Staff ID", "staffId", record.staffId || "", "text", 'maxlength="40" placeholder="Auto-generated if blank"')}
      ${field("Mobile Number (10-digit)", "mobile", record.mobile, "tel", 'pattern="[0-9+ ]{10,15}" placeholder="9876543210"')}
      ${field("Email", "email", record.email, "email", 'placeholder="staff@restaurant.com"')}
      ${
        id
          ? ""
          : `<label>Login Password *<div class="password-field"><input name="password" type="password" required minlength="4" maxlength="64" placeholder="Min 4 chars for staff login"><button type="button" data-action="toggle-password" aria-label="Show password"><span class="icon" style="--icon:url('${appUrl("assets/svg/visibility.svg")}')" aria-hidden="true"></span></button></div></label>`
      }
      <div class="span-2 form-section-label">2. Role, Shift &amp; Payroll</div>
      ${select("Role *", "role", ["Manager", "Waiter", "Kitchen", "Cashier"], role)}
      ${select("Department", "department", depts, record.department || "Floor")}
      ${select("Duty Shift", "shift", ["Morning", "Evening", "Night", "Full Day"], record.shift || "Evening")}
      ${field("Monthly Salary (INR)", "salary", record.salary || 0, "number", 'min="0" step="0.01" required')}
      ${field("Joining Date", "joiningDate", record.joiningDate || "", "date")}
      <div class="span-2">${check("Active Staff Member (Allow Workspace Login)", "active", record.active ?? true)}</div>
      <div class="span-2">
        <div class="perm-toolbar">
          <h3 style="margin:0">3. Module Permissions</h3>
          <div class="perm-toolbar-actions">
            <button type="button" class="inline-link" data-action="apply-role-preset">Apply Role Defaults</button>
            <button type="button" class="inline-link" data-action="select-all-perms">Select All</button>
            <button type="button" class="inline-link" data-action="clear-all-perms">Clear</button>
          </div>
        </div>
        <div class="grid grid-3" style="gap:10px">${STAFF_MODULES.map((p) => {
          const hasPerm =
            defaultPerms.includes(p) ||
            (p === "orders" && defaultPerms.includes("order_access")) ||
            (p === "kitchen" && defaultPerms.includes("kitchen_access")) ||
            (p === "billing" && defaultPerms.includes("billing_access"));
          return check(formatPerm(p), "permissions", hasPerm).replace(
            `>${esc(formatPerm(p))}<`,
            ` value="${esc(p)}">${esc(formatPerm(p))}<`,
          );
        }).join("")}</div>
      </div>
      <div class="notice span-2">Staff login credentials, duty shifts, and module permissions sync with your outlet roster.</div>
    `;
    showModal(
      `${id ? "Edit" : "Add"} Staff Member`,
      `<form data-form="entity" data-kind="staff" data-id="${esc(id)}" data-is-new="${id ? "0" : "1"}"><div class="form-grid two">${fields}</div>${formActions(id ? "Save Changes" : "Add Staff Member")}</form>`,
    );
  }

  static openDetailModal(p) {
    const perms = (p.permissions || []).map(formatPerm);
    showModal(
      "Staff Details",
      `<div class="row" style="gap:12px;margin-bottom:14px">
         <div class="staff-user-cell">
           <span class="staff-avatar ${esc(p.role.toLowerCase())}" style="width:48px;height:48px;font-size:16px">${esc(initials(p.name))}</span>
           <div><h2 style="margin:0">${esc(p.name)}</h2><div class="row-start" style="gap:6px;margin-top:4px">${badge(p.role, ROLE_BADGE_TONE[p.role] || "purple")}${badge(p.active ? "Active" : "Disabled", p.active ? "active" : "inactive")}</div></div>
         </div>
         ${p.staffId ? btn(`Copy ID (${p.staffId})`, "copy-staff-id", p.staffId, "small secondary") : ""}
       </div>
       <div>${[
         ["Staff ID", p.staffId || "—"],
         ["Department", p.department || "—"],
         ["Mobile", p.mobile || "—"],
         ["Email", p.email || "—"],
         ["Joining Date", p.joiningDate || "—"],
         ["Duty Shift", p.shift || "—"],
         ["Salary", fmt(p.salary)],
       ]
         .map(([k, v]) => `<div class="review-row"><span>${k}</span><strong>${esc(v)}</strong></div>`)
         .join("")}</div>
       <div style="margin-top:16px">
         <small class="muted" style="display:block;margin-bottom:8px">Module Access</small>
         <div class="perm-chips-inline">${perms.length ? perms.map((label) => `<span class="perm-pill">${esc(label)}</span>`).join("") : '<span class="muted">No modules assigned</span>'}</div>
       </div>
       <div class="form-actions">
         ${btn(p.active ? "Disable Account" : "Enable Account", "toggle-staff-status", p.id, "secondary")}
         ${btn("Edit Profile", "edit-staff", p.id)}
       </div>`,
    );
  }
}
