/**
 * Waiter Table POS Order Taking View (`/pages/operations/pos.html`)
 * Pure UI rendering & modal dialogs — NO Firestore/Cloud Function calls.
 */
import { OrderModel } from "../models/OrderModel.js";
import {
  badge,
  btn,
  check,
  empty,
  esc,
  field,
  fmt,
  formActions,
  formatOrderId,
  heading,
  icon,
  matches,
  searchBar,
  select,
  showModal,
} from "./UIHelper.js";

export class POSView {
  static render({ workspace, cart, category, diet = "All", query, heldOrders = [] }) {
    const foods = workspace.menu.filter(
      (i) =>
        (category === "All" || i.category === category) &&
        (diet === "All" || (diet === "Veg" ? i.veg : !i.veg)) &&
        matches(query, i.name, i.category),
    );
    const hasItems = cart.items.length > 0;
    const itemCount = (cart.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const totals = OrderModel.calculateTotals(cart, workspace.settings);
    const heldCount = heldOrders.length;
    const selectedTable =
      cart.orderType === "Dine In" ? workspace.tables.find((t) => t.id === cart.tableId) : null;
    const tableStatusSlug = selectedTable ? String(selectedTable.status || "FREE").toLowerCase() : "";
    return (
      `<div class="pos-layout">
        <aside class="pos-category-sidebar pos-menu-dropdown" aria-label="Menu categories">
          <div class="pos-sidebar-list">
            <button type="button" class="pos-sidebar-item ${category === "All" ? "active" : ""}" data-action="category" data-id="All">▦ <span>All Items (${workspace.menu.length})</span></button>
            ${workspace.categories
              .map((item) => {
                const count = workspace.menu.filter((m) => m.category === item).length;
                return `<button type="button" class="pos-sidebar-item ${category === item ? "active" : ""}" data-action="category" data-id="${esc(item)}">◉ <span>${esc(item)} (${count})</span></button>`;
              })
              .join("")}
          </div>
        </aside>
        <section class="pos-catalog-column" aria-label="Menu Catalog">
          <div class="pos-catalog-toolbar">
            <div class="pos-catalog-search">${searchBar("Search menu items…", query)}</div>
            <div class="pos-diet-filter" role="group" aria-label="Dietary filter">
              ${["All", "Veg", "Non-Veg"]
                .map(
                  (d) =>
                    `<button type="button" class="pos-diet-chip ${diet === d ? "active" : ""}" data-action="pos-diet" data-id="${d}">${d === "Veg" ? '<span class="veg-dot"></span>Veg' : d === "Non-Veg" ? '<span class="veg-dot nonveg"></span>Non-Veg' : "All"}</button>`,
                )
                .join("")}
            </div>
          </div>
          <div class="pos-menu-section">
            <div class="grid grid-3 pos-menu-grid">${foods
              .map((i) => {
                const simpleLine =
                  !i.variants?.length && !i.addons?.length
                    ? (cart.items || []).find((c) => c.foodId === i.id && !c.variant && !(c.addons || []).length && !c.note)
                    : null;
                const qtyForItem = (cart.items || [])
                  .filter((c) => c.foodId === i.id)
                  .reduce((sum, c) => sum + Number(c.quantity || 0), 0);
                const hasPhoto = String(i.imageUrl || "").toLowerCase().startsWith("https://");
                return `<article class="card menu-card ${i.available ? "" : "is-unavailable"}">
                  <div class="pos-menu-media">
                    ${
                      hasPhoto
                        ? `<img class="food-photo" src="${esc(i.imageUrl)}" alt="${esc(i.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.hidden=true;this.nextElementSibling.hidden=false">`
                        : ""
                    }
                    <span class="food-icon" ${hasPhoto ? "hidden" : ""}>${esc(i.emoji || "\u{1F37D}")}</span>
                    ${badge(i.available ? "Available" : "Unavailable", i.available ? "green" : "inactive")}
                  </div>
                  <div class="pos-menu-card-body">
                    <h3><span class="veg-dot ${i.veg ? "" : "nonveg"}"></span><span>${esc(i.name)}</span></h3>
                    <p>${esc(i.category)}${i.variants?.length ? ` · ${i.variants.length} sizes` : ""}</p>
                  </div>
                  <div class="row pos-menu-card-foot">
                    <strong>${fmt(i.price)}</strong>
                    ${
                      simpleLine && i.available
                        ? `<div class="stepper pos-card-stepper"><button type="button" data-action="cart-minus" data-id="${esc(simpleLine.id)}" aria-label="Decrease quantity">−</button><span>${simpleLine.quantity}</span><button type="button" data-action="cart-plus" data-id="${esc(simpleLine.id)}" aria-label="Increase quantity">+</button></div>`
                        : `<button class="button small" data-action="customize" data-id="${esc(i.id)}" ${i.available ? "" : "disabled"}>${icon("add")}${i.variants?.length ? "Options" : qtyForItem ? `Add (${qtyForItem})` : "Add"}</button>`
                    }
                  </div>
                </article>`;
              })
              .join("")}</div>
            ${foods.length ? "" : empty("No menu items found")}
          </div>
        </section>
        <aside class="card bill-panel" aria-label="Current Order">
          <div class="pos-bill-order-types">
            ${[["Dine In", "restaurant"], ["Take Away", "add"], ["Delivery", "waiter"]]
              .map(
                ([type, symbol]) =>
                  `<button type="button" class="pos-order-type ${cart.orderType === type ? "active" : ""}" data-action="set-order-type" data-id="${type}">${icon(symbol)}<span>${type}</span></button>`,
              )
              .join("")}
            <button type="button" class="pos-settings-button" data-view="settings" title="Billing Settings" aria-label="Billing settings">${icon("settings")}</button>
          </div>
          <div class="card-header">
            <div class="pos-bill-header-main">
              <h2>Current Order</h2>
              ${
                cart.orderType === "Dine In"
                  ? `<button type="button" class="pos-table-trigger ${selectedTable ? `is-selected status-${esc(tableStatusSlug)}` : ""}" data-action="open-table-picker" title="Select dining table" aria-label="${selectedTable ? `Selected table ${esc(selectedTable.name)}, click to change` : "Select dining table"}">${icon("table")}<span>${selectedTable ? esc(selectedTable.name) : "Select Table"}</span><span class="pos-table-caret" aria-hidden="true">▾</span></button>`
                  : ""
              }
              ${cart.appendOrderId ? badge(`Appending ${formatOrderId(cart.appendOrderId)}`, "blue") : ""}
            </div>
            <div class="pos-bill-header-actions">
              ${heldCount ? `<button type="button" class="inline-link" data-action="view-held">Held (${heldCount})</button>` : ""}
              <button type="button" class="inline-link" data-action="clear-cart">Clear</button>
            </div>
          </div>
          <div class="pos-bill-scroll">
            ${
              selectedTable
                ? `<div class="pos-table-meta-strip status-${esc(tableStatusSlug)}">
                    <span><strong>${esc(selectedTable.name)}</strong> · ${esc(selectedTable.floor)} · ${Number(selectedTable.capacity || 4)} seats</span>
                    <button type="button" class="inline-link" data-action="open-table-picker">Change</button>
                  </div>`
                : cart.orderType !== "Dine In"
                  ? `<div class="pos-mode-pill">${badge(cart.orderType.toUpperCase(), "purple")}<small class="muted">Counter / no table required</small></div>`
                  : ""
            }
            ${hasItems ? `<div class="pos-cart-items">${cart.items
                .map(
                  (i) =>
                    `<div class="cart-row"><div><strong>${esc(i.name)}</strong>${i.variant || i.addons.length ? `<small>${esc([i.variant, ...i.addons.map((a) => a.name)].filter(Boolean).join(", "))}</small>` : ""}${i.note ? `<small class="muted">Note: ${esc(i.note)}</small>` : ""}<div class="stepper"><button type="button" data-action="cart-minus" data-id="${esc(i.id)}" aria-label="Reduce quantity">−</button><span>${i.quantity}</span><button type="button" data-action="cart-plus" data-id="${esc(i.id)}" aria-label="Increase quantity">+</button><button type="button" class="cart-note-btn" data-action="cart-note" data-id="${esc(i.id)}" title="Add item note" aria-label="Edit item note">✎</button><button type="button" class="cart-delete" data-action="cart-delete" data-id="${esc(i.id)}" aria-label="Delete item">×</button></div></div><strong>${fmt(OrderModel.calculateRowTotal(i.price, i.quantity))}</strong></div>`,
                )
                .join("")}</div>` : `<div class="pos-empty-order"><div class="pos-empty-illustration">${icon("restaurant")}</div><h2>No Item Selected</h2><p>Select items from the menu to build an order</p><button type="button" class="button pos-browse-menu" data-action="browse-menu">${icon("dashboard")}<span>Browse Menu</span></button></div>`}
            ${hasItems ? `<details class="pos-customer-details" ${cart.customerName || cart.customerPhone || cart.note ? "open" : ""}>
              <summary>Customer &amp; Kitchen Notes (Optional)</summary>
              <div class="form-grid pos-customer-fields">
                <div class="form-grid two" style="gap:8px">
                  ${field("Customer Name", "customerName", cart.customerName, "text", 'data-cart-field maxlength="100" placeholder="Walk-in"')}
                  ${field("Phone", "customerPhone", cart.customerPhone, "tel", 'data-cart-field maxlength="15" placeholder="10-digit"')}
                </div>
                <label>Kitchen Notes<textarea name="note" data-cart-field maxlength="500" placeholder="Spice level, allergies…">${esc(cart.note)}</textarea></label>
              </div>
            </details>` : ""}
          </div>
          <div class="pos-total-panel ${cart.complimentary ? "is-complimentary" : ""}">
            <div class="pos-tax-mini">
              <div class="pos-tax-breakdown">
                <span>Subtotal <strong>${fmt(totals.subtotal)}</strong></span>
                ${totals.serviceCharge ? `<span>Svc <strong>${fmt(totals.serviceCharge)}</strong></span>` : ""}
                <span>Tax <strong>${fmt(totals.tax)}</strong></span>
              </div>
              <label class="pos-comp-toggle">
                <input type="checkbox" data-cart-field name="complimentary" ${cart.complimentary ? "checked" : ""}>
                <span>Complimentary</span>
              </label>
            </div>
            <div class="pos-total-heading">
              <div class="pos-total-label">
                <strong>Total</strong>
                ${itemCount ? `<span class="pos-item-pill">${itemCount} item${itemCount === 1 ? "" : "s"}</span>` : ""}
                ${cart.complimentary ? `<span class="pos-comp-badge">COMP</span>` : ""}
              </div>
              <strong class="pos-grand-amount">${fmt(totals.grandTotal)}</strong>
            </div>
          </div>
          <div class="pos-bottom-actions">
            <button type="button" class="button pos-save-button" data-action="save-order" ${hasItems ? "" : "disabled"}>${icon("check_circle")}<span>Save Draft</span></button>
            <button type="button" class="button pos-save-print-button" data-action="save-print" ${hasItems ? "" : "disabled"}>${icon("export")}<span>Print KOT</span></button>
            <button type="button" class="button pos-hold-button" data-action="hold-order" ${hasItems ? "" : "disabled"}><span class="pos-hold-glyph" aria-hidden="true">⏸</span><span>Hold</span></button>
            <button type="button" class="button pos-kot-button" data-action="send-kot" ${hasItems ? "" : "disabled"}>${icon("chef")}<span>Send KOT</span></button>
          </div>
        </aside>
        ${
          hasItems || selectedTable
            ? `<div class="pos-mobile-cart-bar" role="region" aria-label="Order quick jump">
                <div class="pos-mobile-cart-summary">
                  <strong>${itemCount} item${itemCount === 1 ? "" : "s"} · ${fmt(totals.grandTotal)}</strong>
                  <small>${selectedTable ? esc(selectedTable.name) : esc(cart.orderType)}</small>
                </div>
                <button type="button" class="button small" data-action="jump-to-cart">Review Order ↓</button>
              </div>`
            : ""
        }
      </div>`
    );
  }

  static openDraftPrintModal(cart, workspace) {
    const totals = OrderModel.calculateTotals(cart, workspace.settings);
    const tName = workspace.tables.find((t) => t.id === cart.tableId)?.name || cart.orderType;
    showModal(
      "KOT / Order Estimate",
      `<article class="receipt thermal-receipt" id="thermal-receipt">
        <header class="receipt-header">
          <h2 class="receipt-restaurant-name">${esc(workspace.settings?.restaurantName || "MultiRestro")}</h2>
          <p class="receipt-address">KITCHEN ORDER TICKET / ESTIMATE</p>
        </header>
        <div class="receipt-divider">--------------------------------</div>
        <div class="receipt-meta">
          <div class="receipt-meta-row"><span>Order Type:</span><span>${esc(cart.orderType)}</span></div>
          <div class="receipt-meta-row"><span>Table / Counter:</span><span>${esc(tName)}</span></div>
          ${cart.customerName ? `<div class="receipt-meta-row"><span>Customer:</span><span>${esc(cart.customerName)}</span></div>` : ""}
        </div>
        <div class="receipt-divider">--------------------------------</div>
        <table class="receipt-items">
          <thead><tr><th class="item-col-name">Item</th><th class="item-col-qty">Qty</th><th class="item-col-amt">Amt</th></tr></thead>
          <tbody>
            ${(cart.items || []).map((i) => `<tr><td class="item-col-name">${esc(i.name)}${i.variant ? `<br><span class="receipt-variant">${esc(i.variant)}</span>` : ""}${i.note ? `<br><span class="receipt-variant">Note: ${esc(i.note)}</span>` : ""}</td><td class="item-col-qty">${i.quantity}</td><td class="item-col-amt">${fmt(OrderModel.calculateRowTotal(i.price, i.quantity))}</td></tr>`).join("")}
          </tbody>
        </table>
        <div class="receipt-divider">--------------------------------</div>
        <div class="receipt-grand-total"><span>ESTIMATED TOTAL</span><span>${fmt(totals.grandTotal)}</span></div>
        ${cart.note ? `<p class="receipt-footer-msg">Kitchen Note: ${esc(cart.note)}</p>` : ""}
      </article>
      <div class="form-actions print-actions">
        ${btn("Close", "close", "", "secondary")}
        ${btn("🖨 Print KOT (80mm)", "print", "", "", "export")}
      </div>`,
      true,
    );
  }

  static openItemNoteModal(line) {
    showModal(
      `Item Note · ${line.name}`,
      `<form data-form="cart-note" data-id="${esc(line.id)}">
        <label>Special Kitchen Instructions<textarea name="note" maxlength="300" placeholder="e.g. Extra spicy, no onion">${esc(line.note || "")}</textarea></label>
        ${formActions("Save Note")}
      </form>`,
    );
  }

  static openHeldOrdersModal(heldOrders, workspace) {
    showModal(
      `Held Orders (${heldOrders.length})`,
      heldOrders.length
        ? `<div class="stack">${heldOrders
            .map((h) => {
              const tName = workspace.tables.find((t) => t.id === h.tableId)?.name || h.orderType;
              const qty = (h.items || []).reduce((s, i) => s + Number(i.quantity || 0), 0);
              const total = OrderModel.calculateTotals(h, workspace.settings).grandTotal;
              return `<article class="card" style="padding:14px">
                <div class="row">
                  <div>
                    <strong>${esc(tName)} · ${esc(h.orderType)}</strong>
                    <small class="muted" style="display:block">${qty} item${qty === 1 ? "" : "s"} · ${fmt(total)}${h.customerName ? ` · ${esc(h.customerName)}` : ""}</small>
                  </div>
                  <div class="row-start">
                    ${btn("Resume", "resume-held", h.heldId, "small")}
                    ${btn("Discard", "discard-held", h.heldId, "small danger")}
                  </div>
                </div>
              </article>`;
            })
            .join("")}</div>`
        : empty("No held orders", "restaurant"),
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

  static openSelectTableModal(tables, selectedTableId = "", promptReason = "") {
    const list = tables || [];
    const floors = ["All", ...new Set(list.map((t) => String(t.floor || "Main Floor")).filter(Boolean))];
    const freeCount = list.filter((t) => String(t.status || "FREE").toUpperCase() === "FREE").length;
    showModal(
      "Choose Dining Table",
      `<div class="pos-table-picker">
        ${promptReason ? `<div class="pos-table-prompt">${esc(promptReason)}</div>` : ""}
        <div class="pos-table-picker-top">
          <div class="pos-table-floors" role="tablist" aria-label="Filter tables by floor">
            ${floors
              .map(
                (floor, idx) =>
                  `<button type="button" class="chip pos-floor-chip ${idx === 0 ? "active" : ""}" data-action="filter-table-floor" data-id="${esc(floor)}">${floor === "All" ? `All Floors (${list.length})` : esc(floor)}</button>`,
              )
              .join("")}
          </div>
          <div class="pos-table-legend">
            <span class="pos-legend-item free"><i></i>Free (${freeCount})</span>
            <span class="pos-legend-item occupied"><i></i>Occupied</span>
            <span class="pos-legend-item reserved"><i></i>Reserved</span>
            <span class="pos-legend-item billing"><i></i>Billing</span>
          </div>
        </div>
        ${
          list.length
            ? `<div class="pos-table-picker-grid">
                ${list
                  .map((t, index) => {
                    const status = String(t.status || "FREE").toUpperCase();
                    const slug = status.toLowerCase();
                    const isSelected = t.id === selectedTableId;
                    const floor = t.floor || "Main Floor";
                    const seats = Number(t.capacity || 4);
                    const subHint =
                      status === "OCCUPIED"
                        ? "Tap to append items"
                        : status === "RESERVED" && t.reservation?.customerName
                          ? `Reserved · ${t.reservation.customerName}`
                          : status === "BILLING"
                            ? "Bill open"
                            : "Ready to seat";
                    return `<button type="button" class="pos-table-card status-${esc(slug)} ${isSelected ? "is-selected" : ""}" style="--stagger:${Math.min(index, 15)}" data-action="pick-table" data-id="${esc(t.id)}" data-floor="${esc(floor)}">
                      <div class="pos-table-card-head">
                        <strong class="pos-table-card-name">${esc(t.name)}</strong>
                        <span class="pos-table-status-pill status-${esc(slug)}">${isSelected ? "Selected" : esc(status)}</span>
                      </div>
                      <div class="pos-table-card-meta">${esc(floor)} · ${seats} seats</div>
                      <div class="pos-table-card-hint">${esc(subHint)}</div>
                    </button>`;
                  })
                  .join("")}
              </div>`
            : empty("No tables configured in this restaurant", "table")
        }
        <div class="form-actions pos-table-picker-actions">
          ${selectedTableId ? `<button type="button" class="button secondary" data-action="pick-table" data-id="">Clear Table</button>` : ""}
          ${btn("Cancel", "close", "", "secondary")}
        </div>
      </div>`,
      false,
      true,
      "pos-table-dialog",
    );
  }
}
