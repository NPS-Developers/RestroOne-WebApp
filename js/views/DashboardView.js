/**
 * Dashboard & Manager Workspace View Rendering (`dashboard.html`)
 * Pure UI templates & modal dialogs — NO Firestore/Cloud Function calls.
 */
import { OrderModel } from "../models/OrderModel.js";
import {
  VIEW_META,
  ago,
  badge,
  btn,
  check,
  chips,
  dataTable,
  dateStr,
  empty,
  esc,
  field,
  fmt,
  formActions,
  formatOrderId,
  heading,
  icon,
  matches,
  metricCard,
  orderTypeChips,
  renderTicketCard,
  searchBar,
  select,
  showModal,
  tableName,
} from "./UIHelper.js";

export class DashboardView {
  static renderRecentActivity(snapshot, session) {
    return `<article class="card"><div class="card-header"><h2>Recent Activity</h2><button class="inline-link" data-view="logs">View All →</button></div>${
      snapshot.logs
        .filter((l) => session.role === "Admin" || l.restaurantId === snapshot.activeRestaurantId)
        .slice(0, 4)
        .map(
          (l) =>
            `<div class="activity-row"><span class="dot"></span><div><p>${esc(l.message)}</p><small>${esc(l.actor)} · ${ago(l.createdAt)}</small></div></div>`,
        )
        .join("") || empty("No recent actions", "logs")
    }</article>`;
  }

  static renderOverview({ session, snapshot, workspace, metrics, trendBars, shiftTotals }) {
    const count = (status) => workspace.orders.filter((o) => o.status === status).length;
    if (session.role === "Admin") {
      return (
        heading("Welcome back, Admin", "Here’s what’s happening with your restaurant network today.") +
        `<div class="grid grid-3">
          ${metricCard("Total Restaurants", snapshot.restaurants.length, "All registered outlets", "restaurant")}
          ${metricCard("Active Restaurants", snapshot.restaurants.filter((r) => !["DISABLED", "DELETED", "SUSPENDED"].includes(r.status)).length, "Currently enabled", "check_circle", "green")}
          ${metricCard("Disabled Restaurants", snapshot.restaurants.filter((r) => r.status === "DISABLED").length, "Inactive outlets", "lock", "orange")}
        </div>
        <div style="margin-top:20px">${DashboardView.renderRecentActivity(snapshot, session)}</div>`
      );
    }

    const max = Math.max(1, ...trendBars.map((b) => b.value));
    const isOpen = workspace.settings.isOpen !== false;
    const statusControl = ["Owner", "Manager"].includes(session.role)
      ? btn(isOpen ? "Status: OPEN" : "Status: CLOSED", "toggle-open-status", "", isOpen ? "secondary" : "danger")
      : badge(isOpen ? "OPEN" : "CLOSED", isOpen ? "open" : "closed");

    return (
      heading(
        `Welcome back, ${session.role}`,
        `${workspace.settings.restaurantName} · Synced live via Firestore.`,
        `<div class="row-start">${statusControl}${btn("New Order", "new-order", "", "", "add")}</div>`,
      ) +
      `<h2 class="section-title">Today's Overview</h2>
       <div class="grid grid-4">
         ${metricCard("Today's Sales", fmt(metrics.sales), `${metrics.paid.length} settled bills today`, "payments", "green")}
         ${metricCard("Active Orders", metrics.active.length, `${count("PREPARING")} preparing in kitchen`, "chef", "purple")}
         ${metricCard("Tables Occupied", `${metrics.occupied}/${workspace.tables.length}`, "Live floor occupancy", "table", "orange")}
         ${metricCard("Low Stock Items", metrics.lowStockCount, `${workspace.inventory.length} tracked inventory items`, "inventory", metrics.lowStockCount ? "orange" : "green")}
       </div>
       <div class="grid dashboard-columns">
         <div class="stack">
           <article class="card">
             <div class="card-header"><h2>Sales Trend</h2><small>Last 7 days</small></div>
             <div class="chart-axis"><span>Settled sales</span><span>${fmt(metrics.sales)} today · Avg ${fmt(metrics.paid.length ? metrics.sales / metrics.paid.length : 0)}</span></div>
             <div class="trend-chart">${trendBars.map((b) => `<div class="trend-column"><span class="bar" style="height:${Math.max(2, (b.value / max) * 145)}px" title="${fmt(b.value)}"></span><small>${esc(b.label)}</small></div>`).join("")}</div>
             <div class="shift-grid">${shiftTotals.map(([label, total]) => `<div>${esc(label)}<strong>${fmt(total)}</strong></div>`).join("")}</div>
           </article>
           <article class="card">
             <div class="card-header"><h2>Orders Summary</h2><button class="inline-link" data-view="orders">View All →</button></div>
             <div class="summary-grid">${["NEW", "PREPARING", "READY", "SERVED", "CANCELLED"]
               .map(
                 (st) =>
                   `<div>${badge(st === "PREPARING" ? "Kitchen" : st === "CANCELLED" ? "Cancel" : st, st.toLowerCase())}<strong>${count(st)}</strong><small>${st === "PREPARING" ? "In Kitchen" : st.toLowerCase()}</small></div>`,
               )
               .join("")}</div>
           </article>
         </div>
         <div class="stack">
           <article class="card">
             <div class="card-header"><h2>Live Kitchen</h2><small>${metrics.active.length} active</small></div>
             ${
               metrics.active
                 .slice(0, 3)
                 .map(
                   (o) =>
                     `<div class="activity-row"><span class="icon-tile purple">${icon("chef")}</span><div style="flex:1"><div class="row"><p>${esc(formatOrderId(o))}</p>${badge(o.status)}</div><small>${esc(tableName(o, workspace))} · ${o.items.reduce((n, i) => n + i.quantity, 0)} items · ${ago(o.createdAt)}</small></div></div>`,
                 )
                 .join("") || empty("No active kitchen tickets", "chef")
             }
           </article>
           ${DashboardView.renderRecentActivity(snapshot, session)}
         </div>
       </div>
       <h2 class="section-title">Quick Actions</h2>
       <div class="quick-actions">${[
         ["pos", "New Order (POS)", "add", "purple"],
         ["tables", "Manage Tables", "table", "orange"],
         ["kitchen", "Kitchen Display", "chef", "green"],
         ["billing", "Cashier Billing", "payments", ""],
       ]
         .map(
           ([target, label, ic, c]) =>
             `<button class="quick-action" data-view="${target}"><span class="icon-tile ${c}">${icon(ic)}</span>${esc(label)}</button>`,
         )
         .join("")}</div>`
    );
  }

