/**
 * Cashier Billing & Settlement View (`billing.html`)
 * Pure UI rendering & checkout modals — NO Firestore/Cloud Function calls.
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
  matches,
  renderShell,
  renderSummary,
  renderWithSearchFocus,
  searchBar,
  select,
  showModal,
  tableName,
} from "./UIHelper.js";

export class BillingView {
  static render({ session, snapshot, workspace, allowedViews, filter, query }) {
    const root = document.querySelector("#root");
    if (!root || !session) return;

    renderWithSearchFocus(() => {
      const list = workspace.orders.filter(
        (o) => {
          const isPaid = o.paid || ["PAID", "COMPLETED"].includes(o.sourceStatus);
          const matchesTab =
            filter === "Active Bills"
              ? !isPaid && !["CANCELLED", "REJECTED"].includes(o.sourceStatus)
              : isPaid;
          return matchesTab && matches(query, o.id, tableName(o, workspace), o.customerName);
        },
      );

      const body =
        `<div class="billing-workspace">` +
        heading(
          "Billing History",
          "Review bills, confirm payments, and generate receipts.",
          btn("New Order", "new-order", "", "new-order-button", "add"),
        ) +
        `<div class="toolbar billing-toolbar">${chips(["Active Bills", "Paid Bills"], "filter", filter)}${searchBar("Search invoice, table or customer…", query)}</div>
         <div class="grid grid-3 billing-grid">${list
           .map((o) => {
             const total = OrderModel.calculateTotals(o, workspace.settings);
             const badgeMeta = OrderModel.badgeInfo(o);
             return `<article class="card billing-order-card">
               <div class="billing-order-header"><div class="billing-order-id"><span class="billing-order-icon">${o.paid ? "✓" : "₹"}</span><strong>${esc(formatOrderId(o))}</strong></div>${badge(badgeMeta.label, badgeMeta.style)}</div>
               <p class="billing-order-meta">${esc(tableName(o, workspace))}<span>·</span>${o.items.length} line items</p>
               <h2 class="billing-order-total">${fmt(total.grandTotal)}</h2>
               <div class="row-start billing-order-actions">
                 ${btn("View Bill", "order-detail", o.id, "small secondary")}
                 ${o.paid ? btn("Print Receipt", "receipt", o.id, "small") : btn("Settle Bill", "settle", o.id, "small")}
                 ${!o.paid && ["Owner", "Manager", "Cashier"].includes(session.role) ? btn("Cancel", "cancel-order", o.id, "small danger") : ""}
                 ${o.paid && !OrderModel.isDineIn(o) && o.sourceStatus !== "COMPLETED" ? btn("Confirm Hand Over", "handover", o.id, "small") : ""}
               </div>
             </article>`;
           })
           .join("")}</div>${list.length ? "" : empty("No bills in this category", "payments")}</div>`;

      root.innerHTML = renderShell(session, snapshot, workspace, "billing", allowedViews, body);
    });
  }

  static openSettlementModal(o, workspace) {
    const total = OrderModel.calculateTotals(o, workspace.settings);
    showModal(
      `Settle Bill · ${formatOrderId(o)}`,
      `<div class="row"><span>${esc(tableName(o, workspace))}</span>${badge(o.status)}</div>
       ${renderSummary(total)}
       <form data-form="adjust-bill" data-id="${esc(o.id)}">
         <div class="form-grid two">${field("Discount (INR)", "discount", o.discount || 0, "number", 'required min="0" step="0.01" max="' + total.subtotal + '"')}${check("Remove Service Charge", "waiveService", o.waiveService)}</div>
         <p class="error-message" data-form-error></p>
         <button type="submit" class="button small secondary" style="margin-top:12px">Apply Bill Adjustments</button>
       </form>
       <hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
       <form data-form="settle" data-id="${esc(o.id)}">
         <div class="form-grid">
           ${select("Select Payment Method", "method", ["Cash", "UPI", "Card", "Wallet"], "Cash")}
           ${field("Received Amount (Cash)", "received", total.grandTotal, "number", 'min="0" step="0.01" required')}
           <div class="row"><span class="muted">Change</span><strong id="cash-change">${fmt(0)}</strong></div>
         </div>
         <div class="notice warn" style="margin-top:18px">Cash is recorded by the cashier. UPI/Card/Wallet must be verified externally.</div>
         ${check("I verified the external payment receipt", "paymentConfirmed", false)}
         ${formActions("Record Settlement & Generate Bill")}
       </form>`,
    );
  }
}
