/**
 * Public Customer QR Ordering View
 * Pure DOM rendering & modal helper for `customer-order.html`.
 */
import { appUrl } from "../js/config/appPaths.js";
import { OrderModel } from "../js/models/OrderModel.js";
import { esc, fmt, formatOrderId, matches, showModal } from "../js/views/UIHelper.js";

const ORDER_STEPS = ["PENDING", "PREPARING", "READY", "SERVED"];

function isBillDisabled(order) {
  const status = String(order?.status || "").toUpperCase();
  return ["BILLING", "PAID", "COMPLETED"].includes(status) || order?.paid === true || order?.removed === true || order?.billRequested === true;
}

function renderRequestBillButton(order, sizeClass = "") {
  const disabled = isBillDisabled(order);
  const label = disabled ? "💳 Bill Requested" : "💳 Request Bill";
  return `<button type="button" class="button secondary ${sizeClass}" data-action="qr-request-bill" ${disabled ? "disabled" : ""}>${label}</button>`;
}

function mapDisplayStep(status) {
  const s = String(status || "PENDING").toUpperCase();
  if (s === "NEW") return "PENDING";
  if (["PAID", "COMPLETED", "BILLING"].includes(s)) return "SERVED";
  return ORDER_STEPS.includes(s) ? s : "PENDING";
}

function renderFoodCard(item, cart) {
  const lineInCart = (cart.items || []).find((c) => c.itemId === item.id && !c.variant && !c.itemNote);
  const totalQtyForItem = (cart.items || [])
    .filter((c) => c.itemId === item.id)
    .reduce((s, c) => s + Number(c.quantity || 0), 0);

  return `<article class="qr-food-card">
    <div class="qr-food-info">
      <span class="qr-veg-badge ${item.veg ? "qr-veg" : "qr-nonveg"}">
        <span class="qr-veg-dot" aria-hidden="true"></span>
        ${item.veg ? "VEG" : "NON-VEG"}
      </span>
      <h3 class="qr-food-title">${esc(item.name)}</h3>
      ${item.description ? `<p class="qr-food-desc">${esc(item.description)}</p>` : ""}
      <div class="qr-food-price">${fmt(item.price)}</div>
    </div>
    <div class="qr-food-media">
      ${
        item.imageUrl
          ? `<img class="qr-food-thumb" src="${esc(item.imageUrl)}" alt="${esc(item.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.hidden=true;this.nextElementSibling.hidden=false"><div class="qr-food-emoji" aria-hidden="true" hidden>${item.emoji || "🍽️"}</div>`
          : `<div class="qr-food-emoji" aria-hidden="true">${item.emoji || "🍽️"}</div>`
      }
      ${
        totalQtyForItem > 0 && !item.variants?.length && lineInCart
          ? `<div class="qr-stepper">
               <button type="button" data-action="qr-line-minus" data-id="${esc(lineInCart.lineId)}" aria-label="Decrease quantity">−</button>
               <span>${totalQtyForItem}</span>
               <button type="button" data-action="qr-line-plus" data-id="${esc(lineInCart.lineId)}" aria-label="Increase quantity">+</button>
             </div>`
          : `<button type="button" class="qr-add-btn" data-action="qr-add-item" data-id="${esc(item.id)}">+ Add${totalQtyForItem ? ` (${totalQtyForItem})` : ""}</button>`
      }
    </div>
  </article>`;
}

export class CustomerOrderView {
  static renderError(title, message) {
    const root = document.querySelector("#qr-root");
    if (!root) return;
    root.innerHTML = `<main class="qr-main"><div class="qr-empty"><h2>${esc(title)}</h2><p>${esc(message)}</p></div></main>`;
  }

