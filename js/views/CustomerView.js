/**
 * Customer Directory View (`dashboard.html#customers`)
 */
import { dataTable, esc, fmt, heading, matches, searchBar } from "./UIHelper.js";

export class CustomerView {
  static render({ workspace, query }) {
    const list = workspace.customers.filter((c) => matches(query, c.name, c.phone));
    return (
      heading("Customers", "Visit count and cumulative order spending.") +
      `<div class="toolbar">${searchBar("Search customer or phone…", query)}</div>` +
      dataTable(
        ["Customer", "Mobile", "Visits", "Total Spend"],
        list.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${c.visits}</td><td>${fmt(c.totalSpent)}</td></tr>`),
      )
    );
  }
}
