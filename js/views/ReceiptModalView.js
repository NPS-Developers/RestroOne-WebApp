/**
 * Order Ticket Card, Order Detail & Thermal Receipt Modal Renderer
 */
import { appUrl } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { showModal } from "./ModalManager.js";
import { ago, badge, btn, dateStr, esc, fmt, formatOrderId, tableName } from "./UIPrimitives.js";

let lastRenderedReceipt = null;
const fmtPct = (v) => Number((Number(v) || 0).toFixed(2));

export function getLastRenderedReceipt() {
  return lastRenderedReceipt;
}

export function renderSummary(t) {
  const incl = t.inclusiveTax ? " Incl." : "";
  const halfRate = fmtPct((Number(t.taxRate) || 0) / 2);
  return `<div class="bill-summary">
    <div class="row"><span>${t.inclusiveTax ? "Item Total (Incl. Tax)" : "Subtotal"}</span><span>${fmt(t.inclusiveTax ? t.lineTotal : t.subtotal)}</span></div>
    ${t.discount ? `<div class="row"><span>Discount</span><span>- ${fmt(t.discount)}</span></div>` : ""}
    ${t.serviceCharge ? `<div class="row"><span>Service Charge</span><span>${fmt(t.serviceCharge)}</span></div>` : ""}
    <div class="row"><span>CGST (${halfRate}%${incl})</span><span>${fmt(t.cgst)}</span></div>
    <div class="row"><span>SGST (${halfRate}%${incl})</span><span>${fmt(t.sgst)}</span></div>
    <div class="row total"><span>Grand Total</span><span>${fmt(t.grandTotal)}</span></div>
  </div>`;
}

export function renderItemProgressPanel(o, activeSession) {
  if (o.paid || !["Kitchen", "Owner", "Manager", "Waiter"].includes(activeSession.role)) return "";
  return `<h3 style="margin-top:20px">Item Progress</h3><div class="stack">${o.items
    .map((i, idx) => {
      const rawItemStatus = String(i.itemStatus || "").toUpperCase();
      const status =
        rawItemStatus && rawItemStatus !== "PENDING"
          ? rawItemStatus
          : Number(i.readyQuantity || 0) >= Number(i.quantity || 1)
            ? "READY"
            : ["READY", "SERVED"].includes(o.status)
              ? o.status
              : o.status === "NEW"
                ? "PENDING"
                : o.status;
      const next = status === "PENDING" ? "PREPARING" : status === "PREPARING" ? "READY" : status === "READY" ? "SERVED" : "";
      const can =
        next === "SERVED"
          ? ["Waiter", "Owner", "Manager"].includes(activeSession.role)
          : ["Kitchen", "Owner", "Manager"].includes(activeSession.role);
      return `<div class="item-progress-row"><div><strong>${esc(i.name)}</strong><small>${i.quantity} ordered · ${i.readyQuantity || 0} ready</small></div>${badge(status)}<div class="row-start">${next && can ? btn(next === "PREPARING" ? "Prepare" : next === "READY" ? "Ready" : "Serve", "item-progress", JSON.stringify([o.id, i.id, next, idx]), "small") : ""}${["PENDING", "PREPARING"].includes(status) && ["Kitchen", "Owner", "Manager"].includes(activeSession.role) ? btn("Reject Item", "item-reject", JSON.stringify([o.id, i.id, idx]), "small danger") : ""}${!["REJECTED", "VOIDED", "SERVED"].includes(status) && ["Owner", "Manager", "Cashier", "Waiter"].includes(activeSession.role) ? btn("Void Item", "void-item", JSON.stringify([o.id, i.id, idx]), "small danger") : ""}</div></div>`;
    })
    .join("")}</div>`;
}

