/**
 * Waiter Table POS Order Taking View (`pos.html`)
 * Pure UI rendering & modal dialogs — NO Firestore/Cloud Function calls.
 */
import { OrderModel } from "../models/OrderModel.js";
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
  formatOrderId,
  heading,
  icon,
  matches,
  renderSummary,
  searchBar,
  select,
  showModal,
} from "./UIHelper.js";

export class POSView {
  static render({ workspace, cart, category, query }) {
    const foods = workspace.menu.filter(
      (i) => (category === "All" || i.category === category) && matches(query, i.name, i.category),
    );
    const hasItems = cart.items.length > 0;
    return (
      heading(
        cart.appendOrderId ? `Add Items · ${formatOrderId(cart.appendOrderId)}` : "Billing & Cashier",
        "Select table, customize menu items, and send KOT to the kitchen.",
      ) +
      `<div class="pos-layout">
        <aside class="pos-category-sidebar" aria-label="Menu categories">
          <button type="button" class="pos-sidebar-favorite" data-action="category" data-id="All">★ <span>Favorite Items</span></button>
          <div class="pos-sidebar-list">
            <button type="button" class="pos-sidebar-item ${category === "All" ? "active" : ""}" data-action="category" data-id="All">▦ <span>All Items</span></button>
            ${workspace.categories.map((item) => `<button type="button" class="pos-sidebar-item ${category === item ? "active" : ""}" data-action="category" data-id="${esc(item)}">◉ <span>${esc(item)}</span></button>`).join("")}
          </div>
        </aside>
        <section aria-label="Menu Catalog">
          <div class="toolbar pos-search-toolbar">${searchBar("Search menu items…", query)}</div>
          <div class="toolbar pos-category-toolbar">${chips(["All", ...workspace.categories], "category", category)}</div>
          <div class="grid grid-3 pos-menu-grid">${foods
            .map(
              (i) =>
                `<article class="card menu-card">
                  <div class="row">${String(i.imageUrl || "").toLowerCase().startsWith("https://") ? `<img class="food-photo" src="${esc(i.imageUrl)}" alt="${esc(i.name)}" loading="lazy" referrerpolicy="no-referrer">` : `<span class="food-icon">${esc(i.emoji || "\u{1F37D}")}</span>`}${badge(i.available ? "Available" : "Unavailable", i.available ? "green" : "inactive")}</div>
                  <h3><span class="veg-dot ${i.veg ? "" : "nonveg"}"></span>${esc(i.name)}</h3>
                  <p>${esc(i.category)}</p>
                  <div class="row"><strong>${fmt(i.price)}</strong><button class="button small" data-action="customize" data-id="${esc(i.id)}" ${i.available ? "" : "disabled"}>${icon("add")}Add</button></div>
                </article>`,
            )
            .join("")}</div>
          ${foods.length ? "" : empty("No menu items found")}
        </section>
        <aside class="card bill-panel" aria-label="Current Order">
          <div class="card-header"><h2>Current Order</h2><button class="inline-link" data-action="clear-cart">Clear</button></div>
          <div class="form-grid pos-order-fields ${hasItems ? "" : "is-empty"}">
            ${select("Order Type", "orderType", ["Dine In", "Take Away", "Delivery"], cart.orderType, "data-cart-field")}
            ${cart.orderType === "Dine In" ? select("Table", "tableId", [{ value: "", label: "Select table" }, ...workspace.tables.map((t) => ({ value: t.id, label: `${t.name} · ${t.floor}` }))], cart.tableId, "data-cart-field") : ""}
          </div>
          ${hasItems ? "" : `<div class="pos-empty-order"><div class="pos-empty-illustration">${icon("restaurant")}</div><h2>No Item Selected</h2><p>Please select items from left menu</p><button type="button" class="button pos-browse-menu" data-action="browse-menu">${icon("dashboard")}<span>Browse Menu</span></button></div>`}
          ${hasItems ? cart.items
              .map(
                (i) =>
                  `<div class="cart-row"><div><strong>${esc(i.name)}</strong><small>${esc([i.variant, ...i.addons.map((a) => a.name)].filter(Boolean).join(", "))}</small><div class="stepper"><button type="button" data-action="cart-minus" data-id="${esc(i.id)}" aria-label="Reduce quantity">-</button><span>${i.quantity}</span><button type="button" data-action="cart-plus" data-id="${esc(i.id)}" aria-label="Increase quantity">+</button></div></div><strong>${fmt(OrderModel.calculateRowTotal(i.price, i.quantity))}</strong></div>`,
              )
              .join("") : ""
          }
          <div class="pos-total-panel">${renderSummary(OrderModel.calculateTotals(cart, workspace.settings))}<div class="pos-payment-placeholder"><span>Payment method</span><strong>${hasItems ? "Pay at settlement" : "₹0"}</strong></div></div>
          <div class="form-grid pos-customer-fields" ${hasItems ? "" : "hidden"}>
            ${field("Customer Name (Optional)", "customerName", cart.customerName, "text", 'data-cart-field maxlength="100"')}
            ${field("Phone (Optional)", "customerPhone", cart.customerPhone, "tel", 'data-cart-field maxlength="15"')}
            <label>Kitchen Notes<textarea name="note" data-cart-field maxlength="500">${esc(cart.note)}</textarea></label>
          </div>
          <button type="button" class="button full" style="margin-top:18px" data-action="send-kot" ${cart.items.length ? "" : "disabled"}>${icon("chef")}Send KOT (Pay Later)</button>
        </aside>
      </div>`
    );
  }

