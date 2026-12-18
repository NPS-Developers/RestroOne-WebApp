/**
 * Inventory Management View (`/pages/admin/dashboard.html#inventory`)
 * Highlights low-stock items (`quantity <= threshold`) in red.
 */
import {
  badge,
  btn,
  chips,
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
  static render({ workspace, filter = "All", query }) {
    const lowCount = workspace.inventory.filter((i) => i.isLowStock()).length;
    const healthyCount = workspace.inventory.length - lowCount;
    const list = workspace.inventory.filter((i) => {
      if (filter === "Low Stock" && !i.isLowStock()) return false;
      if (filter === "Healthy" && i.isLowStock()) return false;
      return matches(query, i.name, i.unit);
    });
    return (
      heading("Inventory", "Monitor stock balances and replenish low-quantity supplies.") +
      `<div class="toolbar">${chips(
        [
          { value: "All", label: `All (${workspace.inventory.length})` },
          { value: "Low Stock", label: `Low Stock (${lowCount})` },
          { value: "Healthy", label: `Healthy (${healthyCount})` },
        ],
        "inv-filter",
        filter,
      )}${searchBar("Search inventory…", query)}<div class="toolbar-end">${btn("Add Stock Item", "edit-inventory", "", "", "add")}</div></div>` +
      dataTable(
        ["Item", "Available", "Minimum Level", "Status", "Quick Adjust", "Actions"],
        list.map((i) => {
          const outOfStock = i.quantity <= 0;
          const low = i.isLowStock();
          return `<tr class="${low ? "low-stock-row" : ""}"><td><strong>${esc(i.name)}</strong></td><td style="${low ? `color:${outOfStock ? "var(--red)" : "var(--amber)"};font-weight:700` : ""}">${i.quantity} ${esc(i.unit)}</td><td>${i.threshold} ${esc(i.unit)}</td><td>${badge(outOfStock ? "Out of Stock" : low ? "Low Stock" : "Healthy", outOfStock ? "inactive" : low ? "orange" : "green")}</td><td class="actions">${btn("-1", "inv-adjust", `${i.id}:-1`, "small secondary")}${btn("+1", "inv-adjust", `${i.id}:1`, "small secondary")}${btn("+5", "inv-adjust", `${i.id}:5`, "small secondary")}</td><td class="actions">${btn("Edit", "edit-inventory", i.id, "small secondary")}${btn("Delete", "delete-inventory", i.id, "small danger")}</td></tr>`;
        }),
        "inventory",
        "No inventory items tracked yet",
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
