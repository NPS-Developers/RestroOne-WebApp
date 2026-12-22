/**
 * Kitchen Display System (KDS) View (`/pages/operations/kds.html`)
 * Pure UI rendering & rejection modals — NO Firestore/Cloud Function calls.
 */
import { OrderModel } from "../models/OrderModel.js";
import {
  chips,
  empty,
  esc,
  formActions,
  heading,
  matches,
  mountWorkspaceShell,
  orderTypeChips,
  renderTicketCard,
  renderWithSearchFocus,
  searchBar,
  showModal,
  tableName,
} from "./UIHelper.js";

export class KDSView {
  static render({ session, snapshot, workspace, allowedViews, filter, typeFilter = "All", query }) {
    const root = document.querySelector("#root");
    if (!root || !session) return;

    renderWithSearchFocus(() => {
      const statusMatched = workspace.orders.filter(
        (o) =>
          (filter === "All" ? ["NEW", "PREPARING", "READY"].includes(o.status) : o.status === filter) &&
          matches(query, o.id, tableName(o, workspace), o.items.map((i) => i.name).join(" ")),
      );
      const list = statusMatched.filter((o) => OrderModel.matchesTypeFilter(o, typeFilter));

      const slaMins = Number(workspace.settings?.kotAlertMinutes) || 15;
      const newCount = workspace.orders.filter((o) => o.status === "NEW").length;
      const prepCount = workspace.orders.filter((o) => o.status === "PREPARING").length;
      const readyCount = workspace.orders.filter((o) => o.status === "READY").length;
      const delayedCount = workspace.orders.filter(
        (o) => ["NEW", "PREPARING"].includes(o.status) && !o.paid && Math.floor((Date.now() - (o.createdAt || Date.now())) / 60000) >= slaMins,
      ).length;

      const body =
        heading("Kitchen Display System (KDS)", "Accept incoming KOTs, track preparation items, and mark orders ready.") +
        `<div class="kds-summary-strip">
          <button type="button" class="kds-stat-pill blue" data-action="filter" data-id="NEW"><span>New KOTs</span><strong>${newCount}</strong></button>
          <button type="button" class="kds-stat-pill amber" data-action="filter" data-id="PREPARING"><span>Preparing</span><strong>${prepCount}</strong></button>
          <button type="button" class="kds-stat-pill green" data-action="filter" data-id="READY"><span>Ready to Serve</span><strong>${readyCount}</strong></button>
          <button type="button" class="kds-stat-pill red" data-action="filter" data-id="All"><span>Delayed (&ge;${slaMins}m)</span><strong>${delayedCount}</strong></button>
        </div>
        <div class="toolbar">${chips(["All", "NEW", "PREPARING", "READY", "REJECTED"], "filter", filter)}<div class="toolbar-end">${searchBar("Search tickets or items…", query)}</div></div>
        <div class="toolbar">${orderTypeChips(statusMatched, typeFilter)}<div class="toolbar-end"><small class="muted">${list.length} ${list.length === 1 ? "ticket" : "tickets"}</small></div></div>
        <div class="grid grid-3 kds-tickets-grid">${list.map((o) => renderTicketCard(o, workspace, session, true)).join("")}</div>
        ${list.length ? "" : empty("All caught up! No tickets to prepare right now.", "chef")}`;

      mountWorkspaceShell(session, snapshot, workspace, "kitchen", allowedViews, body);
    });
  }

  static renderRejectionReasons() {
    const reasons = ["Item Out of Stock", "Kitchen Capacity Full", "Custom Reason"];
    return `<div class="rejection-reason-list">
      <span style="display:block;font-size:12px;color:var(--muted);margin-bottom:6px">Select Rejection Reason</span>
      ${reasons
        .map(
          (r, idx) =>
            `<label class="rejection-reason-option"><input type="radio" name="reasonPreset" value="${esc(r)}" ${idx === 0 ? "checked" : ""}><span>${esc(r)}</span></label>`,
        )
        .join("")}
      <label class="custom-reason-wrap" hidden style="margin-top:8px">Custom Reason Details
        <textarea name="reason" maxlength="300" placeholder="Enter reason for rejection…"></textarea>
      </label>
    </div>`;
  }

  static openRejectOrderModal(orderId) {
    showModal(
      "Reject Order",
      `<form data-form="reject" data-id="${esc(orderId)}">${KDSView.renderRejectionReasons()}${formActions("Reject Order")}</form>`,
    );
  }

  static openRejectItemModal(orderId, lineId, itemIdx) {
    showModal(
      "Reject Selected Item",
      `<form data-form="item-reject" data-id="${esc(JSON.stringify([orderId, lineId, itemIdx]))}">${KDSView.renderRejectionReasons()}${formActions("Reject Item")}</form>`,
    );
  }
}
