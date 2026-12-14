/**
 * Customer Directory View (`dashboard.html#customers`)
 */
import { btn, dataTable, esc, fmt, heading, matches, searchBar, showModal } from "./UIHelper.js";

export class CustomerView {
  static render({ workspace, query }) {
    const list = workspace.customers.filter((c) => matches(query, c.name, c.phone));
    return (
      heading("Customers", "Visit count and cumulative order spending.") +
      `<div class="toolbar">${searchBar("Search customer or phone…", query)}</div>` +
      dataTable(
        ["Customer", "Mobile", "Visits", "Total Spend", "Details"],
        list.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${c.visits}</td><td>${fmt(c.totalSpent)}</td><td>${btn("View", "customer-detail", c.id || c.phone, "small secondary")}</td></tr>`),
      )
    );
  }

  static openDetailModal(customer) {
    showModal(
      "Customer Details",
      `<div class="form-grid two"><div><span class="muted">Name</span><p>${esc(customer.name || "Guest")}</p></div><div><span class="muted">Mobile</span><p>${esc(customer.phone || "—")}</p></div><div><span class="muted">Visits</span><p>${Number(customer.visits) || 0}</p></div><div><span class="muted">Total Spend</span><p>${fmt(customer.totalSpent)}</p></div></div>`,
    );
  }
}