export function renderTicketCard(o, w, activeSession, kitchen = false, { inModal = false } = {}) {
  const badgeMeta = OrderModel.badgeInfo(o);
  const slaMins = Number(w.settings?.kotAlertMinutes) || 15;
  const elapsedMins = Math.floor((Date.now() - (o.createdAt || Date.now())) / 60000);
  const isSlaOverdue = ["NEW", "PREPARING"].includes(o.status) && !o.paid && elapsedMins >= slaMins;
  const canKitchenProgress = kitchen || ["Owner", "Manager"].includes(activeSession.role);
  const canSettle =
    !kitchen &&
    !o.paid &&
    !["REJECTED", "CANCELLED"].includes(o.status) &&
    (OrderModel.isDineIn(o)
      ? ["SERVED", "BILLING"].includes(o.sourceStatus)
      : ["READY", "SERVED", "BILLING"].includes(o.sourceStatus)) &&
    ["Cashier", "Owner", "Manager"].includes(activeSession.role);
  const tLabel = tableName(o, w);
  const metaLocation =
    tLabel.toLowerCase() === String(o.orderType || "").toLowerCase()
      ? tLabel
      : `${tLabel} · ${o.orderType}`;
  const maxPreviewItems = inModal ? o.items.length : 2;
  const visibleItems = o.items.slice(0, maxPreviewItems);
  const hiddenCount = Math.max(0, o.items.length - visibleItems.length);
  return `<article class="card ticket ${o.status.toLowerCase()}${o.paid ? " paid" : ""}${isSlaOverdue ? " sla-overdue" : ""}${inModal ? " ticket-modal-card" : ""}">
    <div class="row"><h3 style="margin:0">${esc(formatOrderId(o))}</h3><div class="row-start" style="gap:6px">${isSlaOverdue ? badge("DELAYED", "rejected") : ""}${badge(badgeMeta.label, badgeMeta.style)}</div></div>
    <div class="ticket-meta"><span>${esc(metaLocation)}</span><span>${ago(o.createdAt)}</span></div>
    <div class="ticket-lines">${visibleItems
      .map(
        (i) =>
          `<div class="ticket-line"><span><strong>${i.quantity}×</strong> ${esc(i.name)}${i.variant || i.addons.length ? `<small>${esc([i.variant, ...i.addons.map((a) => a.name)].filter(Boolean).join(", "))}</small>` : ""}</span>${i.note ? `<small class="muted">${esc(i.note)}</small>` : ""}${kitchen ? "" : `<strong>${fmt(OrderModel.calculateRowTotal(i.price, i.quantity))}</strong>`}</div>`,
      )
      .join("")}${hiddenCount ? `<div class="ticket-more-items">+${hiddenCount} more item${hiddenCount === 1 ? "" : "s"} · tap Details</div>` : ""}</div>
    ${inModal && o.note ? `<div class="ticket-note">${esc(o.note)}</div>` : ""}
    ${inModal && o.rejectionReason ? `<div class="ticket-note">Rejected: ${esc(o.rejectionReason)}</div>` : ""}
    ${!inModal && (o.note || o.rejectionReason) ? `<div class="ticket-note ticket-note-compact">${esc(o.rejectionReason ? `Rejected: ${o.rejectionReason}` : o.note)}</div>` : ""}
    <div class="row" style="margin-top:12px"><strong>${fmt(OrderModel.calculateTotals(o, w.settings).grandTotal)}</strong>${o.paid && String(badgeMeta.label || "").includes("PAID") ? "" : badge(o.paid ? "PAID" : "UNPAID", o.paid ? "paid" : "orange")}</div>
    <div class="ticket-footer">
      ${inModal ? "" : btn("Details", "order-detail", o.id, "small secondary")}
      ${canKitchenProgress && o.status === "NEW" ? btn("Accept & Prepare", "transition", o.id + ":PREPARING", "small") + (kitchen && !o.paid ? btn("Reject", "reject-order", o.id, "small danger") : "") : ""}
      ${canKitchenProgress && o.status === "PREPARING" ? btn("Ready to Serve", "transition", o.id + ":READY", "small") : ""}
      ${o.status === "READY" && ["Waiter", "Owner", "Manager"].includes(activeSession.role) ? btn("Mark as Served", "transition", o.id + ":SERVED", "small") : ""}
      ${canSettle ? btn("Settle Bill", "settle", o.id, "small") : ""}
      ${o.paid ? btn("Receipt", "receipt", o.id, "small secondary") : ""}
      ${o.paid && !OrderModel.isDineIn(o) && o.sourceStatus !== "COMPLETED" && ["Owner", "Manager", "Cashier"].includes(activeSession.role) ? btn("Confirm Hand Over", "handover", o.id, "small") : ""}
    </div>
  </article>`;
}

