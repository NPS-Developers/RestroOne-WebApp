/**
 * Inventory Management View (`dashboard.html#inventory`)
 * Highlights low-stock items (`quantity <= threshold`) in red.
 */
import {
  badge,
  btn,
  dataTable,
  esc,
  field,
  formActions,
  heading,
  matches,
  searchBar,
  select,
  showModal,
} from "./UIHelper.js";

export class InventoryView {
  static render({ workspace, query }) {
    const list = workspace.inventory.filter((i) => matches(query, i.name, i.unit));
    return (
      heading("Inventory", "Monitor stock balances and replenish low-quantity supplies.", btn("Add Stock Item", "edit-inventory", "", "", "add")) +
      `<div class="toolbar">${searchBar("Search inventory…", query)}</div>` +
      dataTable(
        ["Item", "Available", "Minimum Level", "Status", "Actions"],
        list.map((i) => {
          const low = i.isLowStock();
          return `<tr class="${low ? "low-stock-row" : ""}"><td>${esc(i.name)}</td><td style="${low ? "color:var(--red);font-weight:700" : ""}">${i.quantity} ${esc(i.unit)}</td><td>${i.threshold} ${esc(i.unit)}</td><td>${badge(low ? "Low Stock" : "Healthy", low ? "inactive" : "green")}</td><td class="actions">${btn("Edit", "edit-inventory", i.id, "small secondary")}${btn("Delete", "delete-inventory", i.id, "small danger")}</td></tr>`;
        }),
      )
    );
  }

  static openModal(record) {
    const id = record?.id || "";
    const fields = `
      ${field("Item Name *", "name", record.name, "text", 'required maxlength="100"')}
      ${field("Available Quantity *", "quantity", record.quantity ?? 0, "number", 'required min="0" step="0.01"')}
      ${select("Unit", "unit", ["pcs", "kg", "liters", "g", "ml", "packets", "pieces"], record.unit || "pcs")}
      ${field("Low Stock Threshold", "threshold", record.threshold ?? 0, "number", 'required min="0" step="0.01"')}
    `;
    showModal(
      `${id ? "Edit" : "Add"} Inventory Item`,
      `<form data-form="inventory-entity" data-id="${esc(id)}"><div class="form-grid two">${fields}</div>${formActions(id ? "Save Changes" : "Add Inventory Item")}</form>`,
    );
  }

  static openDeleteConfirm(id, name) {
    showModal(
      "Delete Stock Item",
      `<p>Delete <strong>${esc(name)}</strong> from inventory?</p><div class="modal-actions"><button type="button" class="button danger" data-action="confirm-delete-inventory" data-id="${esc(id)}">Delete Item</button><button type="button" class="button secondary" data-action="close">Keep Item</button></div>`,
    );
  }
}
