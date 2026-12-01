/**
 * Kitchen Display System (KDS) View (`kds.html`)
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
  orderTypeChips,
  renderShell,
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

      const body =
        heading("Kitchen Display System (KDS)", "Accept incoming KOTs, track preparation items, and mark orders ready.") +
        `<div class="toolbar">${chips(["All", "NEW", "PREPARING", "READY", "REJECTED"], "filter", filter)}${searchBar("Search tickets or items…", query)}</div>
         <div class="toolbar">${orderTypeChips(statusMatched, typeFilter)}</div>
         <div class="grid grid-3">${list.map((o) => renderTicketCard(o, workspace, session, true)).join("")}</div>
         ${list.length ? "" : empty("All caught up! No tickets to prepare right now.", "chef")}`;

      root.innerHTML = renderShell(session, snapshot, workspace, "kitchen", allowedViews, body);
    });
  }

  static openRejectOrderModal(orderId) {
    showModal(
      "Reject Order",
      `<form data-form="reject" data-id="${esc(orderId)}"><label>Reason for Rejection<textarea name="reason" required maxlength="300"></textarea></label>${formActions("Reject Order")}</form>`,
    );
  }

  static openRejectItemModal(orderId, lineId, itemIdx) {
    showModal(
      "Reject Selected Item",
      `<form data-form="item-reject" data-id="${esc(JSON.stringify([orderId, lineId, itemIdx]))}"><label>Reason<textarea name="reason" required maxlength="300"></textarea></label>${formActions("Reject Item")}</form>`,
    );
  }
}
