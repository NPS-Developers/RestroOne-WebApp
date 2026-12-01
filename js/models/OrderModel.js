/**
 * Table & POS Order Model (`active_orders` & `completed_orders`)
 * Encapsulates Firestore serialization, formatting, and tax/bill calculation helpers.
 */
const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;
const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const millis = (v) =>
  typeof v?.toMillis === "function" ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Number(v) || Date.now();

export const ORDER_TYPE_MAP = {
  DINE_IN: "Dine In",
  TAKE_AWAY: "Take Away",
  DELIVERY: "Delivery",
};

export class OrderModel {
  constructor(data = {}) {
    Object.assign(this, data);
  }

  static calculateRowTotal(price, quantity) {
    return money(num(price) * num(quantity));
  }

  static formatCurrency(amount) {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(amount || 0);
  }

  static calculateTotals(order = {}, settings = {}) {
    if (order.bill) return JSON.parse(JSON.stringify(order.bill));
    const lineTotal = money(
      (order.items || [])
        .filter((item) => item.itemStatus !== "REJECTED")
        .reduce((sum, item) => sum + OrderModel.calculateRowTotal(item.price, item.quantity), 0),
    );
    const rate = settings.taxEnabled ? Number(settings.taxRate) / 100 : 0;
    const subtotal = money(settings.inclusiveTax && rate ? lineTotal / (1 + rate) : lineTotal);
    const discount = money(Math.min(subtotal, Math.max(0, Number(order.discount) || 0)));
    const net = money(subtotal - discount);
    const hasService =
      settings.serviceEnabled &&
      !order.waiveService &&
      (!settings.dineInOnly || order.orderType === "Dine In");
    const serviceCharge = hasService ? money((net * Number(settings.serviceRate)) / 100) : 0;
    const tax = money((net + (settings.serviceTax ? serviceCharge : 0)) * rate);
    const grandTotal = money(net + serviceCharge + tax);
    const cgst = money(tax / 2);
    return {
      lineTotal,
      subtotal,
      discount,
      serviceCharge,
      tax,
      cgst,
      sgst: money(tax - cgst),
      taxRate: rate * 100,
      grandTotal,
    };
  }

  static typeCode(type) {
    return { "Dine In": "DINE_IN", "Take Away": "TAKE_AWAY", Delivery: "DELIVERY" }[type] || type;
  }

  static toItemsPayload(items) {
    return (items || []).map((i) => ({
      itemId: i.foodId,
      itemName: i.name,
      variantName: i.variant || "",
      price: i.price,
      quantity: i.quantity,
      rowTotal: OrderModel.calculateRowTotal(i.price, i.quantity),
      orderedQuantity: i.orderedQuantity || 0,
      readyQuantity: i.readyQuantity || 0,
      itemStatus: i.itemStatus || "PENDING",
      itemNote: i.note || "",
      category: i.category || "Veg",
      lineId: i.id,
    }));
  }

  static fromFirestore(docSnap) {
    const d = docSnap.data();
    const status = String(d.orderStatus || d.order_status || d.status || "PENDING").toUpperCase();
    const paid = ["PAID", "COMPLETED"].includes(status) || !!d.paidAt || !!d.completedAt;
    const items = (d.items || []).map((i, n) => ({
      id: i.lineId || `${i.itemId || n}_${n}`,
      foodId: i.itemId || "",
      name: i.itemName || i.item_name || i.name || "Item",
      price: num(i.price ?? i.unitPrice),
      quantity: num(i.quantity ?? i.qty),
      variant: i.variantName || "",
      addons: [],
      note: i.itemNote || i.item_note || i.instructions || "",
      itemStatus: i.itemStatus || "PENDING",
      orderedQuantity: num(i.orderedQuantity),
      readyQuantity: num(i.readyQuantity),
      category: i.category || "Veg",
    }));
    const gst = num(d.gst ?? d.tax);
    const subtotal = num(d.subtotal);
    const serviceCharge = num(d.serviceChargeAmount ?? d.serviceCharge);
    const discount = num(d.discountAmount ?? d.discount);
    const created = millis(d.timestamp || d.createdAt);
    const updated = millis(d.updatedAt || d.timestamp || d.createdAt);

    return new OrderModel({
      id: d.orderId || docSnap.id,
      cloudId: docSnap.id,
      cloudPath: docSnap.ref.path,
      tableId: d.tableId || "",
      tableLabel: d.tableName || d.tableLabel || "Counter",
      floorId: d.floorId || "",
      orderType: ORDER_TYPE_MAP[d.orderType] || d.orderType || "Dine In",
      customerName: d.customerName || "",
      customerPhone: d.customerMobile || d.customerPhone || "",
      note: d.specialNotes || d.note || "",
      items,
      status: status === "PENDING" || status === "NEW" ? "NEW" : paid ? "SERVED" : status,
      sourceStatus: status,
      paid,
      createdAt: created,
      updatedAt: updated,
      paidAt: paid ? millis(d.paidAt || d.completedAt || d.updatedAt || d.timestamp || d.createdAt) : null,
      orderedBy: d.orderedBy || d.waiterName || "",
      waiterId: d.waiterId || "",
      discount,
      waiveService: !!d.waiveService,
      paymentMethod: d.paymentMethod || "",
      received: num(d.receivedAmount),
      change: num(d.changeAmount),
      rejectionReason: d.rejectionReason || "",
      receiptTableName: paid ? d.tableName || d.tableLabel || "Counter" : undefined,
      ...(paid
        ? {
            bill: {
              lineTotal: subtotal,
              subtotal,
              discount,
              serviceCharge,
              tax: gst,
              cgst: Math.round(gst * 50) / 100,
              sgst: gst - Math.round(gst * 50) / 100,
              taxRate: d.receiptSettings?.taxRate ?? (subtotal ? Math.round((gst / subtotal) * 10000) / 100 : 0),
              grandTotal: num(d.grandTotal ?? d.total),
            },
            receiptSettings: d.receiptSettings || undefined,
          }
        : {}),
    });
  }
}