  static openCustomizeModal(food) {
    showModal(
      food.name,
      `<form data-form="customize" data-id="${esc(food.id)}">
        <div class="form-grid">
          ${food.variants.length ? select("Choose Variant", "variant", food.variants.map((v, n) => ({ value: String(n), label: `${v.name} · ${fmt(v.price)}` })), "0") : ""}
          ${food.addons.length ? `<div><h3>Add-ons</h3><div class="stack">${food.addons.map((a, n) => check(`${a.name} (+${fmt(a.price)})`, "addon", false).replace('name="addon"', 'name="addon" value="' + n + '"')).join("")}</div></div>` : ""}
          ${field("Quantity", "quantity", 1, "number", 'required min="1" max="100" step="1"')}
          <label>Item Notes<textarea name="note" maxlength="300" placeholder="e.g. No onions"></textarea></label>
        </div>
        ${formActions("Add to Order")}
      </form>`,
    );
  }

  static openOrderSentModal(orderId) {
    showModal(
      "Order Sent!",
      `<div style="text-align:center"><div class="success-icon">${icon("check_circle")}</div><h2>Order has been sent to kitchen</h2><p class="muted">${esc(formatOrderId(orderId))} · Restaurant order</p><div class="form-actions" style="justify-content:center">${btn("View Active Orders", "success-orders")}${btn("Back to Tables", "success-tables", "", "secondary")}</div></div>`,
    );
  }

  static openSwitchTableModal(tableId) {
    showModal(
      "Current Order in Progress",
      `<p class="muted">Continue the unsent order, or discard it before starting another table.</p><div class="form-actions">${btn("Continue Current", "continue-cart", "", "secondary")}${btn("Discard & Start", "confirm-table-order", tableId, "danger")}</div>`,
    );
  }

  static openSelectTableModal(tables) {
    const selectable = (tables || []).filter((t) => !["OCCUPIED", "BILLING"].includes(t.status));
    const list = selectable.length ? selectable : tables || [];
    showModal(
      "Select Table for Dine-In Order",
      `<p class="muted">Choose a table to attach this Dine-In order:</p>
       <div class="grid grid-3" style="margin-top:14px">
         ${list
           .map(
             (t) =>
               `<button type="button" class="button ${t.isFree() ? "" : "secondary"}" data-action="pick-table" data-id="${esc(t.id)}">${esc(t.name)} · ${esc(t.floor)} (${esc(t.status)})</button>`,
           )
           .join("")}
       </div>
       ${list.length ? "" : empty("No tables configured in this restaurant", "table")}
       <div class="form-actions">${btn("Cancel", "close", "", "secondary")}</div>`,
    );
  }
}