  static renderTables({ workspace, session, floor, filter, query }) {
    const list = workspace.tables.filter(
      (t) =>
        (floor === "All" || t.floor === floor) &&
        (filter === "All" || t.status === filter) &&
        matches(query, t.name, t.floor, t.type),
    );
    return (
      heading(
        "Floor & Tables",
        "Manage floor tables, reservations and active orders.",
        `<div class="row-start">${["Owner", "Manager"].includes(session.role) ? btn("Add Floor", "add-floor", "", "secondary", "add") + btn("Add Table", "edit-table", "", "", "add") : ""}</div>`,
      ) +
      `<div class="toolbar">${chips(["All", ...workspace.floors], "floor", floor)}${searchBar("Search table or floor…", query)}</div>
       <div class="toolbar">${chips(["All", "FREE", "OCCUPIED", "BILLING", "RESERVED"], "filter", filter)}<small class="muted">${list.length} tables · ${workspace.tables.reduce((s, t) => s + t.seats, 0)} seats total</small></div>
       <div class="grid grid-4">${list
         .map((t) => {
           const status = t.status;
           const o = workspace.orders.find((ord) => ord.tableId === t.id && !ord.paid && !["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(ord.sourceStatus));
           return `<article class="card table-card ${status.toLowerCase()}">
             <div class="row"><span class="icon-tile ${status === "FREE" ? "green" : status === "RESERVED" ? "orange" : ""}">${icon("table")}</span>${badge(status)}</div>
             <h3>${esc(t.name)}</h3>
             <p>${esc(t.floor)} · ${t.seats} seats · ${esc(t.type)}</p>
             ${
               t.reservation
                 ? `<small class="muted">Reserved for ${esc(t.reservation.customerName)}</small>`
                 : o
                   ? `<small class="muted">${esc(formatOrderId(o))} · ${fmt(OrderModel.calculateTotals(o, workspace.settings).grandTotal)}</small>`
                   : ""
             }
             <div class="table-actions">
               ${(status === "FREE" || status === "RESERVED") && ["Owner", "Manager", "Waiter"].includes(session.role) ? btn("New Order", "table-order", t.id, "small") : ""}
               ${o ? btn("View Order", "order-detail", o.id, "small secondary") : ""}
               ${status === "FREE" ? btn("Reserve", "reserve", t.id, "small secondary") : ""}
               ${status === "RESERVED" ? btn("Release", "release-table", t.id, "small secondary") : ""}
               ${["Owner", "Manager", "Waiter"].includes(session.role) ? btn("Table QR", "table-qr", t.id, "small secondary") : ""}
               ${["Owner", "Manager"].includes(session.role) ? btn("Edit", "edit-table", t.id, "small secondary") + (status === "FREE" ? btn("Delete", "delete-table", t.id, "small danger") : "") : ""}
             </div>
           </article>`;
         })
         .join("")}</div>
       ${list.length ? "" : empty("No tables match this filter", "table")}`
    );
  }

