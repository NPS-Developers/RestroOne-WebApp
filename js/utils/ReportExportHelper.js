/**
 * PDF & Excel Report Exporting Helper (`ReportExportHelper`)
 * Uses jsPDF + jspdf-autotable for PDF reports and SheetJS (xlsx) for Excel workbooks.
 */
import { dateStr, formatOrderId } from "../views/UIHelper.js";

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "1") return resolve();
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => {
      s.dataset.loaded = "1";
      resolve();
    };
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function ensurePdfLibs() {
  if (!window.jspdf?.jsPDF) {
    await loadScriptOnce("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js");
  }
  if (!window.jspdf?.jsPDF?.API?.autoTable) {
    await loadScriptOnce("https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js");
  }
  return window.jspdf.jsPDF;
}

async function ensureXlsxLib() {
  if (!window.XLSX) {
    await loadScriptOnce("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
  }
  return window.XLSX;
}

function buildRows(paidOrders, settings, calculateTotals) {
  return paidOrders.map((o) => {
    const t = calculateTotals(o, settings);
    return {
      orderId: formatOrderId(o),
      date: dateStr(o.paidAt || o.createdAt),
      orderType: o.orderType || "Dine In",
      customer: o.customerName || "Walk-in",
      payment: o.paymentMethod || "Cash",
      subtotal: Number(t.subtotal || 0),
      discount: Number(t.discount || 0),
      tax: Number(t.tax || 0),
      serviceCharge: Number(t.serviceCharge || 0),
      grandTotal: Number(t.grandTotal || 0),
    };
  });
}

export class ReportExportHelper {
  static async exportToPdf({ restaurantName = "MultiRestro", filter = "All", paidOrders = [], settings = {}, calculateTotals }) {
    const jsPDF = await ensurePdfLibs();
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    const rows = buildRows(paidOrders, settings, calculateTotals);
    const totalRevenue = rows.reduce((s, r) => s + r.grandTotal, 0);
    const totalTax = rows.reduce((s, r) => s + r.tax, 0);
    const totalDiscount = rows.reduce((s, r) => s + r.discount, 0);

    doc.setFontSize(18);
    doc.setTextColor(35, 23, 16);
    doc.text(`${restaurantName} — Sales & Tax Report`, 40, 44);

    doc.setFontSize(10);
    doc.setTextColor(104, 87, 76);
    doc.text(`Period: ${filter}  |  Generated: ${new Date().toLocaleString("en-IN")}  |  Settled Bills: ${rows.length}`, 40, 62);
    doc.text(
      `Net Collections: INR ${totalRevenue.toFixed(2)}   |   Total Tax: INR ${totalTax.toFixed(2)}   |   Discounts: INR ${totalDiscount.toFixed(2)}`,
      40,
      78,
    );

    doc.autoTable({
      startY: 96,
      head: [["Order ID", "Date", "Type", "Customer", "Payment", "Subtotal", "Discount", "Tax", "Service", "Grand Total"]],
      body: rows.map((r) => [
        r.orderId,
        r.date,
        r.orderType,
        r.customer,
        r.payment,
        r.subtotal.toFixed(2),
        r.discount.toFixed(2),
        r.tax.toFixed(2),
        r.serviceCharge.toFixed(2),
        r.grandTotal.toFixed(2),
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [173, 92, 46], textColor: 255 },
      alternateRowStyles: { fillColor: [250, 246, 241] },
    });

    const slug = String(filter || "all").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    doc.save(`multirestro-report-${slug}.pdf`);
  }

  static async exportToExcel({ restaurantName = "MultiRestro", filter = "All", paidOrders = [], settings = {}, calculateTotals }) {
    const XLSX = await ensureXlsxLib();
    const rows = buildRows(paidOrders, settings, calculateTotals);
    const totalRevenue = rows.reduce((s, r) => s + r.grandTotal, 0);
    const totalTax = rows.reduce((s, r) => s + r.tax, 0);
    const totalDiscount = rows.reduce((s, r) => s + r.discount, 0);

    const summaryRows = [
      ["Restaurant", restaurantName],
      ["Report Period", filter],
      ["Generated At", new Date().toLocaleString("en-IN")],
      ["Settled Bills", rows.length],
      ["Net Collections (INR)", Number(totalRevenue.toFixed(2))],
      ["Total Tax (INR)", Number(totalTax.toFixed(2))],
      ["Total Discounts (INR)", Number(totalDiscount.toFixed(2))],
      [],
      ["Payment Method", "Total (INR)"],
      ...["Cash", "UPI", "Card", "Wallet"].map((m) => [
        m,
        Number(rows.filter((r) => r.payment === m).reduce((s, r) => s + r.grandTotal, 0).toFixed(2)),
      ]),
    ];

    const txSheetRows = rows.map((r) => ({
      "Order ID": r.orderId,
      Date: r.date,
      "Order Type": r.orderType,
      Customer: r.customer,
      Payment: r.payment,
      "Subtotal (INR)": Number(r.subtotal.toFixed(2)),
      "Discount (INR)": Number(r.discount.toFixed(2)),
      "Tax (INR)": Number(r.tax.toFixed(2)),
      "Service Charge (INR)": Number(r.serviceCharge.toFixed(2)),
      "Grand Total (INR)": Number(r.grandTotal.toFixed(2)),
    }));

    const itemCounts = {};
    paidOrders.forEach((o) =>
      (o.items || []).forEach((i) => {
        itemCounts[i.name] = (itemCounts[i.name] || 0) + (Number(i.quantity) || 0);
      }),
    );
    const topItemsRows = Object.entries(itemCounts)
      .sort((a, b) => b[1] - a[1])
      .map(([name, qty]) => ({ Item: name, "Quantity Sold": qty }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Summary");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txSheetRows.length ? txSheetRows : [{ Notice: "No settled transactions" }]), "Transactions");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(topItemsRows.length ? topItemsRows : [{ Notice: "No items sold" }]), "Top Items");

    const slug = String(filter || "all").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    XLSX.writeFile(wb, `multirestro-report-${slug}.xlsx`);
  }
}