  static render({
    context,
    tableLabel,
    floorLabel,
    guest = {},
    categories,
    menu,
    activeCategory,
    dietFilter = "all",
    query,
    cart,
    trackedOrder,
  }) {
    const root = document.querySelector("#qr-root");
    if (!root) return;

    const active = document.activeElement;
    const keepSearch = active?.id === "qr-search";
    const cursor = keepSearch ? active.selectionStart : null;

    const filteredMenu = (menu || []).filter((item) => {
      if (dietFilter === "veg" && !item.veg) return false;
      if (dietFilter === "nonveg" && item.veg) return false;
      return matches(query, item.name, item.category, item.description);
    });

    const groupedSections = [];
    const orderedCats = [...new Set([...(categories || []), ...filteredMenu.map((i) => i.category || "Menu")])];
    for (const catName of orderedCats) {
      const items = filteredMenu.filter((i) => (i.category || "Menu") === catName);
      if (items.length) groupedSections.push({ catName, items });
    }

    const cartCount = (cart.items || []).reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    const cartSubtotal = (cart.items || []).reduce(
      (sum, i) => sum + OrderModel.calculateRowTotal(i.price, i.quantity),
      0,
    );

    const badgeText = floorLabel ? `${tableLabel} • ${floorLabel}` : tableLabel;

    root.innerHTML = `
      <header class="qr-header">
        <div class="qr-header-inner">
          <div class="qr-brand-row">
            <div class="qr-brand">
              <img src="${esc(context.logoUrl || appUrl("assets/images/app_logo.jpeg"))}" alt="${esc(context.restaurantName)}">
              <div>
                <div class="qr-brand-title">${esc(context.restaurantName)}</div>
                ${guest?.name ? `<small class="qr-guest-tag">Ordering as ${esc(guest.name)}</small>` : ""}
              </div>
            </div>
            <span class="qr-table-badge">${esc(badgeText)}</span>
          </div>
          <input id="qr-search" class="qr-search" type="search" value="${esc(query)}" placeholder="Search dishes, drinks, desserts…" aria-label="Search menu">
        </div>
      </header>

      <div class="qr-sticky-controls">
        <div class="qr-diet-bar" role="group" aria-label="Dietary filter">
          <button type="button" class="qr-diet-btn ${dietFilter === "all" ? "active" : ""}" data-action="qr-diet" data-id="all">All</button>
          <button type="button" class="qr-diet-btn veg ${dietFilter === "veg" ? "active" : ""}" data-action="qr-diet" data-id="veg">
            <span class="qr-veg-dot ${dietFilter === "veg" ? "" : "qr-veg"}" aria-hidden="true"></span>Veg
          </button>
          <button type="button" class="qr-diet-btn nonveg ${dietFilter === "nonveg" ? "active" : ""}" data-action="qr-diet" data-id="nonveg">
            <span class="qr-veg-dot ${dietFilter === "nonveg" ? "" : "qr-nonveg"}" aria-hidden="true"></span>Non-Veg
          </button>
        </div>

        <nav class="qr-categories" aria-label="Menu categories">
          ${["All", ...groupedSections.map((s) => s.catName)]
            .map(
              (cat) =>
                `<button type="button" class="qr-cat-tab ${activeCategory === cat ? "active" : ""}" data-action="qr-category" data-id="${esc(cat)}">${esc(cat)}</button>`,
            )
            .join("")}
        </nav>
      </div>

      <main class="qr-main">
        ${
          context.settings?.isOpen === false
            ? `<div class="qr-closed-banner"><strong>Outlet Currently Closed</strong><span>You can browse the menu, and ordering will reopen once the restaurant marks itself OPEN.</span></div>`
            : context.settings?.qrOrderingEnabled === false
              ? `<div class="qr-closed-banner"><strong>QR Self-Ordering Paused</strong><span>Menu is browse-only right now. Please call your table waiter to place an order.</span></div>`
              : context.settings?.qrWelcomeNote
                ? `<div class="qr-track-banner" style="background:#faf2e6;border-color:#e5d5c5;color:#5c3a25"><span>${esc(context.settings.qrWelcomeNote)}</span><strong>~${Number(context.settings.qrPrepMinutes) || 20} min prep</strong></div>`
                : ""
        }
        ${
          trackedOrder
            ? `<div class="qr-track-banner">
                 <span><strong>Order ${esc(formatOrderId(trackedOrder))}</strong> · Status: <strong>${esc(mapDisplayStep(trackedOrder.status))}</strong></span>
                 <div class="row-start">
                   ${renderRequestBillButton(trackedOrder, "small")}
                   <button type="button" class="button small" data-action="qr-track-order">Live Status</button>
                 </div>
               </div>`
            : ""
        }

        ${
          groupedSections.length
            ? groupedSections
                .map(
                  (sec) => `<section class="qr-cat-section" data-cat-section="${esc(sec.catName)}">
                    <h2 class="qr-cat-heading">${esc(sec.catName)}<span>${sec.items.length} item${sec.items.length === 1 ? "" : "s"}</span></h2>
                    <div class="qr-food-list">${sec.items.map((item) => renderFoodCard(item, cart)).join("")}</div>
                  </section>`,
                )
                .join("")
            : `<div class="qr-empty"><p>No dishes match your filter or search.</p></div>`
        }
      </main>

      ${
        cartCount > 0
          ? `<footer class="qr-cart-bar">
               <div class="qr-cart-bar-inner">
                 <div class="qr-cart-summary">
                   <strong>${cartCount} item${cartCount === 1 ? "" : "s"} · ${fmt(cartSubtotal)}</strong>
                   <small>${esc(badgeText)}</small>
                 </div>
                 <button type="button" class="button" data-action="qr-open-cart">View Cart / Checkout →</button>
               </div>
             </footer>`
          : ""
      }
    `;

    if (keepSearch) {
      const input = document.querySelector("#qr-search");
      input?.focus();
      try {
        if (cursor !== null) input?.setSelectionRange(cursor, cursor);
      } catch {
        /* ignore */
      }
    }
  }