export function showOrderDetailModal(o, w, activeSession) {
  const isKitchen = activeSession.role === "Kitchen";
  showModal(
    `Order ${formatOrderId(o)}`,
    `${renderTicketCard(o, w, activeSession, isKitchen, { inModal: true })}
     <div class="review-row"><span>Customer</span><span>${esc(o.customerName || "Walk-in")}</span></div>
     <div class="review-row"><span>Ordered At</span><span>${dateStr(o.createdAt)}</span></div>
     ${renderItemProgressPanel(o, activeSession)}
     ${renderSummary(OrderModel.calculateTotals(o, w.settings))}
     <div class="form-actions">
       ${!o.paid && !["CANCELLED", "REJECTED"].includes(o.status) && ["Owner", "Manager", "Waiter", "Cashier"].includes(activeSession.role) ? btn("Add Items", "append-order", o.id, "secondary") : ""}
       ${["READY", "SERVED"].includes(o.status) && !o.paid && ["Owner", "Manager", "Waiter"].includes(activeSession.role) ? btn("Generate Bill", "request-bill", o.id) : ""}
       ${o.status === "NEW" && !o.paid && ["Owner", "Manager", "Cashier", "Waiter"].includes(activeSession.role) ? btn("Cancel Order", "cancel-order", o.id, "danger") : ""}
     </div>`,
  );
}

