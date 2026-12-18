/**
 * Customer Directory View (`/pages/admin/dashboard.html#customers`)
 */
import { btn, dataTable, dateStr, esc, fmt, formatOrderId, heading, matches, searchBar, showModal } from "./UIHelper.js";

const normDigits = (phone) => String(phone || "").replace(/\D/g, "").slice(-10);

export class CustomerView {
  static render({ workspace, query }) {
    const allCustomers = workspace.customers || [];
    const repeatCount = allCustomers.filter((c) => Number(c.visits) >= 2).length;
    const totalSpend = allCustomers.reduce((s, c) => s + (Number(c.totalSpent) || 0), 0);
    const list = allCustomers.filter((c) => matches(query, c.name, c.phone));
    return (
      heading("Customers", "Visit count, last visit, and cumulative order spending.") +
      `<div class="roster-summary-strip cols-3">
        <div class="roster-stat-card"><span>Total Customers</span><strong>${allCustomers.length}</strong></div>
        <div class="roster-stat-card green"><span>Repeat Guests (2+)</span><strong>${repeatCount}</strong></div>
        <div class="roster-stat-card blue"><span>Cumulative Spend</span><strong>${fmt(totalSpend)}</strong></div>
      </div>` +
      `<div class="toolbar">${searchBar("Search customer or phone…", query)}<small class="muted">${list.length} ${list.length === 1 ? "customer" : "customers"}</small><div class="toolbar-end">${btn("Export CSV", "export-customers", "", "secondary", "export")}</div></div>` +
      dataTable(
        ["Customer", "Mobile", "Tier", "Visits", "Total Spend", "Last Visit", "Details"],
        list.map((c) => {
          const visits = Number(c.visits) || 0;
          const spent = Number(c.totalSpent) || 0;
          const tier = visits >= 5 || spent >= 5000 ? ["VIP", "purple"] : visits >= 2 ? ["Repeat", "green"] : ["New", "blue"];
          return `<tr><td><strong>${esc(c.name || "Guest")}</strong></td><td>${esc(c.phone || "—")}</td><td><span class="badge ${tier[1]}">${tier[0]}</span></td><td>${visits}</td><td><strong>${fmt(spent)}</strong></td><td>${c.lastVisit ? dateStr(c.lastVisit) : "—"}</td><td>${btn("View", "customer-detail", c.id || c.phone, "small secondary")}</td></tr>`;
        }),
        "person",
        "No customers recorded yet",
      )
    );
  }

  static openDetailModal(customer, workspace = {}) {
    const custDigits = normDigits(customer.phone);
    const history = (workspace.orders || [])
      .filter((o) => {
        if (!o.paid) return false;
        const ordDigits = normDigits(o.customerPhone);
        if (custDigits && ordDigits && custDigits === ordDigits) return true;
        return Boolean(customer.name && o.customerName && customer.name.toLowerCase() === o.customerName.toLowerCase());
      })
      .slice(0, 8);
    showModal(
      "Customer Details",
      `<div class="form-grid two">
         <div><span class="muted">Name</span><p><strong>${esc(customer.name || "Guest")}</strong></p></div>
         <div><span class="muted">Mobile</span><p><strong>${esc(customer.phone || "—")}</strong></p></div>
         <div><span class="muted">Visits</span><p><strong>${Number(customer.visits) || 0}</strong></p></div>
         <div><span class="muted">Total Spend</span><p><strong>${fmt(customer.totalSpent)}</strong></p></div>
         <div><span class="muted">Last Visit</span><p><strong>${customer.lastVisit ? dateStr(customer.lastVisit) : "—"}</strong></p></div>
       </div>
       ${history.length ? `<h3 style="margin:18px 0 8px">Recent Paid Orders</h3>${history.map((o) => `<div class="review-row"><span>${esc(formatOrderId(o))} · ${dateStr(o.paidAt || o.createdAt)}</span><strong>${fmt(o.bill?.grandTotal || 0)}</strong></div>`).join("")}` : '<p class="muted" style="margin-top:16px">No settled order history found in current view.</p>'}`,
    );
  }
}