  static openGuestInfoModal(context, tableBadge, guest = {}) {
    showModal(
      "Welcome! Please enter your details",
      `<form class="qr-modal-form" data-form="qr-guest-info">
         <div class="qr-brand" style="padding:10px 12px;border-radius:14px;background:#faf2e6;border:1px solid #eddfcb">
           <img src="${esc(context.logoUrl || appUrl("assets/images/app_logo.jpeg"))}" alt="${esc(context.restaurantName)}">
           <div>
             <div class="qr-brand-title">${esc(context.restaurantName)}</div>
             <small class="qr-guest-tag">${esc(tableBadge)}</small>
           </div>
         </div>
         <p class="muted" style="margin:0;font-size:13px">Enter your name and mobile number to start ordering at your table.</p>
         <label>Your Name *
           <input name="customerName" type="text" required minlength="2" maxlength="80" value="${esc(guest.name || "")}" placeholder="Enter your name">
         </label>
         <label>Mobile Number (+91) *
           <input name="customerMobile" type="tel" inputmode="numeric" required minlength="10" maxlength="10" pattern="[0-9]{10}" value="${esc(guest.mobile || "")}" placeholder="10-digit mobile number">
         </label>
         <p class="error-message" data-form-error role="alert"></p>
         <div class="form-actions">
           <button type="submit" class="button full">Start Ordering →</button>
         </div>
       </form>`,
      false,
      false,
    );
  }

  static openCustomizeModal(item) {
    const variantsHtml = item.variants?.length
      ? `<label>Choose Variant
           <select name="variant">
             ${item.variants.map((v, idx) => `<option value="${idx}">${esc(v.name)} — ${fmt(v.price)}</option>`).join("")}
           </select>
         </label>`
      : "";
    const addonsHtml = item.addons?.length
      ? `<div><span style="display:block;font-size:13px;font-weight:600;color:#3f3833;margin-bottom:6px">Add-ons (Optional)</span><div class="stack" style="gap:6px">${item.addons.map((a, idx) => `<label class="check-label"><input type="checkbox" name="addon" value="${idx}">${esc(a.name)} (+${fmt(a.price)})</label>`).join("")}</div></div>`
      : "";

    showModal(
      item.name,
      `<form class="qr-modal-form" data-form="qr-customize" data-id="${esc(item.id)}">
         ${item.description ? `<p class="muted" style="margin:0;font-size:13px">${esc(item.description)}</p>` : ""}
         ${variantsHtml}
         ${addonsHtml}
         <label>Quantity
           <input name="quantity" type="number" value="1" min="1" max="50" step="1" required>
         </label>
         <label>Special Prep Notes (Optional)
           <textarea name="itemNote" maxlength="200" placeholder="e.g. Less spicy, no onions"></textarea>
         </label>
         <p class="error-message" data-form-error role="alert"></p>
         <div class="form-actions">
           <button type="button" class="button secondary" data-action="close">Cancel</button>
           <button type="submit" class="button">Add to Cart · ${fmt(item.price)}</button>
         </div>
       </form>`,
    );
  }

