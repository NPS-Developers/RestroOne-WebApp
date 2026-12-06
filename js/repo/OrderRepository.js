/**
 * Order, Restaurant Settings, Customers & Activity Logs Repository
 * (`restaurants/{restaurantId}`, `active_orders`, `completed_orders`, `customers`, `logs`)
 * Pure Firestore & Cloud Functions layer — ZERO DOM, window, or UI code.
 */
import { db, firestoreSDK, callFunction } from "../config/firebase.js";
import { OrderModel } from "../models/OrderModel.js";
import { Logger } from "../utils/Logger.js";
import { TableRepository } from "./TableRepository.js";

const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;
const millis = (v) =>
  typeof v?.toMillis === "function" ? v.toMillis() : v?.seconds ? v.seconds * 1000 : Number(v) || Date.now();

function segment(value) {
  if (typeof value !== "string" || !value || value.includes("/") || value === "." || value === "..") {
    throw new Error("Invalid database identifier");
  }
  return value;
}

export const OrderRepositoryPaths = {
  restaurant: (rid) => `restaurants/${segment(rid)}`,
  counter: (rid) => `restaurants/${segment(rid)}/active_orders`,
  completed: (rid, oid) => `restaurants/${segment(rid)}/completed_orders/${segment(oid)}`,
};

export function settingsFromSource(d = {}) {
  const tax = d.taxSettings || {};
  const bill = d.billingPrinterSettings || {};
  const service = d.serviceChargeSettings || {};
  const profile = d.restaurantProfile || {};
  const owner = d.ownerProfile || {};
  const address = d.addressInfo || {};
  return {
    restaurantName: d.restaurantName || d.name || profile.restaurantName || "Restaurant",
    ownerName: d.ownerName || owner.ownerFullName || "",
    phone: profile.contactPhone || d.contactPhone || d.phone || d.ownerPhone || "",
    address:
      d.address ||
      [address.addressLine1, address.city, address.state, address.pincode].filter(Boolean).join(", "),
    currency: "INR",
    gstin: tax.gstNumber || d.gstNumber || "",
    fssai: tax.fssaiNumber || d.fssaiNumber || "",
    taxEnabled: tax.chargeTaxOnBills ?? d.chargeTaxOnBills ?? d.taxEnabled ?? false,
    taxRate: num(tax.defaultTaxRate ?? d.defaultTaxRate ?? d.taxRate ?? 5),
    inclusiveTax: tax.priceIncludesTax ?? d.priceIncludesTax ?? d.taxInclusive ?? false,
    serviceEnabled: d.serviceChargeEnabled ?? service.enabled ?? false,
    serviceRate: num(d.serviceChargePercent ?? service.percent ?? 5),
    serviceTax: d.serviceChargeApplyTax ?? service.applyTax ?? false,
    dineInOnly: d.serviceChargeDineInOnly ?? service.dineInOnly ?? false,
    receiptPrefix: bill.invoicePrefix || d.invoicePrefix || "INV-",
    receiptFooter: bill.customFooterMessage || d.receiptFooter || "Thank You Visit Again",
    showLogo: bill.showLogoOnReceipts ?? true,
    showCustomer: bill.showCustomerInfo ?? true,
    upiId: d.upiSettings?.upiId || d.upiId || "",
    isOpen:
      typeof d.isOpen === "boolean"
        ? d.isOpen
        : String(d.status || "OPEN").toUpperCase() !== "CLOSED",
    operationalStatus: String(d.status || (d.isOpen === false ? "CLOSED" : "OPEN")).toUpperCase(),
  };
}

