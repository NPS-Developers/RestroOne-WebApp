/**
 * Staff Roster Management View (`dashboard.html#staff`)
 * Pure UI rendering for staff accounts, roles, shifts, permissions, and Active/Disabled toggles.
 */
import { STAFF_MODULES } from "../repo/StaffRepository.js";
import {
  badge,
  btn,
  check,
  dataTable,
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

export class StaffView {
  static render({ workspace, query }) {
    const list = workspace.staff.filter((p) => matches(query, p.name, p.role, p.staffId, p.mobile));
    return (
      heading("Staff Management", "Manage staff accounts, roles, shifts, and module permissions.", btn("Add Staff", "edit-staff", "", "", "add")) +
      `<div class="toolbar">${searchBar("Search staff, ID or role…", query)}</div>` +
      dataTable(
        ["Staff Member", "Role & Shift", "Status", "Salary", "Actions"],
        list.map(
          (p) =>
            `<tr><td>${esc(p.name)}<small>${esc(p.staffId || "No ID")} · ${esc(p.mobile || "No mobile")}</small></td><td>${esc(p.role)} · ${esc(p.department || "Floor")}<small>${esc(p.shift)}</small></td><td>${badge(p.active ? "Active" : "Disabled", p.active ? "active" : "inactive")}</td><td>${fmt(p.salary)}</td><td class="actions">${btn("Details", "staff-detail", p.id, "small secondary")}${btn("Edit", "edit-staff", p.id, "small secondary")}${btn(p.active ? "Disable" : "Enable", "toggle-staff-status", p.id, "small secondary")}${btn("Delete", "delete-staff", p.id, "small danger")}</td></tr>`,
        ),
      )
    );
  }

  static openModal(record) {
    const id = record?.id || "";
    const fields = `
      ${field("Full Name *", "name", record.name, "text", 'required maxlength="100"')}
      ${field("Staff ID", "staffId", record.staffId || "", "text", 'maxlength="40" placeholder="Auto-generated if blank"')}
      ${select("Role *", "role", ["Manager", "Waiter", "Kitchen", "Cashier"], record.role || "Waiter")}
      ${select("Department", "department", ["Floor", "Kitchen", "Billing", "Management"], record.department || "Floor")}
      ${field("Mobile Number", "mobile", record.mobile, "tel", 'pattern="[0-9+ ]{10,15}"')}
      ${field("Email", "email", record.email, "email")}
      ${id ? "" : field("Password (for login)", "password", "", "password", 'minlength="4" maxlength="64" placeholder="Staff login password"')}
      ${select("Duty Shift", "shift", ["Morning", "Evening", "Night", "Full Day"], record.shift || "Evening")}
      ${field("Salary (INR)", "salary", record.salary || 0, "number", 'min="0" step="0.01" required')}
      ${field("Joining Date", "joiningDate", record.joiningDate || "", "date")}
      ${check("Active Staff Member", "active", record.active ?? true)}
      <div class="span-2"><h3>Module Permissions</h3><div class="grid grid-3">${STAFF_MODULES.map((p) => check(p, "permissions", record.permissions?.includes(p))).join("")}</div></div>
      <div class="notice span-2">Staff changes sync via StaffRepository Cloud Functions when deployed.</div>
    `;
    showModal(
      `${id ? "Edit" : "Add"} Staff Member`,
      `<form data-form="entity" data-kind="staff" data-id="${esc(id)}"><div class="form-grid two">${fields}</div>${formActions(id ? "Save Changes" : "Add Staff Member")}</form>`,
    );
  }

  static openDetailModal(p) {
    showModal(
      "Staff Details",
      `<h2>${esc(p.name)}</h2>${badge(p.role, "purple")}<div style="margin-top:20px">${[
        ["Status", p.active ? "Active" : "Disabled"],
        ["Staff ID", p.staffId || "—"],
        ["Department", p.department || "—"],
        ["Mobile", p.mobile || "—"],
        ["Email", p.email || "—"],
        ["Joining Date", p.joiningDate || "—"],
        ["Duty Shift", p.shift],
        ["Salary", fmt(p.salary)],
        ["Module Permissions", (p.permissions || []).join(", ") || "—"],
      ]
        .map(([k, v]) => `<div class="review-row"><span>${k}</span><strong>${esc(v)}</strong></div>`)
        .join("")}</div>`,
    );
  }
}
