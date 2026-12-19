/**
 * Table & POS Order Model (`active_orders` & `completed_orders`)
 * Encapsulates Firestore serialization, formatting, and tax/bill calculation helpers.
 */
const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;
const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
const millis = (v) => {
  if (typeof v?.toMillis === "function") return v.toMillis();
  if (v?.seconds) return v.seconds * 1000;
  if (typeof v === "string" && v.trim()) {
    const parsed = Date.parse(v);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number(v) || Date.now();
};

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
    if (order.complimentary) {
      return {
        lineTotal: 0,
        subtotal: 0,
        discount: 0,
        serviceCharge: 0,
        tax: 0,
        cgst: 0,
        sgst: 0,
        taxRate: settings.taxEnabled ? Number(settings.taxRate) || 0 : 0,
        inclusiveTax: Boolean(settings.inclusiveTax),
        grandTotal: 0,
      };
    }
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
    const rawTotal = money(net + serviceCharge + tax);
    const grandTotal = settings.roundOffTotal ? Math.round(rawTotal) : rawTotal;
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
      inclusiveTax: Boolean(settings.inclusiveTax),
      grandTotal,
    };
  }

  static typeCode(type) {
    return { "Dine In": "DINE_IN", "Take Away": "TAKE_AWAY", Delivery: "DELIVERY" }[type] || type;
  }

  static normalizeOrderType(orderOrType) {
    const raw = typeof orderOrType === "string" ? orderOrType : orderOrType?.orderType;
    return String(raw || "").toLowerCase().replace(/[-_ ]/g, "");
  }

  static isDineIn(orderOrType) {
    const norm = OrderModel.normalizeOrderType(orderOrType);
    return norm === "dinein" || norm === "normal" || norm === "" || norm.includes("dine");
  }

  static isDelivery(orderOrType) {
    return OrderModel.normalizeOrderType(orderOrType).includes("delivery");
  }

  static matchesTypeFilter(order, typeFilter = "All") {
    if (!typeFilter || typeFilter === "All") return true;
    if (typeFilter === "Dine In") return OrderModel.isDineIn(order);
    if (typeFilter === "Delivery") return OrderModel.isDelivery(order);
    if (typeFilter === "Take Away") return !OrderModel.isDineIn(order) && !OrderModel.isDelivery(order);
    return true;
  }

  static badgeInfo(order) {
    const status = String(order?.sourceStatus || order?.status || "PENDING").toUpperCase();
    if (!OrderModel.isDineIn(order)) {
      if (["SERVED", "COMPLETED"].includes(status)) return { label: "HANDED OVER", style: "completed" };
      if (status === "PAID" || order?.paid) return { label: "PAID - PENDING PICKUP", style: "paid" };
      if (status === "READY") return { label: "READY FOR PICKUP", style: "ready" };
      if (["PENDING", "NEW", ""].includes(status)) return { label: "TAKE AWAY - UNPAID", style: "orange" };
      return { label: status, style: status.toLowerCase() };
    }
    const displayStatus = order?.status || (status === "PENDING" ? "NEW" : status);
    return { label: displayStatus, style: String(displayStatus).toLowerCase() };
  }

  static toItemsPayload(items) {
    return (items || []).map((i) => ({
      itemId: i.itemId || i.foodId,
      catalogItemId: i.catalogItemId || i.itemId || i.foodId,
      categoryId: i.categoryId || "general",
      itemName: i.itemName || i.name,
      variantName: i.variant || "",
      price: Number(i.price),
      quantity: Number(i.quantity),
      rowTotal: OrderModel.calculateRowTotal(i.price, i.quantity),
      orderedQuantity: i.orderedQuantity || 0,
      readyQuantity: i.readyQuantity || 0,
      itemStatus: i.itemStatus || "PENDING",
      itemNote: i.itemNote || i.note || "",
      isVeg: typeof i.isVeg === "boolean" ? i.isVeg : i.category !== "Non-Veg",
      category: i.category || (i.isVeg === false ? "Non-Veg" : "Veg"),
      lineId: i.id,
    }));
  }

  static isTerminalOrSettledData(d = {}) {
    const rawStatus = String(d.orderStatus || d.order_status || d.status || "")
      .trim()
      .toUpperCase();
    return (
      ["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(rawStatus) ||
      Boolean(d.paidAt || d.completedAt)
    );
  }

  static fromFirestore(docSnap) {
    const d = docSnap.data();
    const rawStatus = String(d.orderStatus || d.order_status || d.status || "").trim().toUpperCase();
    const status = rawStatus || "PENDING";
    const paid = ["PAID", "COMPLETED"].includes(status) || !!d.paidAt || !!d.completedAt;
    const rawType = String(d.orderType || d.order_type || "").trim();
    const normalizedType =
      ORDER_TYPE_MAP[rawType.toUpperCase()] ||
      (OrderModel.isDineIn(rawType) ? "Dine In" : OrderModel.isDelivery(rawType) ? "Delivery" : "Take Away");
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
      orderType: normalizedType,
      customerName: d.customerName || "",
      customerPhone: d.customerMobile || d.customerPhone || "",
      note: d.specialNotes || d.note || "",
      items,
      status: status === "PENDING" || status === "NEW" ? "NEW" : ["PAID", "COMPLETED"].includes(status) ? status : paid ? "PAID" : status,
      sourceStatus: status,
      paid,
      createdAt: created,
      updatedAt: updated,
      paidAt: paid ? millis(d.paidAt || d.completedAt || d.updatedAt || d.timestamp || d.createdAt) : null,
      orderedBy: d.orderedBy || d.waiterName || "",
      waiterId: d.waiterId || "",
      discount,
      waiveService: !!d.waiveService,
      complimentary: !!d.complimentary,
      paymentMethod: d.paymentMethod || "",
      received: num(
        d.receivedAmount ??
          d.cashReceived ??
          d.amountReceived ??
          d.paidAmount ??
          (paid && String(d.paymentMethod || "Cash").toLowerCase() === "cash" ? d.grandTotal ?? d.total : 0),
      ),
      change: num(d.changeAmount ?? d.change ?? 0),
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
              inclusiveTax: Boolean(d.receiptSettings?.inclusiveTax),
              grandTotal: num(d.grandTotal ?? d.total),
            },
            receiptSettings: d.receiptSettings || undefined,
          }
        : {}),
    });
  }
}
