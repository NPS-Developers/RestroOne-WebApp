/**
 * Dashboard & Manager Workspace View Rendering (`/pages/admin/dashboard.html`)
 * Pure UI templates & modal dialogs — NO Firestore/Cloud Function calls.
 */
import { appUrl, customerOrderPortalUrl, LEGAL_URLS, MULTIRESTRO_DOMAIN } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { evaluateSubscription, formatOwnerPassBadge, formatPassValidityDate, isSetupBonusClaimed } from "../services/SubscriptionGuard.js";
import { generateQRDataUrl } from "../utils/QRCodeGenerator.js";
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
  playAlertChime,
  renderTicketCard,
  searchBar,
  select,
  showModal,
  tableName,
} from "./UIHelper.js";

export class DashboardView {
  static renderRecentActivity(snapshot, session) {
    return `<article class="card"><div class="card-header"><h2>Recent Activity</h2><button class="inline-link" data-view="logs">View All →</button></div>${snapshot.logs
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
    const sevenDayTotal = trendBars.reduce((sum, b) => sum + b.value, 0);
    const isOpen = workspace.settings.isOpen !== false;
    const statusControl = ["Owner", "Manager"].includes(session.role)
      ? btn(isOpen ? "Status: OPEN" : "Status: CLOSED", "toggle-open-status", "", isOpen ? "secondary" : "danger")
      : badge(isOpen ? "OPEN" : "CLOSED", isOpen ? "open" : "closed");

    return (
      heading(
        `Welcome back, ${session.role}`,
        `${workspace.settings.restaurantName} · Synced live via Firestore.`,
      ) +
      `<div class="section-header-row"><h2 class="section-title">Today's Overview</h2><div class="row-start">${statusControl}</div></div>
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
             <div class="chart-axis"><span>7d Total: ${fmt(sevenDayTotal)}</span><span>Today: ${fmt(metrics.sales)} · Avg ${fmt(metrics.paid.length ? metrics.sales / metrics.paid.length : 0)}</span></div>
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
             ${metrics.active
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
        ["pos", "New Order", "add", "purple"],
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
    const filteredSeats = list.reduce((s, t) => s + t.seats, 0);
    return (
      `<div class="tables-workspace">` +
      heading(
        "Floor & Tables",
        "Manage floor tables, reservations and active orders.",
      ) +
      `<div class="toolbar">${chips(["All", ...workspace.floors], "floor", floor)}${searchBar("Search table or floor…", query)}${["Owner", "Manager"].includes(session.role) ? `<div class="toolbar-end table-actions">${btn("Add Floor", "add-floor", "", "secondary", "add") + btn("Add Table", "edit-table", "", "", "add")}</div>` : ""}</div>
       <div class="toolbar">${chips(["All", "FREE", "OCCUPIED", "BILLING", "RESERVED"], "filter", filter)}<div class="toolbar-end"><small class="muted">${list.length} ${list.length === 1 ? "table" : "tables"} · ${filteredSeats} ${filteredSeats === 1 ? "seat" : "seats"}</small></div></div>
       <div class="grid grid-4">${list
        .map((t) => {
          const status = t.status;
          const o = workspace.orders.find((ord) => ord.tableId === t.id && !ord.paid && !["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(ord.sourceStatus));
          const resInfo = t.reservation
            ? [
              `Reserved: ${t.reservation.customerName}`,
              t.reservation.guests ? `${t.reservation.guests} guests` : "",
              t.reservation.time ? t.reservation.time.replace("T", " ") : "",
            ]
              .filter(Boolean)
              .join(" · ")
            : "";
          return `<article class="card table-card ${status.toLowerCase()}">
             <div class="table-card-header"><div class="table-card-title"><span class="icon-tile ${status === "FREE" ? "green" : status === "OCCUPIED" ? "blue" : status === "BILLING" ? "plum" : status === "RESERVED" ? "orange" : ""}">${icon("table")}</span><h3>${esc(t.name)}</h3></div>${badge(status)}</div>
             <div class="table-card-meta"><p>${icon("restaurant")}${esc(t.floor)}</p><p>${icon("person")}${t.seats} seats · ${esc(t.type)}</p></div>
             ${resInfo
              ? `<small class="muted">${esc(resInfo)}</small>`
              : o
                ? `<small class="muted">${esc(formatOrderId(o))} · ${fmt(OrderModel.calculateTotals(o, workspace.settings).grandTotal)}</small>`
                : ""
            }
             <div class="table-actions">
               ${status === "FREE" && ["Owner", "Manager", "Waiter"].includes(session.role) ? btn("Order", "table-order", t.id, "small") + btn("Reserve", "reserve", t.id, "small secondary") : ""}
               ${status === "RESERVED" && ["Owner", "Manager", "Waiter"].includes(session.role) ? btn("Order", "table-order", t.id, "small") + btn("Release", "release-table", t.id, "small secondary") : ""}
               ${["OCCUPIED", "BILLING"].includes(status) && o ? btn(status === "BILLING" ? "Settle" : "Order", status === "BILLING" ? "settle" : "order-detail", o.id, "small secondary") : ""}
               <button type="button" class="table-more" data-action="table-more" data-id="${esc(t.id)}" aria-label="More actions for ${esc(t.name)}" title="More actions">⋮</button>
             </div>
           </article>`;
        })
        .join("")}</div>
       ${list.length ? "" : empty("No tables match this filter", "table")}</div>`
    );
  }

  static openTableQRModal(table, restaurantId) {
    const floorId = table.floorId || "default_floor";
    const floorName = table.floor || "Ground Floor";
    const fullUrl = customerOrderPortalUrl({
      restaurantId,
      tableId: table.id,
      tableName: table.name,
      floorId,
      floorName,
    });
    let qrImgSrc = "";
    try {
      qrImgSrc = generateQRDataUrl(fullUrl, 240);
    } catch {
      qrImgSrc = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=10&data=${encodeURIComponent(fullUrl)}`;
    }

    showModal(
      `Table QR Code · ${table.name}`,
      `<div style="display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center">
         <p class="muted" style="margin:0">Table: <strong>${esc(table.name)}</strong> · Floor: <strong>${esc(floorName)}</strong></p>
         <div style="padding:14px;background:#ffffff;border:1px solid var(--line);border-radius:16px;display:inline-flex;align-items:center;justify-content:center;margin:0 auto">
           <img id="table-qr-img" src="${esc(qrImgSrc)}" alt="QR code for ${esc(table.name)}" width="220" height="220" style="display:block;image-rendering:pixelated">
         </div>
         <div class="form-actions" style="justify-content:center;width:100%;margin-top:4px">
           ${btn("Download QR", "download-table-qr", table.id, "secondary", "export")}
           <a class="button" href="${esc(fullUrl)}" target="_blank" rel="noopener" data-action="preview-table-qr">👁️ Preview Customer View</a>
         </div>
       </div>`,
    );
  }

  static renderOrders({ workspace, session, filter = "Active", typeFilter = "All", query }) {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const isActiveOrder = (o) => !o.paid && !["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(o.sourceStatus);
    const isTodayOrder = (o) => Math.max(Number(o.updatedAt || 0), Number(o.paidAt || 0), Number(o.createdAt || 0)) >= startOfToday;
    const dailyOrders = workspace.orders.filter((o) => isActiveOrder(o) || isTodayOrder(o));
    const statusMatched = dailyOrders.filter(
      (o) =>
        (filter === "All" || (filter === "Active" ? isActiveOrder(o) : o.status === filter)) &&
        matches(query, formatOrderId(o), o.id, tableName(o, workspace), o.customerName),
    );
    const list = statusMatched.filter((o) => OrderModel.matchesTypeFilter(o, typeFilter));
    return (
      heading("Active Orders", "Track live orders and today's paid or cancelled updates.") +
      `<div class="toolbar">${chips(["Active", "All", "NEW", "PREPARING", "READY", "SERVED", "BILLING", "PAID", "CANCELLED"], "filter", filter)}<div class="toolbar-end">${searchBar("Search orders, tables or customers…", query)}</div></div>
       <div class="toolbar">${orderTypeChips(statusMatched, typeFilter)}<div class="toolbar-end"><small class="muted">${list.length} ${list.length === 1 ? "order" : "orders"}</small></div></div>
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
      heading("Reports & Analytics", "Revenue, taxes and payment breakdown from settled bills.") +
      `<div class="toolbar">${chips(["All", "Today", "7 Days", "30 Days"], "filter", filter)}<div class="toolbar-end" style="gap:8px;flex-wrap:wrap">${btn("Export to PDF", "export-reports-pdf", "", "secondary", "export")}${btn("Export to Excel", "export-reports-xlsx", "", "secondary", "export")}${btn("Export CSV", "export-reports", "", "secondary", "export")}</div></div>
       <div class="grid grid-4">
         ${metricCard("Net Collections", fmt(sum("grandTotal")), `${paidOrders.length} settled bills`, "payments", "green")}
         ${metricCard("Average Bill", fmt(paidOrders.length ? sum("grandTotal") / paidOrders.length : 0), "Per settled order", "analytics", "blue")}
         ${metricCard("Total GST", fmt(sum("tax")), "CGST + SGST", "restaurant", "purple")}
         ${metricCard("Total Discounts", fmt(sum("discount")), "Applied to bills", "payments", "orange")}
       </div>
       <div class="grid grid-3" style="margin-top:20px">
         <article class="card"><h2>Payment Breakdown</h2>${["Cash", "UPI", "Card", "Wallet"]
        .map(
          (method) =>
            `<div class="review-row"><span>${method}</span><strong>${fmt(paidOrders.filter((o) => o.paymentMethod === method).reduce((s, o) => s + OrderModel.calculateTotals(o, workspace.settings).grandTotal, 0))}</strong></div>`,
        )
        .join("")}</article>
         <article class="card"><h2>Order Type Mix</h2>${["Dine In", "Take Away", "Delivery"]
        .map((type) => {
          const matched = paidOrders.filter((o) => OrderModel.matchesTypeFilter(o, type));
          const rev = matched.reduce((s, o) => s + OrderModel.calculateTotals(o, workspace.settings).grandTotal, 0);
          return `<div class="review-row"><span>${type} (${matched.length})</span><strong>${fmt(rev)}</strong></div>`;
        })
        .join("")}</article>
         <article class="card"><h2>Top Selling Items</h2>${Object.entries(foods)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, n]) => `<div class="review-row"><span>${esc(name)}</span><strong>${n} sold</strong></div>`)
        .join("") || empty("Settle bills to see item sales", "analytics")
      }</article>
       </div>
       <article class="card" style="margin-top:20px">
         <div class="row" style="margin-bottom:12px"><h2>Settled Transactions</h2><div class="row-start" style="gap:8px">${btn("PDF", "export-reports-pdf", "", "small secondary", "export")}${btn("Excel", "export-reports-xlsx", "", "small secondary", "export")}</div></div>
         ${dataTable(
        ["Order", "Date", "Customer", "Payment", "Tax", "Total"],
        paidOrders.slice(0, 50).map((o) => {
          const t = OrderModel.calculateTotals(o, workspace.settings);
          return `<tr><td><strong>${esc(formatOrderId(o))}</strong></td><td>${dateStr(o.paidAt || o.createdAt)}</td><td>${esc(o.customerName || "Walk-in")}</td><td>${esc(o.paymentMethod || "Cash")}</td><td>${fmt(t.tax)}</td><td><strong>${fmt(t.grandTotal)}</strong></td></tr>`;
        }),
      )}
       </article>`
    );
  }

  static renderLogs({ snapshot, session, query, logType = "All", logDate = "All" }) {
    const isSuperAdmin = Boolean(session?.isMultiOwner || session?.role === "Admin");
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = now.getTime() - 7 * 86400000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const formatLogTime = (ts) => {
      if (!ts) return "—";
      return new Date(ts).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
        timeZone: "Asia/Kolkata",
      });
    };