  static openTableQRModal(table, restaurantId) {
    const floorId = table.floorId || "default_floor";
    const floorName = table.floor || "Ground Floor";
    const relativePath = `customer-order.html?restaurantId=${encodeURIComponent(restaurantId)}&floorId=${encodeURIComponent(floorId)}&tableId=${encodeURIComponent(table.id)}&tableName=${encodeURIComponent(table.name)}&floorName=${encodeURIComponent(floorName)}`;
    const fullUrl = new URL(relativePath, window.location.href).href;
    const qrImgSrc = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=10&data=${encodeURIComponent(fullUrl)}`;

    showModal(
      `Table QR Code · ${table.name}`,
      `<div style="display:flex;flex-direction:column;align-items:center;gap:16px;text-align:center">
         <p class="muted" style="margin:0">Table: <strong>${esc(table.name)}</strong> • Floor: <strong>${esc(floorName)}</strong></p>
         <div style="padding:16px;background:#ffffff;border-radius:16px;display:inline-flex;align-items:center;justify-content:center;margin:0 auto">
           <img id="table-qr-img" src="${esc(qrImgSrc)}" crossorigin="anonymous" alt="QR code for ${esc(table.name)}" width="220" height="220" style="display:block">
         </div>
         <div class="form-actions" style="justify-content:center;width:100%;margin-top:4px">
           ${btn("Download QR", "download-table-qr", table.id, "secondary", "export")}
           <a class="button" href="${esc(relativePath)}" target="_blank" rel="noopener" data-action="preview-table-qr">👁️ Preview Customer View</a>
         </div>
       </div>`,
    );
  }

  static renderOrders({ workspace, session, filter, typeFilter = "All", query }) {
    const statusMatched = workspace.orders.filter(
      (o) => (filter === "All" || o.status === filter) && matches(query, o.id, tableName(o, workspace), o.customerName),
    );
    const list = statusMatched.filter((o) => OrderModel.matchesTypeFilter(o, typeFilter));
    return (
      heading("Active Orders", "Track every order from acceptance to table service.", btn("New Order", "new-order", "", "", "add")) +
      `<div class="toolbar">${searchBar("Search orders, tables or customers…", query)}${chips(["All", "NEW", "PREPARING", "READY", "SERVED", "BILLING", "REJECTED", "CANCELLED"], "filter", filter)}</div>
       <div class="toolbar">${orderTypeChips(statusMatched, typeFilter)}</div>
       <div class="grid grid-3">${list.map((o) => renderTicketCard(o, workspace, session)).join("")}</div>
       ${list.length ? "" : empty("No orders match this view", "waiter")}`
    );
  }

  static renderReports({ workspace, paidOrders, filter }) {
    const totals = paidOrders.map((o) => OrderModel.calculateTotals(o, workspace.settings));
    const sum = (key) => totals.reduce((s, t) => s + t[key], 0);
    const foods = {};
    paidOrders.forEach((o) => o.items.forEach((i) => (foods[i.name] = (foods[i.name] || 0) + i.quantity)));
    return (
      heading("Reports & Analytics", "Revenue, taxes and payment breakdown from settled bills.", btn("Export CSV", "export-reports", "", "secondary", "export")) +
      `<div class="toolbar">${chips(["All", "Today", "7 Days", "30 Days"], "filter", filter)}</div>
       <div class="grid grid-4">
         ${metricCard("Net Collections", fmt(sum("grandTotal")), `${paidOrders.length} settled bills`, "payments", "green")}
         ${metricCard("Average Bill", fmt(paidOrders.length ? sum("grandTotal") / paidOrders.length : 0), "Per settled order", "analytics")}
         ${metricCard("Total GST", fmt(sum("tax")), "CGST + SGST", "restaurant", "purple")}
         ${metricCard("Total Discounts", fmt(sum("discount")), "Applied to bills", "payments", "orange")}
       </div>
       <div class="grid grid-2" style="margin-top:20px">
         <article class="card"><h2>Payment Breakdown</h2>${["Cash", "UPI", "Card", "Wallet"]
           .map(
             (method) =>
               `<div class="review-row"><span>${method}</span><strong>${fmt(paidOrders.filter((o) => o.paymentMethod === method).reduce((s, o) => s + OrderModel.calculateTotals(o, workspace.settings).grandTotal, 0))}</strong></div>`,
           )
           .join("")}</article>
         <article class="card"><h2>Top Selling Items</h2>${
           Object.entries(foods)
             .sort((a, b) => b[1] - a[1])
             .slice(0, 5)
             .map(([name, n]) => `<div class="review-row"><span>${esc(name)}</span><strong>${n} sold</strong></div>`)
             .join("") || empty("Settle bills to see item sales", "analytics")
         }</article>
       </div>`
    );
  }

  static renderLogs({ snapshot, session, query }) {
    const list = snapshot.logs.filter(
      (l) => (session.role === "Admin" || l.restaurantId === snapshot.activeRestaurantId) && matches(query, l.message, l.actor),
    );
    return (
      heading("Activity Logs", "Monitor workspace actions and order updates.", btn("Export Logs", "export-logs", "", "secondary", "export")) +
      `<div class="toolbar">${searchBar("Search actions or users…", query)}</div>` +
      dataTable(
        ["Action", "User", "Time"],
        list.map((l) => `<tr><td>${esc(l.message)}</td><td>${esc(l.actor)}</td><td>${dateStr(l.createdAt)}</td></tr>`),
      )
    );
  }

  static renderRestaurants({ snapshot, filter, query }) {
    return (
      heading("All Restaurants", "Manage linked outlets and restaurant workspaces.") +
      `<div class="toolbar">${chips(["All", "ACTIVE", "OPEN", "CLOSED", "DISABLED", "DELETED"], "filter", filter)}${searchBar("Search restaurants…", query)}</div>
       <div class="grid grid-3">${snapshot.restaurants
         .filter((r) => (filter === "All" ? r.status !== "DELETED" : r.status === filter) && matches(query, r.name, r.owner))
         .map(
           (r) =>
             `<article class="card"><div class="row"><span class="icon-tile purple">${icon("restaurant")}</span>${badge(r.status)}</div><h3 style="margin-top:18px">${esc(r.name)}</h3><p class="muted" style="font-size:12px">Owner: ${esc(r.owner)}<br>Created ${dateStr(r.createdAt)}</p><div class="row-start" style="flex-wrap:wrap">${!["DISABLED", "DELETED", "SUSPENDED"].includes(r.status) ? btn("Launch Restaurant", "launch-restaurant", r.id, "small") : ""}</div></article>`,
         )
         .join("")}</div>`
    );
  }

  static renderSettings() {
    const rows = [
      ["Restaurant & Business Profile", "Restaurant details, contact and identity", "restaurant", "business"],
      ["Sales Tax", "CGST / SGST and inclusive or exclusive prices", "analytics", "tax"],
      ["Service Charge", "Percentage, dine-in rules and tax application", "payments", "service"],
      ["Receipt & Bill Layout", "Bill prefix, customer details and receipt footer", "menu", "receipt"],
      ["UPI Payment Settings", "Save your UPI identity for billing", "payments", "upi"],
      ["Kitchen & Order Rules", "Order lifecycle and role access rules", "chef", "rules"],
    ];
    return (
      heading("Settings", "Configure billing and operating preferences.") +
      `<article class="card" style="max-width:850px;padding:0">${rows
        .map(
          ([title, sub, ic, k]) =>
            `<button class="settings-row" style="background:none;border:0;width:100%;text-align:left" data-action="settings" data-id="${k}"><span class="icon-tile">${icon(ic)}</span><div style="flex:1"><h3>${title}</h3><p>${sub}</p></div><span class="muted">→</span></button>`,
        )
        .join("")}</article>`
    );
  }

  static renderProfile({ session, workspace }) {
    return (
      heading("Profile Settings", "Verified account and restaurant access.") +
      `<article class="card" style="max-width:620px">
        <div class="row-start">
          <span class="avatar" style="width:60px;height:60px">${esc(session.role.slice(0, 2))}</span>
          <div><h2 style="margin:0">${esc(session.name)}</h2><p class="muted" style="margin:6px 0 0;font-size:12px">${esc(session.role)} · ${esc(workspace.settings.restaurantName)}</p></div>
        </div>
        <div class="notice" style="margin-top:24px">Signed in through Firebase Auth. Restaurant access follows your linked account.</div>
        <div class="row-start">${btn("Sign Out", "logout", "", "danger", "logout")}</div>
      </article>`
    );
  }

  static renderSubscription({ workspace }) {
    return (
      heading("Subscription & Plans", "Plan overview synced with your restaurant account.") +
      `<div class="notice warn">Paid plans and entitlements are verified by the RestroOne backend and managed through your RestroOne Android app.</div>
       <div class="grid grid-3">${[
         ["Free Trial", "30 days", ["Full restaurant workspace", "Tables, menu and live KDS", "Synced with Firebase backend"]],
         ["Monthly", "Monthly billing", ["Continue restaurant operations", "Features supplied by backend", "Managed in RestroOne app"]],
         ["Yearly", "Annual billing", ["Annual restaurant access", "Features supplied by backend", "Managed in RestroOne app"]],
       ]
         .map(
           ([name, term, features]) =>
             `<article class="card plan-card ${workspace.plan === name ? "selected" : ""}">${badge(name === "Free Trial" ? "STARTER" : "OWNER PASS", "orange")}<h3>${name}</h3><div class="plan-price">${name === "Free Trial" ? "Free" : "—"} <small>${term}</small></div><small class="muted">${name === "Free Trial" ? "Starter trial" : "Synced from backend"}</small><ul>${features.map((f) => `<li>${f}</li>`).join("")}</ul></article>`,
         )
         .join("")}</div>`
    );
  }

  static renderHelp() {
    return (
      heading("Help & Support", "RestroOne Web · Live Restaurant Workspace") +
      `<article class="card" style="max-width:800px">
        <h2>How the workspace works</h2>
        <p class="muted">Orders, kitchen tickets, table statuses, staff accounts, and settlements sync 1:1 with the RestroOne Android app on Firebase project <code>masterdashboard-836dd</code>.</p>
        ${[
          ["Waiter / Cashier (pos.html)", "Table → menu → KOT"],
          ["Kitchen (kds.html)", "New → preparing → ready"],
          ["Waiter", "Ready → served"],
          ["Cashier (billing.html)", "Review bill → record settlement → print receipt"],
        ]
          .map(([a, b]) => `<div class="review-row"><span>${a}</span><span>${b}</span></div>`)
          .join("")}
      </article>`
    );
  }

  static openTableModal(record, workspace) {
    const id = record?.id || "";
    const fields = `${field("Table Name *", "name", record.name, "text", 'required maxlength="40"')}${select("Floor *", "floor", workspace.floors, record.floor || workspace.floors[0])}${field("Capacity (Seats) *", "seats", record.seats || 4, "number", 'required min="1" max="100" step="1"')}${select("Table Type *", "type", ["Regular", "Family", "VIP", "Outdoor"], record.type || "Regular")}`;
    showModal(
      `${id ? "Edit" : "Add"} Table`,
      `<form data-form="entity" data-kind="table" data-id="${esc(id)}"><div class="form-grid two">${fields}</div>${formActions(id ? "Save Changes" : "Add Table")}</form>`,
    );
  }

  static openSettingsModal(kind, settings) {
    let fields = "";
    if (kind === "business") {
      fields = `${field("Restaurant Name *", "restaurantName", settings.restaurantName, "text", 'required maxlength="100"')}${field("Owner Name", "ownerName", settings.ownerName, "text", 'maxlength="100"')}${field("Contact Number", "phone", settings.phone, "tel", 'maxlength="15"')}<label>Address<textarea name="address" maxlength="400">${esc(settings.address)}</textarea></label>${field("GSTIN", "gstin", settings.gstin, "text", 'maxlength="15"')}${field("FSSAI Number", "fssai", settings.fssai, "text", 'maxlength="20"')}`;
    } else if (kind === "tax") {
      fields = `${check("Charge Tax on Bills", "taxEnabled", settings.taxEnabled)}${field("Default Tax Rate (%)", "taxRate", settings.taxRate, "number", 'required min="0" max="100" step="0.01"')}${check("Price Includes Tax", "inclusiveTax", settings.inclusiveTax)}<div class="notice">Tax is split into CGST and SGST.</div>`;
    } else if (kind === "service") {
      fields = `${check("Enable Service Charge", "serviceEnabled", settings.serviceEnabled)}${field("Service Charge (%)", "serviceRate", settings.serviceRate, "number", 'required min="0" max="100" step="0.01"')}${check("Apply Only to Dine-In Orders", "dineInOnly", settings.dineInOnly)}${check("Apply Tax to Service Charge", "serviceTax", settings.serviceTax)}`;
    } else if (kind === "receipt") {
      fields = `${field("Bill Prefix", "receiptPrefix", settings.receiptPrefix, "text", 'required maxlength="12"')}${field("Receipt Footer", "receiptFooter", settings.receiptFooter, "text", 'maxlength="160"')}${check("Show Logo on Receipts", "showLogo", settings.showLogo)}${check("Show Customer Details", "showCustomer", settings.showCustomer)}`;
    } else if (kind === "upi") {
      fields = `${field("UPI ID", "upiId", settings.upiId, "text", 'maxlength="100"')}<div class="notice warn">Saves your UPI identity only; payment verification happens externally.</div>`;
    } else if (kind === "rules") {
      showModal("Kitchen & Order Rules", `<p class="muted">NEW → PREPARING → READY → SERVED → BILLING</p><p class="muted">A table is free once all its orders are served and paid.</p>`);
      return;
    }
    showModal(`${VIEW_META.settings[0]} · ${kind}`, `<form data-form="settings" data-kind="${kind}"><div class="form-grid">${fields}</div>${formActions()}</form>`);
  }

  static openReserveModal(tableId) {
    showModal(
      "Reserve Table",
      `<form data-form="reserve" data-id="${esc(tableId)}"><div class="form-grid">${field("Customer Name *", "customerName", "", "text", 'required maxlength="100"')}${field("Phone (Optional)", "phone", "", "tel", 'maxlength="15"')}</div>${formActions("Reserve Table")}</form>`,
    );
  }

  static openAddNameModal(action) {
    showModal(
      action === "add-floor" ? "Add New Floor" : "Add Category",
      `<form data-form="${action}">${field("Name *", "name", "", "text", 'required maxlength="60"')}${formActions("Add")}</form>`,
    );
  }
}
