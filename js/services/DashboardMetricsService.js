/**
 * Dashboard Metrics & Report Analytics Service
 * Pure computation helpers for overview KPIs, 7-day sales trends, shift totals, and report filtering.
 */
import { OrderModel } from "../models/OrderModel.js";

export class DashboardMetricsService {
  static filterReportOrders(w, filter) {
    const now = Date.now();
    const day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    return w.orders.filter(
      (o) =>
        o.paid &&
        (filter === "All" ||
          (filter === "Today" ? day(o.paidAt) === day(now) : now - o.paidAt < (filter === "7 Days" ? 7 : 30) * 86400000)),
    );
  }

  static computeOverviewData(w) {
    const day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const paid = w.orders.filter((o) => o.paid && day(o.paidAt) === day(Date.now()));
    const metrics = {
      paid,
      sales: paid.reduce((s, o) => s + OrderModel.calculateTotals(o, w.settings).grandTotal, 0),
      active: w.orders.filter((o) => !o.paid && !["CANCELLED", "REJECTED", "COMPLETED", "PAID"].includes(o.status)),
      occupied: w.tables.filter((t) => t.isOccupied()).length,
      lowStockCount: w.inventory.filter((i) => i.isLowStock()).length,
    };
    const trendBars = Array.from({ length: 7 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 6 + i);
      const targetDay = d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      return {
        label: d.toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }),
        value: w.orders
          .filter((o) => o.paid && new Date(o.paidAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) === targetDay)
          .reduce((sum, o) => sum + OrderModel.calculateTotals(o, w.settings).grandTotal, 0),
      };
    });
    const shiftTotals = [
      ["Morning", 8, 12],
      ["Lunch Rush", 12, 16],
      ["Evening", 16, 20],
      ["Dinner Rush", 20, 24],
    ].map(([label, a, b]) => [
      label,
      paid
        .filter((o) => {
          const hour = Number(new Date(o.paidAt).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }));
          return hour >= a && hour < b;
        })
        .reduce((n, o) => n + OrderModel.calculateTotals(o, w.settings).grandTotal, 0),
    ]);
    return { metrics, trendBars, shiftTotals };
  }
}