export function showReceiptModal(o, w, { settledJustNow = false } = {}) {
  if (!o?.paid) throw new Error("Settle the order before printing");
  const s = o.receiptSettings || w.settings;
  const t = OrderModel.calculateTotals(o, w.settings);

  const tableLabel = tableName(o, w);
  const waiterName = o.waiterName || o.orderedBy || o.staffName || "";
  const cleanPrefix = String(s.receiptPrefix || "").replace(/-+$/, "");
  const cleanOrd = formatOrderId(o).replace(/^#/, "");
  const billNo = cleanPrefix ? `${cleanPrefix}-${cleanOrd}` : `#${cleanOrd}`;
  const incl = t.inclusiveTax ? " Incl." : "";

  const paperClass = s.paperSize === "58mm" ? " receipt-58mm" : s.paperSize === "A4" ? " receipt-a4" : "";
  const tplSlug = String(s.billTemplate || "Classic Thermal").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const fontFamSlug = String(s.billFontFamily || "").includes("Sans")
    ? " receipt-ff-sans"
    : String(s.billFontFamily || "").includes("Serif")
      ? " receipt-ff-serif"
      : "";
  const alignClass = s.billHeaderAlign === "Left" ? " receipt-align-left" : "";
  const logoSizeClass = s.billLogoSize === "Small" ? " receipt-logo-sm" : s.billLogoSize === "Large" ? " receipt-logo-lg" : "";
  const fontClass = s.printerFontSize === "Compact" ? " receipt-font-compact" : s.printerFontSize === "Large" ? " receipt-font-large" : "";
  const showRate = s.showRateColumn !== false;
  const divLine =
    s.billDividerStyle === "Dotted"
      ? "................................"
      : s.billDividerStyle === "Solid"
        ? "________________________________"
        : s.billDividerStyle === "Double"
          ? "================================"
          : "--------------------------------";
  const accentStyle = s.billAccentColor ? `style="--receipt-accent:${esc(s.billAccentColor)}"` : "";
  const billTitle = s.billTitle || "TAX INVOICE";
  const upiQrUrl =
    s.showUpiQrOnReceipt !== false && s.upiId
      ? `https://api.qrserver.com/v1/create-qr-code/?size=110x110&data=${encodeURIComponent(`upi://pay?pa=${s.upiId}&pn=${s.upiPayeeName || s.restaurantName || "MultiRestro"}&am=${Number(t.grandTotal || 0).toFixed(2)}&cu=INR`)}`
      : "";
  lastRenderedReceipt = { order: o, workspace: w };
  const connMode = s.printerConnection || "Browser Print";

  showModal(
    settledJustNow ? "Bill Generated Successfully" : `Thermal Receipt · ${formatOrderId(o)}`,
    `<article class="receipt thermal-receipt receipt-tpl-${esc(tplSlug)}${fontFamSlug}${paperClass}${alignClass}${logoSizeClass}${fontClass}" id="thermal-receipt" ${accentStyle}>
      <header class="receipt-header">
        ${s.showLogo ? `<img src="${esc(s.logoUrl || appUrl("assets/images/app_logo.jpeg"))}" alt="Logo" class="receipt-logo">` : ""}
        <h2 class="receipt-restaurant-name">${esc(s.restaurantName)}</h2>
        ${billTitle ? `<p class="receipt-bill-title">${esc(billTitle)}</p>` : ""}
        ${s.receiptHeader ? `<p class="receipt-tagline">${esc(s.receiptHeader)}</p>` : ""}
        ${s.billSubHeader ? `<p class="receipt-tagline">${esc(s.billSubHeader)}</p>` : ""}
        ${s.address ? `<p class="receipt-address">${esc(s.address)}</p>` : ""}
        ${s.phone ? `<p class="receipt-phone">Tel: ${esc(s.phone)}</p>` : ""}
        ${s.showGstinOnReceipt !== false && s.gstin ? `<p class="receipt-gstin">GSTIN: ${esc(s.gstin)}</p>` : ""}
        ${s.showGstinOnReceipt !== false && s.fssai ? `<p class="receipt-fssai">FSSAI: ${esc(s.fssai)}</p>` : ""}
      </header>
      <div class="receipt-divider">${divLine}</div>
      <div class="receipt-meta">
        <div class="receipt-meta-row"><span>Bill No:</span><span>${esc(billNo)}</span></div>
        <div class="receipt-meta-row"><span>Date/Time:</span><span>${dateStr(o.paidAt)}</span></div>
        <div class="receipt-meta-row"><span>Table:</span><span>${esc(tableLabel)}</span></div>
        ${waiterName && s.showWaiterName !== false ? `<div class="receipt-meta-row"><span>Waiter:</span><span>${esc(waiterName)}</span></div>` : ""}
        <div class="receipt-meta-row"><span>Order Type:</span><span>${esc(o.orderType || "Dine In")}</span></div>
        ${s.showCustomer && o.customerName ? `<div class="receipt-meta-row"><span>Customer:</span><span>${esc(o.customerName)}</span></div>` : ""}
        ${s.showCustomer && o.customerPhone ? `<div class="receipt-meta-row"><span>Mobile:</span><span>${esc(o.customerPhone)}</span></div>` : ""}
      </div>
      <div class="receipt-divider">${divLine}</div>
      <table class="receipt-items">
        <thead>
          <tr>
            <th class="item-col-name">Item</th>
            <th class="item-col-qty">Qty</th>
            ${showRate ? `<th class="item-col-rate">Rate</th>` : ""}
            <th class="item-col-amt">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${o.items.map((i) => {
            const lineTotal = OrderModel.calculateRowTotal(i.price, i.quantity);
            return `<tr>
              <td class="item-col-name">
                ${esc(i.name)}
                ${i.variant ? `<br><span class="receipt-variant">${esc(i.variant)}</span>` : ""}
                ${i.addons && i.addons.length ? `<br><span class="receipt-variant">${esc(i.addons.map((a) => a.name).join(", "))}</span>` : ""}
                ${s.showBillItemNotes && i.notes ? `<br><span class="receipt-variant">Note: ${esc(i.notes)}</span>` : ""}
              </td>
              <td class="item-col-qty">${i.quantity}</td>
              ${showRate ? `<td class="item-col-rate">${fmt(i.price)}</td>` : ""}
              <td class="item-col-amt">${fmt(lineTotal)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
      <div class="receipt-divider">${divLine}</div>
      <div class="receipt-totals">
        <div class="receipt-total-row"><span>${t.inclusiveTax ? "Taxable Base" : "Subtotal"}</span><span>${fmt(t.subtotal)}</span></div>
        ${t.discount ? `<div class="receipt-total-row"><span>Discount</span><span>- ${fmt(t.discount)}</span></div>` : ""}
        ${t.serviceCharge ? `<div class="receipt-total-row"><span>Service Charge</span><span>${fmt(t.serviceCharge)}</span></div>` : ""}
        ${s.showTaxBreakup !== false ? `<div class="receipt-total-row"><span>CGST (${fmtPct((Number(t.taxRate) || 0) / 2)}%${incl})</span><span>${fmt(t.cgst)}</span></div>
        <div class="receipt-total-row"><span>SGST (${fmtPct((Number(t.taxRate) || 0) / 2)}%${incl})</span><span>${fmt(t.sgst)}</span></div>` : ""}
      </div>
      <div class="receipt-divider">================================</div>
      <div class="receipt-grand-total">
        <span>GRAND TOTAL</span>
        <span>${fmt(t.grandTotal)}</span>
      </div>
      <div class="receipt-divider">================================</div>
      <div class="receipt-payment">
        <div class="receipt-total-row receipt-payment-method"><span>Payment Mode</span><span>${esc(o.paymentMethod || "Cash")} ✓ PAID</span></div>
        ${(o.paymentMethod || "Cash") === "Cash" && o.received > 0 ? `
          <div class="receipt-total-row"><span>Received</span><span>${fmt(o.received)}</span></div>
          <div class="receipt-total-row"><span>Change</span><span>${fmt(o.change)}</span></div>
        ` : ""}
      </div>
      <div class="receipt-divider">${divLine}</div>
      ${upiQrUrl ? `<div class="receipt-upi-qr"><img src="${esc(upiQrUrl)}" alt="UPI Payment QR" width="96" height="96"><small>Scan &amp; Pay via UPI (${esc(s.upiId)})</small></div>` : ""}
      ${s.receiptFooter ? `<p class="receipt-footer-msg">${esc(s.receiptFooter)}</p>` : ""}
      ${s.billSocialHandle ? `<p class="receipt-social-line">${esc(s.billSocialHandle)}</p>` : ""}
      ${s.billTerms ? `<p class="receipt-terms">${esc(s.billTerms)}</p>` : ""}
      <p class="receipt-footer-brand">Thank you for dining with us!</p>
      ${s.showPoweredBy !== false ? `<p class="receipt-footer-brand" style="font-size:9px;margin-top:4px">Powered by MultiRestro POS</p>` : ""}
    </article>
    <div class="form-actions print-actions">
      ${btn("Close", "close", "", "secondary")}
      ${connMode !== "Browser Print" ? btn("Browser / PDF", "print-browser", "", "secondary") : ""}
      ${btn(connMode !== "Browser Print" ? `🖨 Print (${connMode})` : `🖨 Print Receipt (${s.paperSize || "80mm"})`, "print", "", "", "export")}
    </div>`,
    true,
  );
}
