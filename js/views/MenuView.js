/**
 * Menu Management View (`/pages/admin/dashboard.html#menu`)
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
import { bindMenuImagePicker } from "../utils/FoodImagePicker.js";

export class MenuView {
  static render({ workspace, category, diet = "All", query }) {
    const list = workspace.menu.filter(
      (i) =>
        (category === "All" || i.category === category) &&
        (diet === "All" ||
          (diet === "Veg" ? i.veg : diet === "Non-Veg" ? !i.veg : !i.available)) &&
        matches(query, i.name, i.category),
    );
    return (
      heading("Menu Management", "Organize categories, food photos, prices, variants and availability.") +
      `<div class="toolbar">${searchBar("Search menu…", query)}${chips(["All", "Veg", "Non-Veg", "Unavailable"], "menu-diet", diet)}<div class="toolbar-end">${btn("Add Category", "add-category", "", "secondary", "add")}${btn("Add Item", "edit-menu", "", "", "add")}</div></div>` +
      `<div class="toolbar">${chips(
        [
          { value: "All", label: `All (${workspace.menu.length})` },
          ...workspace.categories.map((cat) => ({
            value: cat,
            label: `${cat} (${workspace.menu.filter((m) => m.category === cat).length})`,
          })),
        ],
        "category",
        category,
      )}<div class="toolbar-end"><small class="muted">${list.length} of ${workspace.menu.length} items</small></div></div>` +
      dataTable(
        ["Food Item", "Category", "Price", "Availability", "Actions"],
        list.map((i) => {
          const thumb = String(i.imageUrl || "").toLowerCase().startsWith("https://")
            ? `<img src="${esc(i.imageUrl)}" alt="" style="width:28px;height:28px;border-radius:6px;object-fit:cover;vertical-align:middle;margin-right:8px;border:1px solid var(--line)" loading="lazy" referrerpolicy="no-referrer" onerror="this.hidden=true">`
            : "";
          return `<tr><td>${thumb}<span class="veg-dot ${i.veg ? "" : "nonveg"}"></span><strong>${esc(i.name)}</strong><small>${i.variants.length} variants · ${i.addons.length} add-ons</small></td><td>${badge(i.category || "Menu", "purple")}</td><td><strong>${fmt(i.price)}</strong></td><td>${badge(i.available ? "Available" : "Unavailable", i.available ? "green" : "inactive")}</td><td class="actions">${btn("Edit", "edit-menu", i.id, "small secondary")}${btn(i.available ? "Disable" : "Enable", "toggle-menu", i.id, "small secondary")}${btn("Delete", "delete-menu", i.id, "small danger")}</td></tr>`;
        }),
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
      <section class="menu-photo-studio span-2" aria-label="Dish photo preview and web search">
        <div class="menu-photo-top">
          <div class="menu-photo-preview-col">
            <span class="menu-photo-label">Live Preview</span>
            <div class="menu-preview-frame">
              <img class="menu-preview-img" data-photo-preview-img alt="Dish preview" referrerpolicy="no-referrer" hidden>
              <div class="menu-preview-empty" data-photo-preview-empty>
                <span class="menu-preview-emoji" data-preview-emoji>${esc(record.emoji || "\u{1F37D}")}</span>
                <small>No image yet</small>
              </div>
            </div>
            <small class="menu-preview-status" data-photo-preview-status>No image yet</small>
            <div class="menu-preview-actions">
              <button type="button" class="button small secondary" data-photo-download hidden>⬇ Download</button>
              <button type="button" class="button small danger" data-photo-clear hidden>Clear</button>
            </div>
          </div>
          <div class="menu-photo-controls-col">
            <label>Upload Food Photo <small class="muted">(Auto-compressed WebP)</small><input name="imageFile" type="file" accept="image/*"></label>
            ${field("Or Image URL (HTTPS)", "imageUrl", record.imageUrl || "", "url", 'placeholder="https://..."')}
            <div class="menu-photo-search-box">
              <span class="menu-photo-label">Search Dish Photo Online</span>
              <div class="menu-photo-search-row">
                <input type="search" data-photo-search value="${esc(record.name || "")}" placeholder="Search food photo (e.g. Paneer Pizza)…">
                <button type="button" class="button small" data-photo-search-btn>Search Web</button>
              </div>
            </div>
          </div>
        </div>
        <div class="menu-photo-results" data-photo-results>
          <div class="menu-photo-hint">Search online above to pick or download a food photo directly without leaving this page.</div>
        </div>
      </section>
      <label class="span-2">Variants (one per line: Name | Price)<textarea name="variants" placeholder="Regular | 149">${esc((record.variants || []).map((v) => v.name + " | " + v.price).join("\n"))}</textarea></label>
      <label class="span-2">Add-ons (one per line: Name | Price)<textarea name="addons" placeholder="Extra cheese | 30">${esc((record.addons || []).map((a) => a.name + " | " + a.price).join("\n"))}</textarea></label>
      ${check("Vegetarian", "veg", record.veg ?? true)}
      ${check("Available for ordering", "available", record.available ?? true)}
    `;
    showModal(
      `${id ? "Edit" : "Add"} Menu Item`,
      `<form data-form="menu-item" data-id="${esc(id)}"><div class="form-grid two">${fields}</div>${formActions(id ? "Save Changes" : "Add Menu Item")}</form>`,
      false,
      true,
      "pos-table-dialog",
    );
    bindMenuImagePicker(document.querySelector("#modal"));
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