export class OrderRepository {
  static async fetchAuthorizedRestaurants(profile) {
    const f = firestoreSDK;
    const docMap = new Map();

    if (profile.globalAdmin) {
      const results = await f.getDocs(f.collection(db, "restaurants"));
      results.docs.forEach((d) => docMap.set(d.id, d));
    } else if (profile.isMultiOwner) {
      const [byOwnerUid, byOwnerId] = await Promise.all([
        f.getDocs(f.query(f.collection(db, "restaurants"), f.where("ownerUid", "==", profile.uid))).catch(() => ({
          docs: [],
        })),
        f.getDocs(f.query(f.collection(db, "restaurants"), f.where("ownerId", "==", profile.uid))).catch(() => ({
          docs: [],
        })),
      ]);
      [...byOwnerUid.docs, ...byOwnerId.docs].forEach((d) => docMap.set(d.id, d));
      for (const rId of [...new Set([profile.restaurantId, ...(profile.restaurantIds || [])].filter(Boolean))]) {
        if (!docMap.has(rId)) {
          const d = await f.getDoc(f.doc(db, OrderRepositoryPaths.restaurant(rId))).catch(() => null);
          if (d?.exists()) docMap.set(d.id, d);
        }
      }
    } else {
      for (const rId of [...new Set([profile.restaurantId, ...(profile.restaurantIds || [])].filter(Boolean))]) {
        const d = await f.getDoc(f.doc(db, OrderRepositoryPaths.restaurant(rId))).catch(() => null);
        if (d?.exists()) docMap.set(d.id, d);
      }
    }

    return [...docMap.values()]
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          name: d.restaurantName || d.name || d.restaurantProfile?.restaurantName || "Restaurant",
          owner: d.ownerName || "",
          status: String(d.status || "Active").toUpperCase(),
          createdAt: millis(d.createdAt || d.timestamp),
          raw: d,
        };
      })
      .filter((r) => !["DISABLED", "DELETED", "SUSPENDED"].includes(r.status));
  }

  static watchRestaurantData(
    rid,
    { onSettings, onActiveRoot, onActiveGroup, onCompleted, onCustomers, onLogs },
    onError,
  ) {
    const f = firestoreSDK;
    const base = OrderRepositoryPaths.restaurant(rid);
    const unsubs = [
      f.onSnapshot(
        f.doc(db, base),
        (snap) => {
          if (snap.exists()) onSettings(settingsFromSource(snap.data()), snap.data());
        },
        onError,
      ),
      f.onSnapshot(
        f.query(f.collectionGroup(db, "active_orders"), f.where("restaurantId", "==", rid)),
        (snap) => {
          const items = snap.docs
            .filter((d) => d.ref.path.startsWith(base + "/"))
            .map((d) => OrderModel.fromFirestore(d));
          onActiveGroup(items);
        },
        () => { },
      ),
      f.onSnapshot(
        f.collection(db, `${base}/active_orders`),
        (snap) => onActiveRoot(snap.docs.map((d) => OrderModel.fromFirestore(d))),
        () => { },
      ),
      f.onSnapshot(
        f.collection(db, `${base}/completed_orders`),
        (snap) => onCompleted(snap.docs.map((d) => OrderModel.fromFirestore(d))),
        onError,
      ),
      f.onSnapshot(
        f.collection(db, `${base}/customers`),
        (snap) =>
          onCustomers(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                name: d.customerName || d.fullName || d.name || "",
                phone: d.customerMobile || d.mobile || d.phone || "",
                visits: num(d.visitCount ?? d.totalVisits),
                totalSpent: num(d.totalSpent ?? d.spent),
              };
            }),
          ),
        onError,
      ),
      f.onSnapshot(
        f.collection(db, `${base}/logs`),
        (snap) =>
          onLogs(
            snap.docs
              .map((docSnap) => {
                const d = docSnap.data();
                return {
                  id: docSnap.id,
                  message: d.message || d.action || "",
                  actor: d.actor || d.user || "Staff",
                  createdAt: millis(d.createdAt || d.timestamp),
                  restaurantId: rid,
                };
              })
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, 200),
          ),
        () => { },
      ),
    ];

    return () => unsubs.forEach((stop) => stop());
  }

  static watchTableOrders(tableCloudPath, onUpdate) {
    const f = firestoreSDK;
    return f.onSnapshot(
      f.collection(db, `${tableCloudPath}/active_orders`),
      (snap) => onUpdate(snap.docs.map((d) => OrderModel.fromFirestore(d))),
      () => { },
    );
  }

  static listenToActiveOrders(restaurantId, floorId, tableId, callback) {
    const ordersRef = firestoreSDK.collection(
      db,
      `restaurants/${segment(restaurantId)}/res_floors/${segment(floorId)}/floor_tables/${segment(tableId)}/active_orders`,
    );
    return firestoreSDK.onSnapshot(ordersRef, (snap) => {
      callback(snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
    });
  }

  static async fetchAllOrders(rid, tableCloudPaths = []) {
    const f = firestoreSDK;
    const base = OrderRepositoryPaths.restaurant(rid);
    const [groupSnap, rootSnap, completedSnap] = await Promise.all([
      f.getDocs(f.query(f.collectionGroup(db, "active_orders"), f.where("restaurantId", "==", rid))).catch(() => ({
        docs: [],
      })),
      f.getDocs(f.collection(db, `${base}/active_orders`)).catch(() => ({ docs: [] })),
      f.getDocs(f.collection(db, `${base}/completed_orders`)).catch(() => ({ docs: [] })),
    ]);
    const tableSnaps = await Promise.all(
      tableCloudPaths.map((p) => f.getDocs(f.collection(db, `${p}/active_orders`)).catch(() => ({ docs: [] }))),
    );
    const allActive = [...rootSnap.docs, ...tableSnaps.flatMap((s) => s.docs), ...groupSnap.docs].filter((d) =>
      d.ref.path.startsWith(base + "/"),
    );
    return [
      ...new Map(
        [...allActive, ...completedSnap.docs].map((d) => OrderModel.fromFirestore(d)).map((o) => [o.id, o]),
      ).values(),
    ].sort((a, b) => b.createdAt - a.createdAt);
  }

  static callSubmitOrder(payload) {
    return callFunction("submitRestaurantOrder", payload);
  }

  static callUpdateKitchenOrder(payload) {
    return callFunction("updateKitchenOrder", payload);
  }

  static async callSettleOrder(payload) {
    try {
      Logger.info("Billing", "Calling settleOrderPayment Cloud Function", payload);
      const result = await callFunction("settleOrderPayment", payload);
      Logger.success("Billing", "Order settled successfully via Cloud Function", result);
      return result;
    } catch (err) {
      if (err?.code !== "functions/not-found" && !String(err?.message || "").includes("not-found")) {
        throw err;
      }
      return callFunction("settleRestaurantOrder", payload);
    }
  }

  static async submitOrderTransaction({ rid, draft, table, existing, enrichedItems, session, settings }) {
    const f = firestoreSDK;
    const collectionPath = table ? `${table.cloudPath}/active_orders` : OrderRepositoryPaths.counter(rid);
    const ref = existing ? f.doc(db, existing.cloudPath) : f.doc(f.collection(db, collectionPath));
    const orderId = existing?.id || "ORD-" + Math.floor(1000 + Math.random() * 9000);
    const tableRef = table ? f.doc(db, table.cloudPath) : null;

    await f.runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      const tableDoc = tableRef ? await tx.get(tableRef) : null;
      if (
        existing &&
        (!current.exists() || ["PAID", "COMPLETED", "REJECTED", "CANCELLED"].includes(current.data().orderStatus))
      ) {
        throw new Error("Order can no longer accept items");
      }
      if (tableRef && !tableDoc.exists()) throw new Error("Table no longer exists");
      if (tableDoc && tableDoc.data().status === "OCCUPIED" && !existing) {
        throw new Error("This table already has an active order. Use Add Items.");
      }
      if (tableDoc && tableDoc.data().status === "BILLING") throw new Error("This table is being billed");

      for (const line of enrichedItems) {
        const food = await tx.get(f.doc(db, line.menuCloudPath));
        if (!food.exists() || food.data().isActive === false || String(food.data().status || "Active").toLowerCase() !== "active") {
          throw new Error("Menu availability changed");
        }
        const source = food.data();
        const variant = (source.variants || []).find((v) => (v.variantName ?? v.name) === line.variant);
        let amount = variant ? num(variant.price) : num(source.price);
        for (const selected of line.addons || []) {
          const addonDoc = await tx.get(f.doc(db, `${line.menuCloudPath}/addons/${segment(selected.id)}`));
          if (!addonDoc.exists()) throw new Error("Add-on no longer available");
          amount += num(addonDoc.data().price);
        }
        if (Math.abs(amount - line.price) > 0.001) throw new Error("Menu prices changed. Re-add the item.");
      }

      const prior = current.exists() ? OrderModel.fromFirestore(current).items : [];
      const cleanItems = enrichedItems.map(({ menuCloudPath: _m, ...rest }) => rest);
      const combined = [...prior, ...cleanItems];
      const totals = OrderModel.calculateTotals({ ...draft, items: combined, discount: existing?.discount || 0 }, settings);
      const payload = {
        orderId,
        tableId: table?.id || existing?.tableId || "",
        floorId: table?.floorId || existing?.floorId || "",
        tableName: table?.name || (OrderModel.isDelivery(draft.orderType) ? "Delivery" : "Takeaway"),
        tableLabel: table?.name || (OrderModel.isDelivery(draft.orderType) ? "Delivery" : "Takeaway"),
        customerName: draft.customerName || "",
        customerMobile: draft.customerPhone || "",
        orderType: OrderModel.typeCode(draft.orderType) || "DINE_IN",
        items: OrderModel.toItemsPayload(combined),
        specialNotes: draft.note || "",
        note: draft.note || "",
        subtotal: Number(totals.subtotal),
        gst: Number(totals.tax),
        tax: Number(totals.tax),
        serviceChargeAmount: Number(totals.serviceCharge),
        discountAmount: Number(totals.discount),
        grandTotal: Number(totals.grandTotal),
        orderStatus: "PENDING",
        paymentMethod: "",
        restaurantId: rid,
        waiterId: session.uid || session.staffDocId || "",
        waiterName: session.name || "Staff",
        orderedBy: session.name || "Staff",
        orderSource: session.role === "Cashier" ? "CASHIER" : "WAITER",
        timestamp: current.data()?.timestamp || new Date().toISOString(),
        createdAt: current.data()?.createdAt || f.serverTimestamp(),
        updatedAt: f.serverTimestamp(),
        orderDocPath: ref.path,
      };
      tx.set(ref, payload, { merge: true });
      if (tableRef) {
        tx.update(tableRef, {
          status: "OCCUPIED",
          currentBillAmount: String(totals.grandTotal),
          customerName: draft.customerName || "",
        });
      }
    });
    return orderId;
  }

  static async transitionOrderTransaction({ rid, order, nextStatus, reason = "", siblingPath }) {
    const f = firestoreSDK;
    const ref = f.doc(db, order.cloudPath);
    let appliedUpdates = null;

    await f.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error("Order no longer active");
      const d = snap.data();
      const current = String(d.orderStatus || "PENDING").toUpperCase();
      const next = nextStatus === "NEW" ? "PENDING" : nextStatus;
      const allowed = {
        PENDING: ["PREPARING", "REJECTED", "CANCELLED"],
        PREPARING: ["READY", "REJECTED"],
        READY: ["SERVED", "BILLING"],
        SERVED: ["BILLING"],
      };
      if (!allowed[current]?.includes(next)) throw new Error("Invalid or stale order transition");
      if (next === "REJECTED" && !reason.trim()) throw new Error("A rejection reason is required");
      let items = (d.items || []).map((i) => ({ ...i }));
      if (next === "PREPARING") {
        items = items.map((i) => (i.itemStatus === "PENDING" ? { ...i, itemStatus: "PREPARING", orderedQuantity: i.quantity } : i));
      }
      if (next === "READY") {
        items = items.map((i) => (i.itemStatus === "PREPARING" ? { ...i, itemStatus: "READY", readyQuantity: i.quantity } : i));
      }
      if (next === "SERVED") {
        items = items.map((i) => (i.itemStatus === "REJECTED" ? i : { ...i, itemStatus: "SERVED", readyQuantity: i.quantity }));
      }
      const updates = { orderStatus: next, items, updatedAt: f.serverTimestamp() };
      if (reason) updates.rejectionReason = reason;
      appliedUpdates = updates;
      tx.update(ref, updates);
      if (next === "BILLING" && order.floorId && order.tableId) {
        tx.update(f.doc(db, TableRepository.tablePath(rid, order.floorId, order.tableId)), { status: "BILLING" });
      }
    });

    if (siblingPath && appliedUpdates) {
      await f.updateDoc(f.doc(db, siblingPath), appliedUpdates).catch(() => { });
    }
  }

  static async updateItemProgressTransaction({ order, lineId, nextStatus, reason = "", settings, siblingPath }) {
    const f = firestoreSDK;
    const ref = f.doc(db, order.cloudPath);
    let updates = null;

    await f.runTransaction(db, async (tx) => {
      const docSnap = await tx.get(ref);
      if (!docSnap.exists()) throw new Error("Order no longer active");
      const d = docSnap.data();
      const mapped = OrderModel.fromFirestore(docSnap);
      const index = mapped.items.findIndex((i) => i.id === lineId);
      if (index < 0) throw new Error("Item no longer exists");
      const items = (d.items || []).map((i) => ({ ...i }));
      const item = items[index];
      const current = item.itemStatus || "PENDING";
      const allowed = { PENDING: ["PREPARING", "REJECTED"], PREPARING: ["READY", "REJECTED"], READY: ["SERVED"] };
      if (!allowed[current]?.includes(nextStatus)) throw new Error("Item status changed");
      if (nextStatus === "REJECTED" && !reason.trim()) throw new Error("Rejection reason is required");
      item.itemStatus = nextStatus;
      if (nextStatus === "PREPARING") item.orderedQuantity = item.quantity;
      if (nextStatus === "READY" || nextStatus === "SERVED") item.readyQuantity = item.quantity;
      if (reason) item.rejectionReason = reason;
      const active = items.filter((i) => i.itemStatus !== "REJECTED");
      let status = active.some((i) => i.itemStatus === "PENDING")
        ? "PENDING"
        : active.some((i) => i.itemStatus === "PREPARING")
          ? "PREPARING"
          : active.every((i) => i.itemStatus === "SERVED")
            ? "SERVED"
            : "READY";
      if (!active.length) status = "REJECTED";
      const normalized = mapped.items.filter((_, n) => items[n].itemStatus !== "REJECTED");
      const totals = OrderModel.calculateTotals({ ...mapped, items: normalized }, settings);
      updates = {
        items,
        orderStatus: status,
        subtotal: totals.subtotal,
        gst: totals.tax,
        tax: totals.tax,
        serviceChargeAmount: totals.serviceCharge,
        grandTotal: totals.grandTotal,
        updatedAt: f.serverTimestamp(),
        ...(reason ? { rejectionReason: reason } : {}),
      };
      tx.update(ref, updates);
    });

    if (siblingPath && updates) await f.updateDoc(f.doc(db, siblingPath), updates).catch(() => { });
  }

  static async adjustBillTransaction({ order, discount, waiveService, settings, siblingPath }) {
    const f = firestoreSDK;
    const ref = f.doc(db, order.cloudPath);
    let updates = null;

    await f.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists() || ["PAID", "COMPLETED"].includes(snap.data().orderStatus)) {
        throw new Error("Bill is already settled");
      }
      const source = OrderModel.fromFirestore(snap);
      const base = OrderModel.calculateTotals({ ...source, discount: 0, waiveService }, settings);
      if (!Number.isFinite(discount) || discount < 0 || discount > base.subtotal) {
        throw new Error("Invalid discount");
      }
      const totals = OrderModel.calculateTotals({ ...source, discount, waiveService }, settings);
      updates = {
        discountAmount: discount,
        waiveService,
        subtotal: totals.subtotal,
        gst: totals.tax,
        tax: totals.tax,
        serviceChargeAmount: totals.serviceCharge,
        grandTotal: totals.grandTotal,
        updatedAt: f.serverTimestamp(),
      };
      tx.update(ref, updates);
    });

    if (siblingPath && updates) await f.updateDoc(f.doc(db, siblingPath), updates).catch(() => { });
  }

  static async settleOrderTransaction({ rid, order, method, received, settings, billingDay, siblingPath }) {
    const f = firestoreSDK;
    const ref = f.doc(db, order.cloudPath);
    const completedRef = f.doc(db, OrderRepositoryPaths.completed(rid, order.id));

    await f.runTransaction(db, async (tx) => {
      const active = await tx.get(ref);
      const history = await tx.get(completedRef);
      if (!active.exists() || history.exists()) throw new Error("Bill was already settled");
      const d = active.data();
      if (["REJECTED", "CANCELLED"].includes(d.orderStatus)) throw new Error("Rejected orders cannot be settled");
      if (order.orderType === "Dine In" && !["SERVED", "BILLING"].includes(d.orderStatus)) {
        throw new Error("Serve the dine-in order or request its bill first");
      }
      if (order.orderType !== "Dine In" && !["READY", "SERVED", "BILLING"].includes(d.orderStatus)) {
        throw new Error("Prepare the counter order before recording settlement");
      }
      const model = OrderModel.fromFirestore(active);
      const totals = OrderModel.calculateTotals({ ...model, waiveService: !!d.waiveService }, settings);
      if (method === "Cash" && (!Number.isFinite(received) || received < totals.grandTotal)) {
        throw new Error("Received amount must cover the bill");
      }
      const tableRef = order.floorId && order.tableId ? f.doc(db, TableRepository.tablePath(rid, order.floorId, order.tableId)) : null;
      if (tableRef) await tx.get(tableRef);
      const payload = {
        ...d,
        orderStatus: "PAID",
        paidAt: f.serverTimestamp(),
        completedAt: f.serverTimestamp(),
        updatedAt: f.serverTimestamp(),
        paymentMethod: method,
        subtotal: totals.subtotal,
        gst: totals.tax,
        tax: totals.tax,
        serviceChargeAmount: totals.serviceCharge,
        discountAmount: totals.discount,
        grandTotal: totals.grandTotal,
        receivedAmount: method === "Cash" ? received : totals.grandTotal,
        changeAmount: method === "Cash" ? Math.round((received - totals.grandTotal) * 100) / 100 : 0,
        billingDate: billingDay,
        billingMonth: billingDay.slice(0, 7),
        receiptSettings: JSON.parse(JSON.stringify(settings)),
      };
      tx.set(completedRef, payload);
      tx.delete(ref);
      if (tableRef) tx.update(tableRef, { status: "FREE", customerName: "", currentBillAmount: "" });
      if (order.customerPhone) {
        const customerRef = f.doc(db, `${OrderRepositoryPaths.restaurant(rid)}/customers/${segment(order.customerPhone)}`);
        tx.set(
          customerRef,
          {
            customerId: order.customerPhone,
            customerName: order.customerName,
            customerMobile: order.customerPhone,
            lastVisit: f.serverTimestamp(),
            visitCount: f.increment(1),
            totalSpent: f.increment(totals.grandTotal),
          },
          { merge: true },
        );
      }
    });

    if (siblingPath) await f.deleteDoc(f.doc(db, siblingPath)).catch(() => { });
  }

  static async markCounterPickup(orderCloudPath) {
    const f = firestoreSDK;
    const ref = f.doc(db, orderCloudPath);
    await f.runTransaction(db, async (tx) => {
      const d = await tx.get(ref);
      if (!d.exists() || d.data().orderStatus !== "PAID") throw new Error("Pickup was already recorded");
      tx.update(ref, { orderStatus: "COMPLETED", updatedAt: f.serverTimestamp() });
    });
  }

  static async saveSettings(rid, payload) {
    const f = firestoreSDK;
    await f.setDoc(f.doc(db, OrderRepositoryPaths.restaurant(rid)), payload, { merge: true });
  }

  static async updateOpenStatus(rid, nextStatus) {
    const f = firestoreSDK;
    await f.setDoc(
      f.doc(db, OrderRepositoryPaths.restaurant(rid)),
      { status: nextStatus, isOpen: nextStatus === "OPEN", updatedAt: f.serverTimestamp() },
      { merge: true },
    );
  }
}
