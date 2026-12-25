/**
 * Cashier Billing & Settlement View (`/pages/operations/billing.html`)
 * Pure UI rendering & checkout modals — NO Firestore/Cloud Function calls.
 */
import { OrderModel } from "../models/OrderModel.js";
import { generateQRDataUrl } from "../utils/QRCodeGenerator.js";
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
  mountWorkspaceShell,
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

      const activeCount = workspace.orders.filter((o) => !o.paid && !["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(o.sourceStatus)).length;
      const paidCount = workspace.orders.filter((o) => o.paid || ["PAID", "COMPLETED"].includes(o.sourceStatus)).length;
      const listSum = list.reduce((s, o) => s + OrderModel.calculateTotals(o, workspace.settings).grandTotal, 0);

      const body =
        `<div class="billing-workspace">` +
        heading(
          "Billing History",
          "Review bills, confirm payments, and generate receipts.",
        ) +
        `<div class="toolbar billing-toolbar">${chips(
          [
            { value: "Active Bills", label: `Active Bills (${activeCount})` },
            { value: "Paid Bills", label: `Paid Bills (${paidCount})` },
          ],
          "filter",
          filter,
        )}${searchBar("Search invoice, table or customer…", query)}<div class="toolbar-end"><small class="muted">${list.length} ${list.length === 1 ? "bill" : "bills"} · ${fmt(listSum)}</small></div></div>
         <div class="grid grid-3 billing-grid">${list
           .map((o) => {
             const total = OrderModel.calculateTotals(o, workspace.settings);
             const badgeMeta = OrderModel.badgeInfo(o);
             const isPaid = o.paid || ["PAID", "COMPLETED"].includes(o.sourceStatus);
             const statusKey = isPaid ? "paid" : String(o.status || "NEW").toLowerCase();
             return `<article class="card billing-order-card status-${esc(statusKey)} ${isPaid ? "is-paid" : "is-active-bill"}">
               <div class="billing-order-header"><div class="billing-order-id"><span class="billing-order-icon">${o.paid ? "✓" : "₹"}</span><strong>${esc(formatOrderId(o))}</strong></div>${badge(badgeMeta.label, badgeMeta.style)}</div>
               <p class="billing-order-meta">${esc(tableName(o, workspace))}<span>·</span>${o.items.length} ${o.items.length === 1 ? "item" : "items"}</p>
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

      mountWorkspaceShell(session, snapshot, workspace, "billing", allowedViews, body);
    });
  }

  static openSettlementModal(o, workspace) {
    const total = OrderModel.calculateTotals(o, workspace.settings);
    const canSettle = OrderModel.isDineIn(o)
      ? ["SERVED", "BILLING"].includes(o.sourceStatus)
      : ["READY", "SERVED", "BILLING"].includes(o.sourceStatus);
    const upiId = String(workspace.settings?.upiId || "").trim();
    const upiUri = upiId
      ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(workspace.settings?.restaurantName || "MultiRestro")}&am=${encodeURIComponent(String(total.grandTotal))}&cu=INR`
      : "";
    let upiQrUrl = "";
    if (upiUri) {
      try {
        upiQrUrl = generateQRDataUrl(upiUri, 180);
      } catch {
        upiQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=8&data=${encodeURIComponent(upiUri)}`;
      }
    }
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
       ${canSettle ? "" : `<div class="notice warn">This order is currently <strong>${esc(o.status)}</strong>. Prepare / serve it before recording settlement.</div>`}
       <form data-form="settle" data-id="${esc(o.id)}">
         <div class="form-grid">
           ${select("Select Payment Method", "method", ["Cash", "UPI", "Card", "Wallet"], "Cash")}
           <div id="cash-fields-wrap" class="form-grid">
             ${field("Received Amount (Cash)", "received", total.grandTotal, "number", 'min="0" step="0.01" required')}
             <div class="row"><span class="muted">Change</span><strong id="cash-change">${fmt(0)}</strong></div>
           </div>
           <div id="upi-qr-wrap" class="hidden" style="text-align:center;padding:14px;border:1px solid var(--line);border-radius:14px;background:#fff">
             ${upiQrUrl ? `<img src="${esc(upiQrUrl)}" alt="UPI Payment QR" width="160" height="160" style="display:block;margin:0 auto 8px;border-radius:8px"><small class="muted">Scan via any UPI app · <strong>${esc(upiId)}</strong> · ${fmt(total.grandTotal)}</small>` : `<small class="muted">Set your UPI ID in Settings → UPI Payment Settings to display a scannable QR code.</small>`}
           </div>
         </div>
         <div id="external-verify-wrap" class="hidden" style="margin-top:16px">
           <div class="notice warn" style="margin-bottom:12px">UPI/Card/Wallet settlements must be verified externally before recording.</div>
           ${check("I verified the external payment receipt", "paymentConfirmed", false)}
         </div>
         <p class="error-message" data-form-error role="alert"></p>
         <div class="form-actions">
           ${btn("Cancel", "close", "", "secondary")}
           <button type="submit" class="button" ${canSettle ? "" : "disabled"}>Record Settlement &amp; Generate Bill</button>
         </div>
       </form>`,
    );
  }
}