    const eventVisual = (log) => {
      const cat = String(log.category || "SYSTEM").toUpperCase();
      const text = `${log.action || ""} ${log.message || ""}`.toLowerCase();
      if (/new restaurant|registered/.test(text)) return ["🏪", cat, "green"];
      if (/subscription|pass/.test(text)) return ["💳", cat, "blue"];
      if (/suspend|restor/.test(text)) return ["🚫", cat, "rejected"];
      if (/override/.test(text)) return ["🔑", "SECURITY", "orange"];
      if (/pin/.test(text)) return ["🔐", "SECURITY", "orange"];
      if (/reject/.test(text)) return ["👨‍🍳", "ORDERS", "rejected"];
      if (/void|discount/.test(text)) return ["🎟️", cat, "orange"];
      if (/bill|settle/.test(text)) return ["💵", "BILLING", "green"];
      if (cat === "STAFF") return ["👤", "STAFF", "blue"];
      if (cat === "SECURITY") return ["🔐", "SECURITY", "orange"];
      if (cat === "BILLING") return ["💵", "BILLING", "green"];
      if (cat === "ORDERS") return ["🧾", "ORDERS", "orange"];
      return ["📋", "SYSTEM", ""];
    };

    const list = (snapshot.logs || []).filter((l) => {
      if (!isSuperAdmin && l.restaurantId && l.restaurantId !== snapshot.activeRestaurantId) return false;
      const cat = String(l.category || "SYSTEM").toUpperCase();
      if (logType !== "All" && cat !== logType.toUpperCase()) return false;
      const ts = Number(l.createdAt || 0);
      if (logDate === "Today" && ts < startOfToday) return false;
      if (logDate === "Last 7 Days" && ts < sevenDaysAgo) return false;
      if (logDate === "This Month" && ts < startOfMonth) return false;
      return matches(query, l.message, l.actor, l.actorRole, l.metadata, cat);
    });

