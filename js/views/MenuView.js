/**
 * Menu Management View (`dashboard.html#menu`)
 * Pure UI rendering for categories, food items, image upload, and variants/add-ons.
 */
import {
  badge,
  btn,
  check,
  chips,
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

export class MenuView {
  static render({ workspace, category, query }) {
    const list = workspace.menu.filter(
      (i) => (category === "All" || i.category === category) && matches(query, i.name, i.category),
    );
    return (
      heading(
        "Menu Management",
        "Organize categories, food photos, prices, variants and availability.",
        `<div class="row-start">${btn("Add Category", "add-category", "", "secondary", "add")}${btn("Add Item", "edit-menu", "", "", "add")}</div>`,
      ) +
      `<div class="toolbar">${chips(["All", ...workspace.categories], "category", category)}${searchBar("Search menu…", query)}</div>` +
      dataTable(
        ["Food Item", "Category", "Price", "Availability", "Actions"],
        list.map(
          (i) =>
            `<tr><td><span class="veg-dot ${i.veg ? "" : "nonveg"}"></span>${esc(i.name)}<small>${i.variants.length} variants · ${i.addons.length} add-ons${i.imageUrl ? " · Photo" : ""}</small></td><td>${esc(i.category)}</td><td>${fmt(i.price)}</td><td>${badge(i.available ? "Available" : "Unavailable", i.available ? "green" : "inactive")}</td><td class="actions">${btn("Edit", "edit-menu", i.id, "small secondary")}${btn(i.available ? "Disable" : "Enable", "toggle-menu", i.id, "small secondary")}${btn("Delete", "delete-menu", i.id, "small danger")}</td></tr>`,
        ),
      )
    );
  }

  static openModal(record, workspace) {
    const id = record?.id || "";
    const fields = `
      ${field("Food Name *", "name", record.name, "text", 'required maxlength="100"')}
      ${select("Category *", "category", workspace.categories, record.category || workspace.categories[0])}
      ${field("Price (INR) *", "price", record.price ?? 0, "number", 'required min="0" step="0.01"')}
      ${field("Display Emoji", "emoji", record.emoji || "\u{1F37D}", "text", 'maxlength="8"')}
      <label class="span-2">Upload Food Photo (Firebase Storage)<input name="imageFile" type="file" accept="image/*"></label>
      ${field("Or Image URL (HTTPS)", "imageUrl", record.imageUrl || "", "url", 'class="span-2" placeholder="https://..."')}
      <label class="span-2">Variants (one per line: name | price)<textarea name="variants" placeholder="Regular | 149">${esc((record.variants || []).map((v) => v.name + " | " + v.price).join("\n"))}</textarea></label>
      <label class="span-2">Add-ons (one per line: name | price)<textarea name="addons" placeholder="Extra cheese | 30">${esc((record.addons || []).map((a) => a.name + " | " + a.price).join("\n"))}</textarea></label>
      ${check("Vegetarian", "veg", record.veg ?? true)}
      ${check("Available for ordering", "available", record.available ?? true)}
    `;
    showModal(
      `${id ? "Edit" : "Add"} Menu Item`,
      `<form data-form="menu-item" data-id="${esc(id)}"><div class="form-grid two">${fields}</div>${formActions(id ? "Save Changes" : "Add Menu Item")}</form>`,
    );
  }

  static openAddCategoryModal() {
    showModal(
      "Add Menu Category",
      `<form data-form="add-category"><div class="form-grid">${field("Category Name *", "name", "", "text", 'required maxlength="60"')}<p class="error-message" data-form-error></p></div>${formActions("Add Category")}</form>`,
    );
  }

  static openDeleteConfirm(id, name) {
    showModal(
      "Delete Menu Item",
      `<p>Delete <strong>${esc(name)}</strong> from this restaurant's menu?</p><p class="error-message" data-form-error></p><div class="modal-actions"><button type="button" class="button danger" data-action="confirm-delete-menu" data-id="${esc(id)}">Delete Item</button><button type="button" class="button secondary" data-action="close">Keep Item</button></div>`,
    );
  }
}