  static openCartModal(cart, settings, tableLabel) {
    const totals = OrderModel.calculateTotals(
      { orderType: "Dine In", items: cart.items, discount: 0 },
      settings,
    );

    showModal(
      `Your Order · ${tableLabel}`,
      `<div class="qr-modal-form">
         <div>
           ${cart.items
             .map(
               (line) => `<div class="qr-cart-line">
                 <div class="qr-cart-line-meta">
                   <strong>${esc(line.itemName)}${line.variant ? ` (${esc(line.variant)})` : ""}</strong>
                   <small>${fmt(line.price)} each${line.itemNote ? ` · "${esc(line.itemNote)}"` : ""}</small>
                 </div>
                 <div class="qr-stepper" style="width:96px">
                   <button type="button" data-action="qr-cart-minus" data-id="${esc(line.lineId)}">−</button>
                   <span>${line.quantity}</span>
                   <button type="button" data-action="qr-cart-plus" data-id="${esc(line.lineId)}">+</button>
                 </div>
               </div>`,
             )
             .join("")}
         </div>

         <div class="bill-summary" style="margin-top:4px">
           <div class="row"><span>Subtotal</span><span>${fmt(totals.subtotal)}</span></div>
           ${totals.serviceCharge ? `<div class="row"><span>Service Charge</span><span>${fmt(totals.serviceCharge)}</span></div>` : ""}
           ${totals.tax ? `<div class="row"><span>Tax (GST)</span><span>${fmt(totals.tax)}</span></div>` : ""}
           <div class="row total"><span>Estimated Total</span><span>${fmt(totals.grandTotal)}</span></div>
         </div>

         <form id="qr-checkout-form" class="qr-modal-form" data-form="qr-checkout">
           <label>Your Name *
             <input name="customerName" type="text" required minlength="2" maxlength="80" value="${esc(cart.customerName || "")}" placeholder="e.g. Rahul">
           </label>
           <label>Mobile Number (+91) *
             <input name="customerMobile" type="tel" inputmode="numeric" required minlength="10" maxlength="10" pattern="[0-9]{10}" value="${esc(cart.customerMobile || "")}" placeholder="10-digit mobile number">
           </label>
           <label>Kitchen Instructions (Optional)
             <textarea name="specialNotes" maxlength="250" placeholder="Any allergies or table request">${esc(cart.specialNotes || "")}</textarea>
           </label>
           <p class="error-message" data-form-error role="alert"></p>
           <div class="form-actions">
             <button type="button" class="button secondary" data-action="close">Add More</button>
             <button type="submit" class="button">Place Order · ${fmt(totals.grandTotal)}</button>
           </div>
         </form>
       </div>`,
    );
  }

  static openTrackingModal(order) {
    const currentStep = mapDisplayStep(order?.status);
    const currentIdx = Math.max(0, ORDER_STEPS.indexOf(currentStep));

    showModal(
      `Order ${formatOrderId(order)} · Live Status`,
      `<div class="qr-modal-form">
         <p style="margin:0;color:#4f4844;font-size:14px">
           Your order has been sent to the kitchen. This screen updates automatically.
         </p>
         <div class="qr-status-steps">
           ${ORDER_STEPS.map((step, idx) => {
             const cls = idx < currentIdx ? "done" : idx === currentIdx ? "active" : "";
             return `<div class="qr-step ${cls}">${step}</div>`;
           }).join("")}
         </div>
         ${
           Array.isArray(order?.items) && order.items.length
             ? `<div>
                  ${order.items
                    .map(
                      (i) =>
                        `<div class="review-row"><span><strong>${i.quantity}×</strong> ${esc(i.name || i.itemName)}</span><span>${esc(i.itemStatus || currentStep)}</span></div>`,
                    )
                    .join("")}
                </div>`
             : ""
         }
         <div class="form-actions">
           ${renderRequestBillButton(order)}
           <button type="button" class="button" data-action="close">Order More Items</button>
         </div>
       </div>`,
    );
  }
}