    return (
      heading(
        isSuperAdmin ? "Platform Audit & Activity Logs" : "Activity & Audit Logs",
        isSuperAdmin
          ? "Global platform events and outlet audit trail."
          : "Monitor branch settlements, voids, PIN checks, and staff actions.",
      ) +
      `<div class="toolbar" style="margin-bottom:10px">
         ${chips(["All", "Billing", "Orders", "Staff", "Security"], "log-type-filter", logType)}
         <div class="toolbar-end">${chips(["All", "Today", "Last 7 Days", "This Month"], "log-date-filter", logDate)}</div>
       </div>
       <div class="toolbar">${searchBar("Search events, actors or metadata…", query)}<div class="toolbar-end"><small class="muted">${list.length} ${list.length === 1 ? "entry" : "entries"}</small>${btn("Export Logs", "export-logs", "", "secondary", "export")}</div></div>
       <div class="stack" style="gap:10px">${list
        .map((l) => {
          const [emoji, catLabel, badgeTone] = eventVisual(l);
          const actorDisplay = l.actorRole ? `${l.actorRole} ${l.actor}` : l.actor;
          return `<article class="card" style="padding:14px 16px;display:flex;align-items:flex-start;justify-content:space-between;gap:14px;flex-wrap:wrap">
               <div style="display:flex;align-items:flex-start;gap:12px;flex:1;min-width:240px">
                 <span class="icon-tile" style="font-size:18px;flex-shrink:0">${emoji}</span>
                 <div>
                   <div class="row-start" style="gap:8px;flex-wrap:wrap">
                     <strong>${esc(l.message)}</strong>
                     ${badge(catLabel, badgeTone)}
                   </div>
                   <small class="muted" style="display:block;margin-top:4px">
                     ${esc(actorDisplay)} · ${esc(formatLogTime(l.createdAt))}
                   </small>
                   ${l.metadata ? `<small class="muted" style="display:block;margin-top:4px">${esc(l.metadata)}</small>` : ""}
                 </div>
               </div>
             </article>`;
        })
        .join("") || empty("No audit logs match the selected filters", "logs")
      }</div>`
    );
  }

  static renderSettings({ workspace, snapshot, session, settingsTab = "All" } = {}) {
    const s = workspace?.settings || {};
    const rid = snapshot?.activeRestaurantId || "";
    const isOpen = s.isOpen !== false;
    const soundOn = typeof localStorage === "undefined" || localStorage.getItem("restroone_sound_alerts") !== "0";
    const canEdit = ["Owner", "Manager"].includes(session?.role);

    let upiQrUrl = "";
    if (s.upiId) {
      try {
        upiQrUrl = generateQRDataUrl(
          `upi://pay?pa=${encodeURIComponent(s.upiId)}&pn=${encodeURIComponent(s.upiPayeeName || s.restaurantName || "MultiRestro")}&cu=INR`,
          120,
        );
      } catch {
        upiQrUrl = "";
      }
    }

    const tabs = [
      "All",
      "Business & Hours",
      "Tax & Billing",
      "Receipts & Printer",
      "Payments & UPI",
      "QR & Kitchen",
    ];

    const cards = [
      {
        id: "business",
        tab: "Business & Hours",
        title: "Restaurant & Business Profile",
        sub: "Outlet name, logo, GSTIN, FSSAI & contact details",
        icon: "restaurant",
        tone: "",
        status: [s.restaurantName ? "Configured" : "Incomplete", s.restaurantName ? "green" : "orange"],
        rows: [
          ["Outlet Name", s.restaurantName || "—"],
          ["Type", s.businessType || "Restaurant"],
          ["Phone", s.phone || "—"],
          ["GSTIN / FSSAI", [s.gstin, s.fssai].filter(Boolean).join(" · ") || "Not set"],
        ],
      },
      {
        id: "hours",
        tab: "Business & Hours",
        title: "Operating Hours & Availability",
        sub: "Opening/closing schedule & live outlet availability",
        icon: "calendar",
        tone: isOpen ? "green" : "orange",
        status: [isOpen ? "OPEN" : "CLOSED", isOpen ? "green" : "inactive"],
        rows: [
          ["Timings", `${s.openingTime || "09:00"} – ${s.closingTime || "23:00"}`],
          ["Open Days", s.openDays || "7 / 7"],
          ["WhatsApp", s.whatsappNumber || "—"],
        ],
      },
      {
        id: "licenses",
        tab: "Business & Hours",
        title: "Licenses & Legal Documents",
        sub: "FSSAI license number, GSTIN & uploaded certificates",
        icon: "logs",
        tone: s.fssaiDocUrl || s.gstDocUrl ? "green" : "slate",
        status: [
          s.fssai && s.gstin ? "Configured" : s.fssai || s.gstin ? "Partial" : "Not Set",
          s.fssai && s.gstin ? "green" : "orange",
        ],
        rows: [
          ["FSSAI License", s.fssai || "Not set"],
          ["FSSAI Certificate", s.fssaiDocUrl ? "Uploaded" : "Not uploaded"],
          ["GSTIN", s.gstin || "Not set"],
          ["GST Certificate", s.gstDocUrl ? "Uploaded" : "Not uploaded"],
        ],
      },
      {
        id: "tax",
        tab: "Tax & Billing",
        title: "Sales Tax & GST Rules",
        sub: "CGST / SGST rate split, GSTIN & tax-inclusive pricing",
        icon: "analytics",
        tone: "blue",
        status: [s.taxEnabled ? `${s.taxRate}% ${s.taxLabel || "GST"}` : "Tax Off", s.taxEnabled ? "green" : "inactive"],
        rows: [
          ["Tax Split", s.taxEnabled ? ((s.taxLabel || "GST") === "GST" ? `${Number(((Number(s.taxRate) || 0) / 2).toFixed(2))}% CGST + ${Number(((Number(s.taxRate) || 0) / 2).toFixed(2))}% SGST` : `${Number(s.taxRate) || 0}% ${s.taxLabel}`) : "Disabled"],
          ["Pricing Mode", s.inclusiveTax ? "Tax Inclusive" : "Tax Exclusive"],
          ["GSTIN", s.gstin || "Not set"],
        ],
      },
      {
        id: "service",
        tab: "Tax & Billing",
        title: "Service Charge",
        sub: "Automatic service charge & dine-in rules",
        icon: "payments",
        tone: "blue",
        status: [s.serviceEnabled ? `${s.serviceRate}% Active` : "Disabled", s.serviceEnabled ? "green" : "inactive"],
        rows: [
          ["Label", s.serviceLabel || "Service Charge"],
          ["Rate", s.serviceEnabled ? `${s.serviceRate}%` : "Off"],
          ["Applies To", s.dineInOnly ? "Dine-In Only" : "All Order Types"],
          ["Tax on Service", s.serviceTax ? "Yes" : "No"],
        ],
      },
      {
        id: "managerPin",
        tab: "Tax & Billing",
        title: "Manager Security PIN",
        sub: "4-digit PIN to authorize voids, discounts & cancellations",
        icon: "lock",
        tone: s.managerPin ? "green" : "orange",
        status: [s.managerPin ? "PIN Active" : "Not Set", s.managerPin ? "green" : "inactive"],
        rows: [
          ["PIN Status", s.managerPin ? "•••• (4-digit PIN set)" : "Disabled"],
          ["Protected Actions", "Item Voids, Discounts, Cancellations"],
        ],
      },
      {
        id: "billingRules",
        tab: "Tax & Billing",
        title: "Billing, Discounts & Round-Off",
        sub: "Cashier discount cap, invoice round-off & POS defaults",
        icon: "payments",
        tone: "blue",
        status: [s.roundOffTotal ? "Auto Round-Off" : "Exact Paise", "purple"],
        rows: [
          ["Max Cashier Discount", `${s.maxDiscountPercent ?? 100}%`],
          ["Bill Round-Off", s.roundOffTotal ? "Nearest ₹1" : "Disabled"],
          ["Default POS Mode", s.defaultOrderType || "Dine In"],
        ],
      },
      {
        id: "receipt",
        tab: "Receipts & Printer",
        title: "Receipt & Thermal Printer",
        sub: "Connection type, 80mm / 58mm roll, KOT & auto-print rules",
        icon: "menu",
        tone: "slate",
        status: [s.printerConnection || "Browser Print", "purple"],
        rows: [
          ["Printer Profile", `${s.printerName || "Main Counter Printer"} (${s.paperSize || "80mm"})`],
          ["Connection", s.printerConnection === "LAN / Wi-Fi" && s.printerIp ? `${s.printerConnection} · ${s.printerIp}:${s.printerPort || 9100}` : s.printerConnection || "Browser Print"],
          ["Prefixes & Copies", `${s.receiptPrefix || "INV-"} (${s.billCopies || 1}x) · ${s.kotPrefix || "KOT-"} (${s.kotCopies || 1}x)`],
          ["Automation", `${s.autoPrintBill ? "Auto Bill" : "Manual Bill"} · ${s.autoPrintKot ? "Auto KOT" : "Manual KOT"} · ${s.autoCutPaper !== false ? "Auto-Cut" : "No Cut"}`],
        ],
        previewHtml: `<div class="settings-receipt-mini">
          <strong>${esc(s.restaurantName || "MultiRestro")}</strong>
          <small>${esc((s.receiptPrefix || "INV-").replace(/-+$/, ""))}-ORD-1024 · ${esc(s.paperSize || "80mm")} · ${esc(s.printerFontSize || "Normal")}</small>
          <div><span>2× Paneer Tikka</span><span>₹320.00</span></div>
          <small class="muted">${esc(s.receiptFooter || "Thank You Visit Again")}</small>
        </div>`,
        extraBtn: `${btn("Test Print", "test-print", "", "small secondary")}`,
      },
      {
        id: "billDesign",
        tab: "Receipts & Printer",
        title: "Bill Design & Receipt Layout",
        sub: "Template style, bill title, alignment, logo size, GST & QR display",
        icon: "menu",
        tone: "purple",
        status: [s.billTemplate || "Classic Thermal", "purple"],
        rows: [
          ["Template", s.billTemplate || "Classic Thermal"],
          ["Bill Title", s.billTitle || "TAX INVOICE"],
          ["Header & Divider", `${s.billHeaderAlign || "Center"} · ${s.billDividerStyle || "Dashed"}`],
          ["Elements", [s.showLogo ? "Logo" : "", s.showGstinOnReceipt !== false ? "GSTIN" : "", s.showTaxBreakup !== false ? "Tax Split" : "", s.showUpiQrOnReceipt !== false && s.upiId ? "UPI QR" : ""].filter(Boolean).join(" · ") || "Minimal"],
        ],
        previewHtml: `<div class="settings-receipt-mini" style="text-align:${s.billHeaderAlign === "Left" ? "left" : "center"};border-left:3px solid ${esc(s.billAccentColor || "#ad5c2e")}">
          <strong>${esc(s.billTitle || "TAX INVOICE")} · ${esc(s.restaurantName || "MultiRestro")}</strong>
          <small>${esc(s.billTemplate || "Classic Thermal")} · ${esc(s.billDividerStyle || "Dashed")}</small>
          ${s.receiptHeader ? `<small>${esc(s.receiptHeader)}</small>` : ""}
          <small class="muted">${esc(s.receiptFooter || "Thank You Visit Again")}</small>
        </div>`,
        extraBtn: `${btn("Preview Bill", "test-print", "", "small secondary")}`,
      },
      {
        id: "upi",
        tab: "Payments & UPI",
        title: "UPI & Payment Modes",
        sub: "Merchant UPI QR code & accepted counter modes",
        icon: "payments",
        tone: "green",
        status: [s.upiId ? "UPI Ready" : "No UPI ID", s.upiId ? "green" : "orange"],
        rows: [
          ["UPI ID", s.upiId || "Not configured"],
          ["Payee Name", s.upiPayeeName || s.restaurantName || "—"],
          ["Accepted Modes", (s.acceptedMethods || ["Cash", "UPI", "Card", "Wallet"]).join(", ")],
        ],
        previewHtml: (s.upiQrUrl || upiQrUrl)
          ? `<div class="settings-upi-mini"><img src="${esc(s.upiQrUrl || upiQrUrl)}" alt="UPI QR" width="76" height="76" style="object-fit:cover;border-radius:8px"><div><strong>${s.upiQrUrl ? "Uploaded UPI QR" : "Counter UPI QR"}</strong><small class="muted">${esc(s.upiId || "Custom QR")}</small></div></div>`
          : "",
      },
      {
        id: "qrOrdering",
        tab: "QR & Kitchen",
        title: "Table QR Self-Ordering",
        sub: "Control customer QR menu ordering & prep estimates",
        icon: "table",
        tone: "orange",
        status: [s.qrOrderingEnabled !== false ? "Enabled" : "Paused", s.qrOrderingEnabled !== false ? "green" : "inactive"],
        rows: [
          ["Guest Ordering", s.qrOrderingEnabled !== false ? "Active" : "Browse Only"],
          ["Guest Details", s.qrRequireGuestInfo !== false ? "Required (Name + Mobile)" : "Optional"],
          ["Est. Prep Time", `~${s.qrPrepMinutes || 20} mins`],
        ],
      },
      {
        id: "alerts",
        tab: "QR & Kitchen",
        title: "Kitchen SLA, Sound & Order Rules",
        sub: "Overdue KOT timer, chime alerts & role lifecycle",
        icon: "chef",
        tone: "orange",
        status: [soundOn ? "Sound On" : "Muted", soundOn ? "green" : "orange"],
        rows: [
          ["KOT Delay Alert", `After ${s.kotAlertMinutes || 15} mins`],
          ["Browser Sound Chime", soundOn ? "Enabled" : "Muted"],
          ["Order Workflow", "NEW → PREPARING → READY → SERVED → PAID"],
        ],
        extraBtn: `${btn("Test Sound", "test-sound", "", "small secondary")}${btn("View Rules", "settings", "rules", "small secondary")}`,
      },
    ];

    const visibleCards = cards.filter((c) => settingsTab === "All" || c.tab === settingsTab);

    return (
      `<div class="settings-studio">
        <article class="card settings-hero">
          <div class="settings-hero-left">
            <img class="settings-hero-logo" src="${esc(s.logoUrl || appUrl("assets/images/app_logo.png"))}" alt="Outlet logo">
            <div class="settings-hero-meta">
              <div class="row-start" style="gap:8px">
                <h2>${esc(s.restaurantName || "Restaurant")}</h2>
                ${badge(isOpen ? "OPEN" : "CLOSED", isOpen ? "open" : "closed")}
                ${badge(s.businessType || "Restaurant", "purple")}
              </div>
              <p class="muted">${esc(s.address || "Add your outlet address in Business Profile")}</p>
              <div class="settings-hero-pills">
                <span>${icon("calendar")} ${esc(s.openingTime || "09:00")} – ${esc(s.closingTime || "23:00")} (${esc(s.openDays || "7 / 7")})</span>
                <span>${icon("payments")} ${s.taxEnabled ? `${s.taxRate}% ${esc(s.taxLabel || "GST")}` : "Tax Off"}</span>
                ${rid ? `<button type="button" class="inline-link" data-action="copy-rid" data-id="${esc(rid)}">Copy Outlet ID (${esc(rid.slice(0, 8))}…)</button>` : ""}
              </div>
            </div>
          </div>
          <div class="settings-hero-actions">
            ${btn("Export Settings", "export-settings", "", "secondary", "export")}
            ${canEdit ? btn(isOpen ? "Mark Outlet CLOSED" : "Mark Outlet OPEN", "toggle-open-status", "", isOpen ? "secondary" : "") : ""}
          </div>
        </article>

        <div class="toolbar settings-tabs">
          ${chips(tabs, "settings-tab", settingsTab)}
        </div>

        <div class="settings-grid">
          ${visibleCards
        .map(
          (c) => `<article class="card settings-card">
                <div class="settings-card-head">
                  <div class="row-start" style="gap:12px;flex:1;min-width:0">
                    <span class="icon-tile ${esc(c.tone || "")}">${icon(c.icon)}</span>
                    <div style="min-width:0">
                      <h3>${esc(c.title)}</h3>
                      <p class="muted">${esc(c.sub)}</p>
                    </div>
                  </div>
                  ${badge(c.status[0], c.status[1])}
                </div>
                <div class="settings-card-rows">
                  ${c.rows.map(([k, v]) => `<div class="review-row"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("")}
                </div>
                ${c.previewHtml || ""}
                <div class="settings-card-footer">
                  ${c.extraBtn || ""}
                  ${canEdit ? btn("Configure →", "settings", c.id, "small") : ""}
                </div>
              </article>`,
        )
        .join("")}
        </div>
      </div>`
    );
  }

  static renderProfile({ session, workspace }) {
    const sub = evaluateSubscription(workspace);
    const passBadgeText = formatOwnerPassBadge(sub);
    return (
      heading("Profile Settings", "Verified account and restaurant access.") +
      `<article class="card" style="max-width:640px">
        <div class="row-start" style="gap:16px">
          <span class="avatar" style="width:60px;height:60px;font-size:18px;font-weight:700">${esc(session.role.slice(0, 2).toUpperCase())}</span>
          <div><h2 style="margin:0">${esc(session.name)}</h2><p class="muted" style="margin:6px 0 0;font-size:12px">${esc(session.role)} · ${esc(workspace.settings.restaurantName)}</p></div>
        </div>
        <div style="margin-top:20px">
          <div class="review-row"><span>Mobile</span><strong>${esc(session.mobile || "—")}</strong></div>
          <div class="review-row"><span>Email</span><strong>${esc(session.email || "Not linked")}</strong></div>
          <div class="review-row"><span>Active Outlet</span><strong>${esc(workspace.settings.restaurantName)} (${esc(workspace.settings.operationalStatus || "OPEN")})</strong></div>
          <div class="review-row"><span>Linked Outlets</span><strong>${session.restaurantIds?.length || 1}</strong></div>
          <div class="review-row"><span>Subscription Pass</span><strong>${badge(passBadgeText, sub.isExpired ? "rejected" : "green")}</strong></div>
        </div>
        <div class="notice" style="margin-top:20px">Signed in through Firebase Auth. Restaurant access follows your verified outlet membership.</div>
        <div class="row-start">${btn("Sign Out", "logout", "", "danger", "logout")}</div>
      </article>`
    );
  }

  static renderSetupBonusCard(workspace) {
    const sub = evaluateSubscription(workspace);
    const bonusClaimed = isSetupBonusClaimed(workspace, sub);
    const isActiveTrial = sub.status === "TRIAL" && !sub.isExpired && Number(sub.daysRemaining || 0) > 0;
    if (!isActiveTrial) return "";

    if (bonusClaimed) {
      return `<article class="card" style="margin-bottom:16px;border-left:4px solid var(--green);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
        <div>
          <strong>🎁 +15 Bonus Trial Days Unlocked!</strong>
          <p class="muted" style="margin:4px 0 0;font-size:13px">Your setup bonus has been applied to your MultiRestro trial (${Number(sub.daysRemaining || 0)} days remaining).</p>
        </div>
        <button type="button" class="button small secondary" disabled>✓ Bonus Claimed</button>
      </article>`;
    }

    return `<article class="card" style="margin-bottom:16px;border-left:4px solid var(--copper);background:linear-gradient(135deg,#ffffff 65%,var(--amber-tint) 100%);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px">
      <div>
        <strong>🎁 Earn +15 Setup Bonus Days!</strong>
        <p class="muted" style="margin:4px 0 0;font-size:13px">Complete restaurant menu &amp; table setup during your free trial to claim 15 bonus days.</p>
      </div>
      <button type="button" class="button small" data-action="claim-setup-bonus">Claim +15 Days</button>
    </article>`;
  }

  static renderOffersAndRewards({ workspace, restaurantId }) {
    const codeSuffix = String(restaurantId || "000000").replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "000000";
    const referralCode = `MULTIRESTRO-${codeSuffix}`;
    return (
      heading("Exclusive Offers & Rewards", "Unlock bonus trial days and share MultiRestro with fellow owners.") +
      DashboardView.renderSetupBonusCard(workspace) +
      `<article class="card" style="max-width:760px;margin-bottom:16px">
        <div class="card-header">
          <div>
            <h2 style="margin:0">🤝 Refer &amp; Earn +15 Free Days</h2>
            <p class="muted" style="margin:4px 0 0;font-size:13px">Invite a fellow restaurant owner. Get +15 days free pass when they complete registration!</p>
          </div>
          ${badge("ACTIVE OFFER", "green")}
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:16px 0 4px;padding:14px 16px;border:1px dashed var(--copper);border-radius:12px;background:var(--amber-tint)">
          <div style="flex:1;min-width:180px">
            <small class="muted" style="display:block">Your Referral Code</small>
            <strong style="font-size:20px;letter-spacing:1px">Code: ${esc(referralCode)}</strong>
          </div>
          ${btn("Copy Code", "copy-referral-code", referralCode, "secondary")}
          ${btn("Share via WhatsApp", "share-referral-whatsapp", referralCode, "")}
        </div>
      </article>
      <article class="card" style="max-width:760px">
        <h3 style="margin:0 0 10px">📜 Referral Terms &amp; Conditions</h3>
        <ul class="muted" style="margin:0;padding-left:20px;display:grid;gap:8px;font-size:13.5px;line-height:1.5">
          <li>Share your unique code <strong>${esc(referralCode)}</strong> with fellow restaurant owners.</li>
          <li>Referred owners must enter your referral code during account Sign Up.</li>
          <li>+15 Bonus Days are awarded to your account automatically when the referred owner completes their 5-step restaurant registration.</li>
          <li>Bonus trial days can only be claimed during an active free trial period.</li>
        </ul>
      </article>`
    );
  }

  static renderSubscription({ workspace, session }) {
    const sub = evaluateSubscription(workspace);
    const isManager = session?.role === "Manager";
    const statusUpper = String(sub.status || "").toUpperCase();
    const isPaidActive = !sub.isExpired && (statusUpper === "ACTIVE_SIX_MONTHS" || statusUpper === "ACTIVE_YEARLY" || statusUpper === "ACTIVE");
    const daysRemaining = Math.max(0, Number(sub.daysRemaining || 0));
    const validTill = formatPassValidityDate(sub.expiryMs) || "—";
    const passTitle =
      statusUpper === "ACTIVE_YEARLY" || statusUpper === "YEARLY"
        ? "⭐ 12 Months Owner Pass"
        : statusUpper === "ACTIVE_SIX_MONTHS" || statusUpper === "SIX_MONTHS"
          ? "⭐ 6 Months Owner Pass"
          : statusUpper === "TRIAL"
            ? "👑 30-Day Free Trial"
            : `⭐ ${sub.planLabel || "Owner Pass"}`;
    const passTone = sub.isExpired ? "rejected" : statusUpper === "TRIAL" ? "purple" : "green";
    const passStatusLabel = sub.isExpired ? "EXPIRED" : statusUpper === "TRIAL" ? "FREE TRIAL" : "ACTIVE PASS";
    const passSubtitle = isManager
      ? "Subscription managed by Restaurant Owner. Contact your owner for plan upgrades or renewals."
      : sub.isExpired
        ? "Your current pass has expired. Select 6 Months or 12 Months Owner Pass below to restore POS, KDS & Billing."
        : "Verified via Razorpay & synced 1:1 in real time with your MultiRestro Android app.";

    const plans = [
      {
        key: "trial",
        planId: "single_res_trial",
        name: "30-Day Free Trial",
        term: "30 Days",
        priceLabel: "₹0",
        originalPrice: "",
        discountTag: "",
        features: ["Full restaurant workspace", "Tables, menu and live KDS", "Synced with Firebase backend"],
      },
      {
        key: "six_months",
        planId: "single_res_six_months",
        name: "6 Months Owner Pass",
        term: "180 Days · 6 Months",
        priceLabel: "₹3,999",
        originalPrice: "",
        discountTag: "",
        subscribeText: "Subscribe Now • ₹3,999 / 6 months",
        extendText: "Extend 6 Months Pass • ₹3,999",
        features: ["Full POS, KDS & GST Billing", "Unlimited tables & KOTs", "Priority cloud sync & support"],
      },
      {
        key: "yearly",
        planId: "single_res_yearly",
        name: "12 Months Owner Pass",
        term: "365 Days · 1 Year",
        priceLabel: "₹6,999",
        originalPrice: "₹7,998",
        discountTag: "SAVE 12%",
        subscribeText: "Subscribe Now • ₹6,999 / year",
        extendText: "Extend 12 Months Pass • ₹6,999",
        features: ["Full 1-year restaurant access", "Priority support & updates", "All POS, KDS & Billing features"],
      },
    ];

    return (
      heading("Subscription & Plans", "Plan overview synced with your restaurant account.") +
      (isManager ? "" : DashboardView.renderSetupBonusCard(workspace)) +
      `<article class="card" style="margin-bottom:18px;border:1px solid ${sub.isExpired ? "rgba(220,38,38,0.35)" : "var(--line-strong)"};background:${sub.isExpired ? "linear-gradient(135deg,#ffffff 60%,var(--red-tint) 100%)" : "linear-gradient(135deg,#ffffff 55%,var(--bg-alt) 100%)"};display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:18px">
        <div style="flex:1;min-width:260px">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px">
            ${badge(passStatusLabel, passTone)}
            <strong style="font-size:18px">${esc(passTitle)}</strong>
          </div>
          <p class="muted" style="margin:0;font-size:13px;line-height:1.5">${esc(passSubtitle)}</p>
        </div>
        <div style="display:flex;align-items:stretch;gap:12px;flex-wrap:wrap">
          <div style="padding:12px 18px;border-radius:12px;background:var(--card);border:1px solid var(--line);min-width:136px;text-align:center">
            <small class="muted" style="display:block;font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase">Days Remaining</small>
            <strong style="display:block;font-size:22px;line-height:1.25;margin-top:2px;color:${sub.isExpired ? "var(--red)" : "var(--brand)"}">${sub.isExpired ? "0 Days" : `${daysRemaining} Days`}</strong>
          </div>
          <div style="padding:12px 18px;border-radius:12px;background:var(--card);border:1px solid var(--line);min-width:152px;text-align:center">
            <small class="muted" style="display:block;font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase">Valid Till</small>
            <strong style="display:block;font-size:18px;line-height:1.35;margin-top:3px">${esc(validTill)}</strong>
          </div>
        </div>
      </article>
       <div class="grid grid-3">${plans
        .map((p) => {
          const isTrial = p.key === "trial";
          const isCurrent =
            (isTrial && statusUpper === "TRIAL") ||
            (p.key === "six_months" && (statusUpper === "ACTIVE_SIX_MONTHS" || statusUpper === "SIX_MONTHS")) ||
            (p.key === "yearly" && (statusUpper === "ACTIVE_YEARLY" || statusUpper === "YEARLY"));
          const isTrialExpiredOrUsed = isTrial && (sub.isExpired || isPaidActive);
          const badgeLabel = isCurrent
            ? sub.isExpired
              ? "EXPIRED"
              : "ACTIVE PASS"
            : isTrialExpiredOrUsed
              ? "EXPIRED"
              : p.discountTag || (isTrial ? "STARTER" : "OWNER PASS");
          const badgeTone = isCurrent
            ? sub.isExpired
              ? "rejected"
              : "green"
            : isTrialExpiredOrUsed
              ? "rejected"
              : p.discountTag
                ? "green"
                : "orange";
          const statusCopy = isCurrent
            ? sub.isExpired
              ? `Expired on ${validTill}`
              : `${daysRemaining} days left · Valid till ${validTill}`
            : isTrial
              ? isPaidActive
                ? "Free trial expired · Active paid pass"
                : sub.isExpired
                  ? "Free trial expired"
                  : "30-day starter access"
              : "Select to activate or extend pass";
          const ctaText = isPaidActive ? p.extendText : p.subscribeText;
          return `<article class="card plan-card ${isCurrent ? "selected" : ""}">
             ${badge(badgeLabel, badgeTone)}
             <h3>${p.name}</h3>
             <div class="plan-price">${p.originalPrice ? `<s class="muted" style="font-size:14px;margin-right:6px">${p.originalPrice}</s>` : ""}${p.priceLabel} <small>${p.term}</small></div>
             <small class="muted">${esc(statusCopy)}</small>
             <ul>${p.features.map((f) => `<li>${f}</li>`).join("")}</ul>
             <div style="margin-top:auto;padding-top:14px">
               ${isTrial
              ? `<button type="button" class="button small secondary full" disabled>${isTrialExpiredOrUsed ? "Trial Expired" : "Free Trial (30 Days)"}</button>`
              : isManager
                ? `<button type="button" class="button small secondary full" disabled>Subscription managed by Restaurant Owner</button>`
                : `<button type="button" class="button small full" data-action="select-plan" data-id="${p.key}">${esc(ctaText)}</button>`
            }
             </div>
           </article>`;
        })
        .join("")}</div>`
    );
  }

  static openUpgradePlanModal(planKey, workspace, _session, restaurantId) {
    const isYearly = planKey === "yearly" || planKey === "single_res_yearly";
    const planLabel = isYearly ? "12 Months Owner Pass (₹6,999 / year)" : "6 Months Owner Pass (₹3,999 / 6 months)";
    const planId = isYearly ? "single_res_yearly" : "single_res_six_months";
    const outletName = workspace?.settings?.restaurantName || "MultiRestro Outlet";
    showModal(
      `Activate ${isYearly ? "12 Months" : "6 Months"} Owner Pass`,
      `<div class="stack" style="gap:14px">
        <div class="review-row"><span>Selected Plan</span><strong>${esc(planLabel)}</strong></div>
        <div class="review-row"><span>Plan ID</span><strong><code>${esc(planId)}</code></strong></div>
        <div class="review-row"><span>Restaurant</span><strong>${esc(outletName)}</strong></div>
        <div class="review-row"><span>Outlet ID</span><strong><code>${esc(restaurantId)}</code></strong></div>
        <p class="muted" style="margin:0;font-size:13px;line-height:1.6">
          Online web checkout is verified via Razorpay &amp; the MultiRestro backend. Click below to complete payment and activate your pass instantly.
        </p>
        <div class="form-actions">
          <button type="button" class="button secondary" data-action="close">Cancel</button>
          <button type="button" class="button" data-action="pay-subscription" data-id="${esc(planId)}">Pay &amp; Activate →</button>
        </div>
      </div>`,
    );
  }

  static renderHelp() {
    return (
      heading("Help & Support", "MultiRestro Web · Live Restaurant Workspace") +
      `<article class="card" style="max-width:800px">
        <h2>How the workspace works</h2>
        <p class="muted">Orders, kitchen tickets, table statuses, staff accounts, and settlements sync 1:1 with the MultiRestro Android app in real time.</p>
        ${[
        ["Waiter / Cashier (Table POS)", "Select table or Take Away → customize menu → Send KOT"],
        ["Kitchen Staff (KDS)", "Accept incoming KOT → Preparing → Ready to Serve"],
        ["Waiter / Floor Team", "Mark Ready orders as Served → Request Bill"],
        ["Cashier (Billing & Settlement)", "Apply discount / service charge → settle Cash/UPI/Card → print 80mm receipt"],
      ]
        .map(([a, b]) => `<div class="review-row"><span><strong>${a}</strong></span><span>${b}</span></div>`)
        .join("")}
        <div class="row-start" style="margin-top:16px;gap:10px;flex-wrap:wrap">
          <a class="button small secondary" href="${esc(LEGAL_URLS.support)}" target="_blank" rel="noopener">Support</a>
          <a class="button small secondary" href="${esc(LEGAL_URLS.terms)}" target="_blank" rel="noopener">Terms &amp; Conditions</a>
          <a class="button small secondary" href="${esc(LEGAL_URLS.privacy)}" target="_blank" rel="noopener">Privacy Policy</a>
          <a class="button small secondary" href="${esc(LEGAL_URLS.refund)}" target="_blank" rel="noopener">Refund Policy</a>
        </div>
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
    const titles = {
      business: "Restaurant & Business Profile",
      hours: "Operating Hours & Contact",
      licenses: "Licenses & Legal Documents",
      tax: "Tax Configuration",
      service: "Service Charge Settings",
      managerPin: "Manager Security PIN",
      billingRules: "Billing, Discounts & Round-Off",
      receipt: "Custom Receipt & Bill Layout",
      billDesign: "Bill Design & Receipt Layout",
      upi: "Payment Methods & UPI QR",
      qrOrdering: "Table QR Self-Ordering",
      alerts: "Kitchen SLA & Sound Alerts",
      rules: "Kitchen & Order Rules",
    };
    const soundOn = typeof localStorage === "undefined" || localStorage.getItem("restroone_sound_alerts") !== "0";
    let fields = "";
    if (kind === "business") {
      fields = `<div class="row-start" style="gap:14px;align-items:center"><img src="${esc(settings.logoUrl || appUrl("assets/images/app_logo.png"))}" alt="Outlet Logo" style="width:58px;height:58px;border-radius:12px;object-fit:cover;border:1px solid var(--line);background:#fff"><label style="flex:1">Update Restaurant Logo (1:1 Crop)<input name="logoFile" type="file" accept="image/png,image/jpeg,image/webp"></label></div><div class="form-grid two">${field("Restaurant Name *", "restaurantName", settings.restaurantName, "text", 'required maxlength="100"')}${select("Business Type", "businessType", ["Restaurant", "Fine Dining", "Fast Food / QSR", "Café & Bakery", "Dhaba / Local Eatery", "Bar & Pub", "Cloud Kitchen", "Other"], settings.businessType || "Restaurant")}${field("Owner Name", "ownerName", settings.ownerName, "text", 'maxlength="100"')}${field("Contact Number", "phone", settings.phone, "tel", 'maxlength="15"')}${field("GSTIN", "gstin", settings.gstin, "text", 'maxlength="15"')}${field("FSSAI Number", "fssai", settings.fssai, "text", 'maxlength="20"')}</div><label>Address<textarea name="address" maxlength="400">${esc(settings.address)}</textarea></label>`;
    } else if (kind === "hours") {
      fields = `<div class="form-grid two">${field("Opening Time", "openingTime", settings.openingTime || "09:00", "time")}${field("Closing Time", "closingTime", settings.closingTime || "23:00", "time")}${field("Open Days", "openDays", settings.openDays || "7 / 7", "text", 'maxlength="40" placeholder="Mon – Sun or 7 / 7"')}${field("WhatsApp Order / Support No.", "whatsappNumber", settings.whatsappNumber || "", "tel", 'maxlength="15" placeholder="+91 9876543210"')}</div>`;
    } else if (kind === "licenses") {
      fields = `<div class="notice">Upload and manage your restaurant's FSSAI license and GSTIN registration certificates for compliance.</div>
        <div class="form-grid two">
          <div class="doc-upload-card">
            ${field("FSSAI License Number", "fssai", settings.fssai, "text", 'maxlength="20" placeholder="14-digit FSSAI No."')}
            <label style="margin-top:10px">Upload FSSAI Certificate Image<input name="fssaiDocFile" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <div class="doc-preview-row" id="fssai-doc-preview">
              ${settings.fssaiDocUrl ? `<img src="${esc(settings.fssaiDocUrl)}" alt="FSSAI Certificate" style="width:56px;height:56px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"><a href="${esc(settings.fssaiDocUrl)}" target="_blank" rel="noopener noreferrer" class="button small secondary">View FSSAI Doc</a>` : `<small class="muted">No FSSAI document uploaded</small>`}
            </div>
          </div>
          <div class="doc-upload-card">
            ${field("GSTIN Registration Number", "gstin", settings.gstin, "text", 'maxlength="15" placeholder="22AAAAA0000A1Z5"')}
            <label style="margin-top:10px">Upload GSTIN Certificate Image<input name="gstDocFile" type="file" accept="image/png,image/jpeg,image/webp"></label>
            <div class="doc-preview-row" id="gst-doc-preview">
              ${settings.gstDocUrl ? `<img src="${esc(settings.gstDocUrl)}" alt="GST Certificate" style="width:56px;height:56px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"><a href="${esc(settings.gstDocUrl)}" target="_blank" rel="noopener noreferrer" class="button small secondary">View GST Doc</a>` : `<small class="muted">No GST document uploaded</small>`}
            </div>
          </div>
        </div>`;
    } else if (kind === "tax") {
      const currentType = settings.taxLabel || "GST";
      const rateNum = Number(settings.taxRate ?? 5);
      const halfRate = (rateNum / 2).toFixed(1);
      const previewMsg = !settings.taxEnabled
        ? "Tax is currently disabled on customer bills."
        : currentType === "GST"
          ? `${rateNum.toFixed(1)}% GST will be applied as ${halfRate}% CGST + ${halfRate}% SGST${settings.inclusiveTax ? " (included in item prices)" : ""}.`
          : `${rateNum.toFixed(1)}% ${currentType} will be applied${settings.inclusiveTax ? " (included in item prices)" : " on subtotal"}.`;
      fields = `${check("Charge Tax on Bills", "taxEnabled", settings.taxEnabled)}
        <div>
          <span style="display:block;font-size:12px;color:var(--muted);margin-bottom:6px">Tax Type</span>
          <div class="chip-radio-group">
            ${["GST", "VAT", "Sales Tax"].map((t) => `<label class="chip-radio"><input type="radio" name="taxLabel" value="${t}" ${currentType === t ? "checked" : ""}><span>${t}</span></label>`).join("")}
          </div>
        </div>
        <div>
          <span style="display:block;font-size:12px;color:var(--muted);margin-bottom:6px">Quick Rate Presets</span>
          <div class="row-start" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
            ${[5, 12, 18].map((r) => `<button type="button" class="chip ${Number(settings.taxRate) === r ? "active" : ""}" data-tax-preset="${r}">${r}%</button>`).join("")}
          </div>
          <div class="form-grid two">
            ${field("Custom Tax Rate (%)", "taxRate", settings.taxRate, "number", 'required min="0" max="100" step="0.01"')}
            ${field("GSTIN Registration Number", "gstin", settings.gstin, "text", 'maxlength="15" placeholder="22AAAAA0000A1Z5"')}
          </div>
        </div>
        ${check("Price Includes Tax", "inclusiveTax", settings.inclusiveTax)}
        <div class="notice" id="tax-live-preview">${esc(previewMsg)}</div>`;
    } else if (kind === "service") {
      const rateNum = Number(settings.serviceRate ?? 5);
      fields = `${check("Enable Service Charge", "serviceEnabled", settings.serviceEnabled)}
        <div>
          <span style="display:block;font-size:12px;color:var(--muted);margin-bottom:6px">Quick Rate Presets</span>
          <div class="row-start" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
            ${[5, 7.5, 10, 12.5].map((r) => `<button type="button" class="chip ${rateNum === r ? "active" : ""}" data-service-preset="${r}">${r}%</button>`).join("")}
          </div>
          <div class="form-grid two">
            ${field("Service Charge (%)", "serviceRate", settings.serviceRate, "number", 'required min="0" max="100" step="0.01"')}
            ${field("Service Charge Label", "serviceLabel", settings.serviceLabel || "Service Charge", "text", 'required maxlength="40" placeholder="Service Charge"')}
          </div>
        </div>
        ${check("Dine-In Only", "dineInOnly", settings.dineInOnly)}
        ${check("Calculate Tax on Service Charge", "serviceTax", settings.serviceTax)}`;
    } else if (kind === "managerPin") {
      fields = `<div class="notice">Set a 4-digit Manager PIN to require authorization before staff can void items, apply discounts, or cancel active orders in POS &amp; Billing.</div>
        <div class="form-grid two">
          ${field("4-Digit Manager PIN", "managerPin", settings.managerPin || "", "password", 'maxlength="4" inputmode="numeric" pattern="[0-9]{4}" placeholder="Leave blank to disable" autocomplete="new-password"')}
          ${field("Confirm 4-Digit PIN", "managerPinConfirm", settings.managerPin || "", "password", 'maxlength="4" inputmode="numeric" pattern="[0-9]{4}" placeholder="Re-enter 4-digit PIN" autocomplete="new-password"')}
        </div>`;
    } else if (kind === "billingRules") {
      fields = `<div class="form-grid two">${field("Max Cashier Discount (%)", "maxDiscountPercent", settings.maxDiscountPercent ?? 100, "number", 'required min="0" max="100" step="1"')}${select("Default POS Order Type", "defaultOrderType", ["Dine In", "Take Away", "Delivery"], settings.defaultOrderType || "Dine In")}</div>${check("Auto Round-Off Grand Total to Nearest ₹1", "roundOffTotal", settings.roundOffTotal)}<div class="notice">Max Cashier Discount prevents accidental excessive discounts during settlement.</div>`;
    } else if (kind === "receipt") {
      fields = `<div class="notice">Configure your thermal printer connection, paper size, invoice numbering, and receipt layout. Settings sync across Web &amp; Android.</div>
        <div class="form-grid two">
          ${field("Printer Profile Name", "printerName", settings.printerName || "Main Counter Printer", "text", 'maxlength="80" placeholder="Main Counter Printer"')}
          ${select("Connection Type", "printerConnection", ["Browser Print", "Bluetooth", "USB / Serial", "LAN / Wi-Fi"], settings.printerConnection || "Browser Print")}
          ${field("Network Printer IP (for LAN/Wi-Fi)", "printerIp", settings.printerIp || "", "text", 'maxlength="45" placeholder="192.168.1.100"')}
          ${field("Network Port (ESC/POS)", "printerPort", settings.printerPort || 9100, "number", 'min="1" max="65535" step="1"')}
          <label>Paper Size<select name="paperSize"><option value="58mm" ${settings.paperSize === "58mm" ? "selected" : ""}>58 mm thermal</option><option value="80mm" ${(settings.paperSize || "80mm") === "80mm" ? "selected" : ""}>80 mm thermal</option><option value="A4" ${settings.paperSize === "A4" ? "selected" : ""}>A4 standard</option></select></label>
          ${select("Font Size / Density", "printerFontSize", ["Compact", "Normal", "Large"], settings.printerFontSize || "Normal")}
          ${field("Custom Invoice Prefix", "receiptPrefix", settings.receiptPrefix || "INV-", "text", 'required maxlength="12"')}
          ${field("Starting Invoice Number", "startingInvoiceNumber", settings.startingInvoiceNumber || 1, "number", 'required min="1" step="1"')}
          ${field("KOT Ticket Prefix", "kotPrefix", settings.kotPrefix || "KOT-", "text", 'maxlength="12"')}
          ${field("Bill Receipt Copies", "billCopies", settings.billCopies || 1, "number", 'required min="1" max="5" step="1"')}
          ${field("KOT Copies", "kotCopies", settings.kotCopies || 1, "number", 'required min="1" max="5" step="1"')}
        </div>
        ${field("Custom Header Tagline", "receiptHeader", settings.receiptHeader || "", "text", 'maxlength="120" placeholder="Freshly cooked with love!"')}
        ${field("Custom Footer Message", "receiptFooter", settings.receiptFooter || "Thank You Visit Again", "text", 'maxlength="160"')}
        <div class="form-grid two">
          ${check("Auto-Print Bill on Settlement", "autoPrintBill", settings.autoPrintBill)}
          ${check("Auto-Print KOT on Send", "autoPrintKot", settings.autoPrintKot)}
          ${check("Auto-Cut Paper (ESC/POS)", "autoCutPaper", settings.autoCutPaper !== false)}
          ${check("Open Cash Drawer on Cash Bill", "openCashDrawer", settings.openCashDrawer)}
          ${check("Show Logo on Receipts", "showLogo", settings.showLogo)}
          ${check("Show GSTIN Number", "showGstinOnReceipt", settings.showGstinOnReceipt !== false)}
          ${check("Show FSSAI License", "showFssaiOnReceipt", settings.showFssaiOnReceipt !== false)}
          ${check("Show Customer Details", "showCustomer", settings.showCustomer)}
          ${check("Show Waiter Name on Receipts", "showWaiterName", settings.showWaiterName !== false)}
          ${check("Show UPI QR Code on Receipts", "showUpiQrOnReceipt", settings.showUpiQrOnReceipt !== false)}
          ${check("Show Item Notes on KOT", "showItemNotesOnKot", settings.showItemNotesOnKot !== false)}
        </div>
        <div class="row-start" style="gap:8px;flex-wrap:wrap">
          ${btn("🔌 Pair USB / Serial Printer", "pair-serial-printer", "", "small secondary")}
          ${btn("📶 Pair Bluetooth Printer", "pair-ble-printer", "", "small secondary")}
        </div>`;
    } else if (kind === "billDesign") {
      const tpl = settings.billTemplate || "Classic Thermal";
      const fontFam = settings.billFontFamily || "Monospace (Thermal)";
      const align = settings.billHeaderAlign || "Center";
      const divider = settings.billDividerStyle || "Dashed";
      const logoSize = settings.billLogoSize || "Medium";
      const accent = settings.billAccentColor || "#ad5c2e";
      const billTitle = settings.billTitle || "TAX INVOICE";
      const headerNote = settings.receiptHeader || "";
      const subHeader = settings.billSubHeader || "";
      const footerNote = settings.receiptFooter || "Thank You Visit Again";
      const socialHandle = settings.billSocialHandle || "";
      const termsNote = settings.billTerms || "";
      fields = `<div class="notice">Design your thermal &amp; digital bills like a pro POS. Pick a quick preset or customize every section with live preview.</div>
        <div>
          <span style="display:block;font-size:11.5px;font-weight:700;color:var(--muted);margin-bottom:6px;text-transform:uppercase;letter-spacing:.05em">Quick Presets</span>
          <div class="row-start" style="gap:8px;flex-wrap:wrap">
            <button type="button" class="chip" data-bill-preset="qsr">⚡ QSR / Fast Food</button>
            <button type="button" class="chip" data-bill-preset="fine">✨ Royal / Fine Dining</button>
            <button type="button" class="chip" data-bill-preset="gst">🧾 GST Formal</button>
            <button type="button" class="chip" data-bill-preset="eco">🌿 Minimal Eco</button>
          </div>
        </div>
        <div class="form-grid two">
          ${select("Bill Template Style", "billTemplate", ["Classic Thermal", "Modern Clean", "Compact Express", "GST Tax Invoice", "Royal Cafe"], tpl)}
          ${select("Receipt Font Family", "billFontFamily", ["Monospace (Thermal)", "Modern Sans (Poppins)", "Classic Serif"], fontFam)}
          ${select("Header Alignment", "billHeaderAlign", ["Center", "Left"], align)}
          ${select("Divider Line Style", "billDividerStyle", ["Dashed", "Dotted", "Solid", "Double"], divider)}
          ${select("Logo Size", "billLogoSize", ["Small", "Medium", "Large"], logoSize)}
          <label>Accent Color (Modern / Royal / A4)<input name="billAccentColor" type="color" value="${esc(accent)}" style="height:44px;padding:4px"></label>
          ${field("Bill Title", "billTitle", billTitle, "text", 'maxlength="40" placeholder="TAX INVOICE"')}
          ${field("Header Tagline (Optional)", "receiptHeader", headerNote, "text", 'maxlength="120" placeholder="Freshly cooked with love!"')}
        </div>
        <div class="form-grid two">
          ${field("Sub-Header (Optional)", "billSubHeader", subHeader, "text", 'maxlength="100" placeholder="Pure Veg · AC Family Dining"')}
          ${field("Wi-Fi / Instagram Line", "billSocialHandle", socialHandle, "text", 'maxlength="100" placeholder="Wi-Fi: Guest123 · IG: @restro"')}
        </div>
        ${field("Footer Thank-You Message", "receiptFooter", footerNote, "text", 'maxlength="160" placeholder="Thank You Visit Again"')}
        ${field("Terms / Extra Note (Optional)", "billTerms", termsNote, "text", 'maxlength="180" placeholder="Prices inclusive of applicable taxes"')}
        <div class="form-grid two">
          ${check("Show Restaurant Logo", "showLogo", settings.showLogo)}
          ${check("Show GSTIN & FSSAI", "showGstinOnReceipt", settings.showGstinOnReceipt !== false)}
          ${check("Show CGST / SGST Breakup", "showTaxBreakup", settings.showTaxBreakup !== false)}
          ${check("Show Item Rate Column", "showRateColumn", settings.showRateColumn !== false)}
          ${check("Show Customer Details", "showCustomer", settings.showCustomer)}
          ${check("Show Waiter Name", "showWaiterName", settings.showWaiterName !== false)}
          ${check("Show Item Notes on Bill", "showBillItemNotes", settings.showBillItemNotes)}
          ${check("Show Counter UPI QR on Bill", "showUpiQrOnReceipt", settings.showUpiQrOnReceipt !== false)}
          ${check('Show "Powered by MultiRestro"', "showPoweredBy", settings.showPoweredBy !== false)}
        </div>
        <div class="bill-design-preview-wrap">
          <div class="row" style="margin-bottom:8px"><strong style="font-size:12px;color:var(--muted)">LIVE BILL PREVIEW</strong><span class="badge purple">${esc(tpl)}</span></div>
          <div id="bill-design-live-preview" class="settings-receipt-mini" style="text-align:${align === "Left" ? "left" : "center"};border-top:3px solid ${esc(accent)};padding:14px;background:#fff;border-radius:10px;font-family:${fontFam.includes("Sans") ? "Poppins, sans-serif" : fontFam.includes("Serif") ? "Georgia, serif" : "'Courier New', monospace"}">
            <strong style="display:block;font-size:14px">${esc(settings.restaurantName || "MultiRestro")}</strong>
            <small style="display:block;font-weight:700;color:${esc(accent)}">${esc(billTitle)}</small>
            ${headerNote ? `<small style="display:block">${esc(headerNote)}</small>` : ""}
            ${subHeader ? `<small style="display:block;color:var(--muted)">${esc(subHeader)}</small>` : ""}
            <div style="margin:6px 0;color:#999;font-size:11px">${divider === "Dotted" ? "................................" : divider === "Solid" ? "________________________________" : divider === "Double" ? "================================" : "--------------------------------"}</div>
            <div style="display:flex;justify-content:space-between;font-size:12px"><span>2× Paneer Tikka</span><span>₹320.00</span></div>
            <div style="display:flex;justify-content:space-between;font-size:12px"><span>1× Butter Naan</span><span>₹55.00</span></div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:3px"><span>CGST + SGST (5%)</span><span>₹18.75</span></div>
            <div style="margin:6px 0;color:#999;font-size:11px">${divider === "Dotted" ? "................................" : divider === "Solid" ? "________________________________" : divider === "Double" ? "================================" : "--------------------------------"}</div>
            <div style="display:flex;justify-content:space-between;font-weight:700;font-size:13px"><span>GRAND TOTAL</span><span>₹393.75</span></div>
            <small class="muted" style="display:block;margin-top:6px">${esc(footerNote)}</small>
            ${socialHandle ? `<small style="display:block;font-size:10.5px;color:${esc(accent)}">${esc(socialHandle)}</small>` : ""}
            ${termsNote ? `<small class="muted" style="display:block;font-size:10px">${esc(termsNote)}</small>` : ""}
          </div>
        </div>`;
    } else if (kind === "upi") {
      const accepted = settings.acceptedMethods || ["Cash", "UPI", "Card", "Wallet"];
      let generatedQr = "";
      if (settings.upiId) {
        try {
          generatedQr = generateQRDataUrl(
            `upi://pay?pa=${encodeURIComponent(settings.upiId)}&pn=${encodeURIComponent(settings.upiPayeeName || settings.restaurantName || "MultiRestro")}&cu=INR`,
            120,
          );
        } catch {
          generatedQr = "";
        }
      }
      const qrPreviewSrc = settings.upiQrUrl || generatedQr;
      fields = `<div class="form-grid two">${field("Restaurant UPI VPA ID", "upiId", settings.upiId, "text", 'maxlength="100" placeholder="restaurant@upi"')}${field("Merchant Payee Name", "upiPayeeName", settings.upiPayeeName || settings.restaurantName, "text", 'maxlength="80"')}</div>
        <div class="row-start" style="gap:14px;align-items:center">
          <img id="upi-qr-live-preview" src="${esc(qrPreviewSrc || appUrl("assets/images/app_logo.png"))}" alt="UPI QR Preview" style="width:76px;height:76px;border-radius:10px;object-fit:cover;border:1px solid var(--line);background:#fff;${qrPreviewSrc ? "" : "opacity:.35"}">
          <label style="flex:1">Upload Custom UPI QR Code Image (Compresses to JPEG)<input name="upiQrFile" type="file" accept="image/png,image/jpeg,image/webp"></label>
        </div>
        <div><span style="display:block;font-size:12px;color:var(--muted);margin-bottom:8px">Accepted Payment Modes</span><div class="grid grid-2" style="gap:8px">${["Cash", "UPI", "Card", "Wallet"].map((m) => check(m, "acceptedMethods", accepted.includes(m)).replace(`>${m}<`, ` value="${m}">${m}<`)).join("")}</div></div>
        <div class="notice warn">Saves your UPI identity &amp; custom QR image to Firebase Storage (<code>upi_qr/</code>) for counter &amp; receipt display.</div>`;
    } else if (kind === "qrOrdering") {
      fields = `${check("Enable Public Table QR Self-Ordering", "qrOrderingEnabled", settings.qrOrderingEnabled !== false)}${check("Require Guest Name & 10-Digit Mobile Before Ordering", "qrRequireGuestInfo", settings.qrRequireGuestInfo !== false)}${field("Estimated Preparation Time (Minutes)", "qrPrepMinutes", settings.qrPrepMinutes || 20, "number", 'required min="1" max="180" step="1"')}<label>Welcome Message on QR Menu (Optional)<textarea name="qrWelcomeNote" maxlength="160" placeholder="Freshly prepared to order!">${esc(settings.qrWelcomeNote || "")}</textarea></label>`;
    } else if (kind === "alerts") {
      fields = `${field("Kitchen SLA Overdue Warning (Minutes)", "kotAlertMinutes", settings.kotAlertMinutes || 15, "number", 'required min="1" max="180" step="1"')}${check("Enable Browser Sound Chime for New KOTs & Bill Requests", "soundAlerts", soundOn)}<div class="notice">Tickets waiting longer than the SLA threshold are highlighted as DELAYED on KDS &amp; Active Orders.</div>`;
    } else if (kind === "rules") {
      showModal(
        titles.rules,
        `<div class="stack">
           <div class="notice">Orders follow a strict kitchen-to-cashier lifecycle synchronized across Web and Android.</div>
           <div class="review-row"><span>Order Lifecycle</span><strong>NEW → PREPARING → READY → SERVED → BILLING → PAID</strong></div>
           <div class="review-row"><span>Table Release Rule</span><strong>Automatic FREE once all active table orders settle</strong></div>
           <div class="review-row"><span>Waiter / Floor Role</span><strong>POS Orders, Tables, Serve Ready Orders</strong></div>
           <div class="review-row"><span>Kitchen / Chef Role</span><strong>KDS Acceptance, Prep Progress, Inventory</strong></div>
           <div class="review-row"><span>Cashier Role</span><strong>Discounts, Settlement, 80mm Receipts, Customers</strong></div>
           <div class="review-row"><span>Owner / Manager</span><strong>Full Workspace, Staff, Menu, Reports &amp; Settings</strong></div>
         </div>`,
      );
      return;
    }
    showModal(titles[kind] || VIEW_META.settings[0], `<form data-form="settings" data-kind="${kind}"><div class="form-grid">${fields}</div>${formActions()}</form>`);
  }

  static openReserveModal(tableId) {
    showModal(
      "Reserve Table",
      `<form data-form="reserve" data-id="${esc(tableId)}"><div class="form-grid two">${field("Customer Name *", "customerName", "", "text", 'required maxlength="100" placeholder="Guest full name"')}${field("Phone (Optional)", "phone", "", "tel", 'maxlength="15" placeholder="10-digit mobile"')}${field("Party Size (Guests)", "guests", "2", "number", 'min="1" max="50" step="1"')}${field("Reservation Date & Time", "reservationTime", "", "datetime-local")}</div><label style="margin-top:12px">Special Requests / Notes<textarea name="notes" maxlength="200" placeholder="Window seat, birthday, high chair…"></textarea></label>${formActions("Reserve Table")}</form>`,
    );
  }

  static openTableActionsModal(table, session, activeOrderId = "") {
    const actions = [
      ["FREE", "RESERVED"].includes(table.status) && ["Owner", "Manager", "Waiter"].includes(session.role) ? btn("New Order", "table-order", table.id) : "",
      activeOrderId ? btn("View Order", "order-detail", activeOrderId, "secondary") : "",
      ["Owner", "Manager", "Waiter"].includes(session.role) ? btn("Table QR", "table-qr", table.id, "secondary") : "",
      ["Owner", "Manager"].includes(session.role) ? btn("Edit", "edit-table", table.id, "secondary") : "",
      table.status === "FREE" && ["Owner", "Manager"].includes(session.role) ? btn("Delete", "delete-table", table.id, "danger") : "",
      table.status === "RESERVED" && ["Owner", "Manager", "Waiter"].includes(session.role) ? btn("Release", "release-table", table.id, "secondary") : "",
      ["OCCUPIED", "BILLING"].includes(table.status) && !activeOrderId && ["Owner", "Manager"].includes(session.role) ? btn("Mark Table Free", "force-free-table", table.id, "secondary") : "",
    ].filter(Boolean).join("");
    showModal(`Table ${table.name}`, `<div class="table-action-menu">${actions || empty("No actions available", "table")}</div>`);
  }

  static openAddNameModal(action) {
    showModal(
      action === "add-floor" ? "Add New Floor" : "Add Category",
      `<form data-form="${action}">${field("Name *", "name", "", "text", 'required maxlength="60"')}${formActions("Add")}</form>`,
    );
  }
}
