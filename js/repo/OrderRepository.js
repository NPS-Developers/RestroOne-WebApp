/**
 * Order, Restaurant Settings, Customers & Activity Logs Repository
 * (`restaurants/{restaurantId}`, `active_orders`, `completed_orders`, `customers`, `logs`)
 * Pure Firestore & Cloud Functions layer — ZERO DOM, window, or UI code.
 */
import { db, firestoreSDK, callFunction } from "../config/firebase.js";
import { OrderModel } from "../models/OrderModel.js";
import { DataCompressor } from "../utils/Compressor.js";
import { Logger } from "../utils/Logger.js";
import { SessionCache } from "../utils/SessionCache.js";
import { TableRepository } from "./TableRepository.js";

const lastSavedSettingsHash = new Map();

const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

function inferLogCategory(d = {}) {
  const raw = String(d.category || d.eventCategory || d.type || "").trim().toUpperCase();
  if (["BILLING", "ORDERS", "STAFF", "SECURITY", "SYSTEM"].includes(raw)) return raw;
  const text = `${d.action || ""} ${d.eventType || ""} ${d.message || d.description || ""}`.toLowerCase();
  if (/pin|security|login|auth|override|suspend|restore/.test(text)) return "SECURITY";
  if (/bill|settle|payment|upi|cash|card|discount|service charge|subscription|pass/.test(text)) return "BILLING";
  if (/staff|roster|role|permission|employee/.test(text)) return "STAFF";
  if (/order|kot|void|reject|kitchen|table|served|cancel/.test(text)) return "ORDERS";
  return "SYSTEM";
}

function mapLogDoc(docSnap, fallbackRid = "") {
  const d = docSnap.data() || {};
  return {
    id: docSnap.id,
    message: d.message || d.description || d.action || "Workspace event",
    action: d.action || d.eventType || "",
    category: inferLogCategory(d),
    actor: d.actor || d.actorName || d.user || "Staff",
    actorRole: d.actorRole || d.role || "",
    metadata: typeof d.metadata === "string" ? d.metadata : d.metadata ? JSON.stringify(d.metadata) : d.details || "",
    createdAt: millis(d.createdAt || d.timestamp),
    restaurantId: d.restaurantId || fallbackRid,
    source: d.restaurantId ? "branch" : "audit",
  };
}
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
  const ops = d.operatingDetails || {};
  const billingRules = d.billingRules || {};
  const qr = d.qrSettings || {};
  const kitchen = d.kitchenSettings || {};
  const upi = d.upiSettings || {};
  return {
    restaurantName: d.restaurantName || d.name || profile.restaurantName || "Restaurant",
    displayName: d.displayName || profile.displayName || d.restaurantName || "Restaurant",
    businessType: profile.businessType || d.businessType || "Restaurant",
    ownerName: owner.ownerFullName || d.ownerName || "",
    ownerEmail: owner.ownerEmail || d.ownerEmail || "",
    ownerMobile: owner.ownerMobile || d.ownerMobile || "",
    phone: address.contactNumber || profile.contactPhone || d.contactPhone || d.phone || d.ownerPhone || "",
    whatsappNumber: address.whatsappNumber || d.whatsappNumber || "",
    address:
      address.address ||
      d.address ||
      [address.addressLine1, address.city, address.state, address.pincode].filter(Boolean).join(", "),
    currency: "INR",
    gstin: tax.gstNumber || d.gstNumber || "",
    panNumber: tax.panNumber || d.panNumber || "",
    fssai: tax.fssaiNumber || d.fssaiNumber || "",
    fssaiExpiryDate: tax.fssaiExpiryDate || d.fssaiExpiryDate || "",
    taxLabel: tax.taxLabel || "GST",
    taxEnabled: tax.chargeTaxOnBills ?? d.chargeTaxOnBills ?? d.taxEnabled ?? false,
    taxRate: num(tax.defaultTaxRate ?? d.defaultTaxRate ?? d.taxRate ?? 5),
    inclusiveTax: tax.priceIncludesTax ?? d.priceIncludesTax ?? d.taxInclusive ?? false,
    serviceEnabled: service.enabled ?? d.serviceChargeEnabled ?? false,
    serviceRate: num(service.percent ?? d.serviceChargePercent ?? 5),
    serviceLabel: service.label || d.serviceChargeLabel || "Service Charge",
    serviceTax: service.applyTax ?? d.serviceChargeApplyTax ?? false,
    dineInOnly: service.dineInOnly ?? d.serviceChargeDineInOnly ?? false,
    receiptPrefix: bill.invoicePrefix || d.invoicePrefix || "INV-",
    startingInvoiceNumber: num(bill.startingInvoiceNumber ?? d.startingInvoiceNumber ?? 1) || 1,
    kotPrefix: bill.kotPrefix || "KOT-",
    receiptHeader: bill.receiptHeader || "",
    receiptFooter: bill.customFooterMessage || d.receiptFooter || "Thank You Visit Again",
    paperSize: bill.paperSize || d.paperSize || "80mm",
    printerName: bill.printerName || "Main Counter Printer",
    printerConnection: bill.printerConnection || "Browser Print",
    printerIp: bill.printerIp || "",
    printerPort: num(bill.printerPort ?? 9100) || 9100,
    printerFontSize: bill.printerFontSize || "Normal",
    billCopies: Math.min(5, Math.max(1, num(bill.billCopies ?? 1) || 1)),
    kotCopies: Math.min(5, Math.max(1, num(bill.kotCopies ?? 1) || 1)),
    autoPrintBill: bill.autoPrintBill ?? false,
    autoPrintKot: bill.autoPrintKot ?? false,
    autoCutPaper: bill.autoCutPaper ?? true,
    openCashDrawer: bill.openCashDrawer ?? false,
    showWaiterName: bill.showWaiterName ?? true,
    logoUrl: profile.restaurantLogoUri || bill.restaurantLogoUri || d.restaurantLogoUri || d.logoUrl || "",
    showLogo: bill.showLogoOnReceipts ?? true,
    showGstinOnReceipt: bill.showGstinOnReceipt ?? true,
    showFssaiOnReceipt: bill.showFssaiOnReceipt ?? bill.showGstinOnReceipt ?? true,
    showCustomer: bill.showCustomerInfo ?? true,
    showUpiQrOnReceipt: bill.showUpiQrOnReceipt ?? true,
    showItemNotesOnKot: bill.showItemNotesOnKot ?? true,
    billTemplate: bill.billTemplate || "Classic Thermal",
    billFontFamily: bill.billFontFamily || "Monospace (Thermal)",
    billHeaderAlign: bill.billHeaderAlign || "Center",
    billDividerStyle: bill.billDividerStyle || "Dashed",
    billLogoSize: bill.billLogoSize || "Medium",
    billTitle: bill.billTitle || "TAX INVOICE",
    billSubHeader: bill.billSubHeader || "",
    billSocialHandle: bill.billSocialHandle || "",
    billTerms: bill.billTerms || "",
    billAccentColor: bill.billAccentColor || "#ad5c2e",
    showTaxBreakup: bill.showTaxBreakup ?? true,
    showRateColumn: bill.showRateColumn ?? true,
    showBillItemNotes: bill.showBillItemNotes ?? false,
    showPoweredBy: bill.showPoweredBy ?? true,
    upiId: upi.upiId || d.upiId || "",
    upiQrUrl: upi.upiQrUrl || d.upiQrUrl || "",
    upiPayeeName: upi.payeeName || d.restaurantName || "",
    fssaiDocUrl: tax.fssaiDocUrl || d.fssaiDocUrl || "",
    gstDocUrl: tax.gstDocUrl || d.gstDocUrl || "",
    managerPin: String(billingRules.managerPin ?? d.managerPin ?? ""),
    acceptedMethods: Array.isArray(upi.acceptedMethods) && upi.acceptedMethods.length
      ? upi.acceptedMethods
      : ["Cash", "UPI", "Card", "Wallet"],
    openingTime: ops.openingTime || d.openingTime || "09:00",
    closingTime: ops.closingTime || d.closingTime || "23:00",
    openDays: ops.openDays || d.openDays || "7 / 7",
    roundOffTotal: Boolean(billingRules.roundOffTotal),
    maxDiscountPercent: Math.min(100, Math.max(0, num(billingRules.maxDiscountPercent ?? 100))),
    defaultOrderType: billingRules.defaultOrderType || "Dine In",
    qrOrderingEnabled: qr.enabled ?? true,
    qrRequireGuestInfo: qr.requireGuestInfo ?? true,
    qrPrepMinutes: num(qr.prepMinutes ?? 20) || 20,
    qrWelcomeNote: qr.welcomeNote || "",
    kotAlertMinutes: num(kitchen.kotAlertMinutes ?? 15) || 15,
    isOpen:
      typeof d.isOpen === "boolean"
        ? d.isOpen
        : String(d.status || "OPEN").toUpperCase() !== "CLOSED",
    operationalStatus: String(d.status || (d.isOpen === false ? "CLOSED" : "OPEN")).toUpperCase(),
  };
}

export class OrderRepository {
  static async fetchAuthorizedRestaurants(profile, { forceRefresh = false } = {}) {
    if (!forceRefresh && profile?.uid) {
      const cachedList = SessionCache.getAuthorizedRestaurants(profile.uid);
      if (Array.isArray(cachedList) && cachedList.length) {
        console.log("⚡ [WEB-DEBUG] Fast-Load: Serving details from 5-min session cache (0 Firestore reads)");
        Logger.debug("OrderRepo", "Returning authorized restaurants from 5-min sessionStorage cache (0 Firestore reads)", {
          uid: profile.uid,
          count: cachedList.length,
        });
        return cachedList;
      }
    }

    console.debug("🌐 [WEB-DEBUG] Fetching fresh data from Firestore...", { scope: "authorizedRestaurants", uid: profile?.uid });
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
      const restaurantIds = [...new Set([profile.restaurantId, ...(profile.restaurantIds || [])].filter(Boolean))];
      const readFast = async (rId) => {
        const ref = f.doc(db, OrderRepositoryPaths.restaurant(rId));
        if (f.getDocFromCache) {
          const cached = await f.getDocFromCache(ref).catch(() => null);
          if (cached?.exists()) return cached;
        }
        return f.getDoc(ref).catch(() => null);
      };
      const docs = await Promise.all(restaurantIds.map(readFast));
      docs.filter((d) => d?.exists()).forEach((d) => docMap.set(d.id, d));
    }

    const list = [...docMap.values()]
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          name: d.restaurantName || d.name || d.restaurantProfile?.restaurantName || "Restaurant",
          owner: d.ownerProfile?.ownerFullName || d.ownerName || "",
          status: String(d.status || "Active").toUpperCase(),
          createdAt: millis(d.createdAt || d.timestamp),
          raw: d,
        };
      })
      .filter((r) => !["DISABLED", "DELETED", "SUSPENDED"].includes(r.status));

    if (profile?.uid && list.length) {
      SessionCache.setAuthorizedRestaurants(profile.uid, list);
      for (const r of list) {
        if (r.raw) SessionCache.setRestaurant(r.id, r.raw);
      }
    }
    return list;
  }

  static async fetchRestaurantSettings(rid, { forceRefresh = false } = {}) {
    if (!forceRefresh) {
      const cachedRaw = SessionCache.getRestaurant(rid);
      if (cachedRaw) {
        console.log("⚡ [WEB-DEBUG] Fast-Load: Serving details from 5-min session cache (0 Firestore reads)");
        Logger.debug("OrderRepo", "Returning restaurant settings from 5-min sessionStorage cache (0 Firestore reads)", { rid });
        return { raw: cachedRaw, settings: settingsFromSource(cachedRaw), fromCache: true };
      }
    }
    const f = firestoreSDK;
    console.debug("🌐 [WEB-DEBUG] Fetching fresh data from Firestore...", { scope: "restaurantSettings", rid, forceRefresh });
    Logger.debug("OrderRepo", "Fetching restaurant settings from Firestore", { rid, forceRefresh });
    const snap = await f.getDoc(f.doc(db, OrderRepositoryPaths.restaurant(rid)));
    if (!snap.exists()) return null;
    const raw = snap.data();
    SessionCache.setRestaurant(rid, raw);
    Logger.info("OrderRepo", "Loaded & cached restaurant settings from Firestore", { rid });
    return { raw, settings: settingsFromSource(raw), fromCache: false };
  }

  static watchRestaurantData(
    rid,
    { onSettings, onActiveRoot, onCompleted, onCustomers, onLogs, onNotifications },
    onError,
  ) {
    const f = firestoreSDK;
    const base = OrderRepositoryPaths.restaurant(rid);
    const wrapErr = (label) => (err) => {
      if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
        Logger.warn("OrderRepo", `Listener ${label} stopped gracefully (${err.code})`, { rid });
        return;
      }
      if (onError) onError(err, label);
    };
    const unsubs = [];
    if (onSettings) {
      unsubs.push(
        f.onSnapshot(
          f.doc(db, base),
          (snap) => {
            if (snap.exists()) {
              const raw = snap.data();
              SessionCache.setRestaurant(rid, raw);
              onSettings(settingsFromSource(raw), raw);
            }
          },
          wrapErr("restaurant_settings"),
        ),
      );
    }

    if (onActiveRoot) {
      unsubs.push(
        f.onSnapshot(
          f.collection(db, `${base}/active_orders`),
          (snap) => onActiveRoot(snap.docs.map((d) => OrderModel.fromFirestore(d))),
          wrapErr("active_orders"),
        ),
      );
    }

    if (onCompleted) {
      unsubs.push(f.onSnapshot(
        f.query(f.collection(db, `${base}/completed_orders`), f.orderBy("completedAt", "desc"), f.limit(40)),
        (snap) => onCompleted(snap.docs.map((d) => OrderModel.fromFirestore(d))),
        wrapErr("completed_orders"),
      ));
    }

    if (onCustomers) {
      unsubs.push(f.onSnapshot(
        f.query(f.collection(db, `${base}/customers`), f.limit(100)),
        (snap) =>
          onCustomers(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                name: d.customerName || d.fullName || d.name || "Guest",
                phone: d.customerMobile || d.customerPhone || d.mobile || d.phone || "",
                visits: num(d.visitCount ?? d.visits ?? d.totalVisits),
                totalSpent: num(d.totalSpent ?? d.lifetimeSpend ?? d.spent),
                lastVisit: millis(d.lastVisit || d.lastVisitAt || d.updatedAt),
              };
            }),
          ),
        wrapErr("customers"),
      ));
    }

    if (onNotifications) {
      unsubs.push(f.onSnapshot(
        f.query(f.collection(db, `${base}/notifications`), f.orderBy("createdAt", "desc"), f.limit(50)),
        (snap) =>
          onNotifications(
            snap.docs
              .map((docSnap) => {
                const d = docSnap.data();
                return {
                  id: docSnap.id,
                  title: d.title || "Notification",
                  message: d.message || "",
                  type: d.type || "system",
                  tableId: d.tableId || "",
                  tableName: d.tableName || "",
                  orderId: d.orderId || "",
                  orderDocPath: d.orderDocPath || "",
                  targetRole: d.targetRole || "",
                  isRead: d.isRead === true,
                  createdAt: millis(d.createdAt || d.timestamp),
                };
              })
              .sort((a, b) => b.createdAt - a.createdAt),
          ),
        wrapErr("notifications"),
      ));
    }

    if (onLogs) {
      unsubs.push(f.onSnapshot(
        f.query(f.collection(db, `${base}/logs`), f.orderBy("createdAt", "desc"), f.limit(100)),
        (snap) =>
          onLogs(
            snap.docs
              .map((docSnap) => mapLogDoc(docSnap, rid))
              .sort((a, b) => b.createdAt - a.createdAt),
          ),
        wrapErr("logs"),
      ));
    }

    return () => unsubs.forEach((stop) => stop());
  }

  static watchTableOrders(tableCloudPath, onUpdate, onError) {
    const f = firestoreSDK;
    return f.onSnapshot(
      f.collection(db, `${tableCloudPath}/active_orders`),
      (snap) => onUpdate(snap.docs.map((d) => OrderModel.fromFirestore(d))),
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("OrderRepo", `Table orders listener stopped gracefully (${err.code})`, { tableCloudPath });
          return;
        }
        if (onError) onError(err);
      },
    );
  }

  static listenToActiveOrders(restaurantId, floorId, tableId, callback, onError) {
    const ordersRef = firestoreSDK.collection(
      db,
      `restaurants/${segment(restaurantId)}/res_floors/${segment(floorId)}/floor_tables/${segment(tableId)}/active_orders`,
    );
    return firestoreSDK.onSnapshot(
      ordersRef,
      (snap) => {
        callback(snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() })));
      },
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("OrderRepo", `Active orders listener stopped gracefully (${err.code})`, { restaurantId, tableId });
          return;
        }
        if (onError) onError(err);
      },
    );
  }

  static async fetchPlatformAuditLogs(maxCount = 100) {
    const f = firestoreSDK;
    try {
      const snap = await f.getDocs(
        f.query(f.collection(db, "audit_logs"), f.orderBy("createdAt", "desc"), f.limit(maxCount)),
      );
      return snap.docs.map((docSnap) => mapLogDoc(docSnap, ""));
    } catch {
      return [];
    }
  }

  static async fetchCustomers(rid, maxCount = 100) {
    const f = firestoreSDK;
    const base = OrderRepositoryPaths.restaurant(rid);
    const snap = await f.getDocs(f.query(f.collection(db, `${base}/customers`), f.limit(maxCount)));
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        name: d.customerName || d.fullName || d.name || "Guest",
        phone: d.customerMobile || d.customerPhone || d.mobile || d.phone || "",
        visits: num(d.visitCount ?? d.visits ?? d.totalVisits),
        totalSpent: num(d.totalSpent ?? d.lifetimeSpend ?? d.spent),
        lastVisit: millis(d.lastVisit || d.lastVisitAt || d.updatedAt),
      };
    });
  }

  static async fetchAllOrders(rid, _tableCloudPaths = [], fallbackOrders = []) {
    const f = firestoreSDK;
    const base = OrderRepositoryPaths.restaurant(rid);
    const safeGetDocs = (colQuery, label) =>
      f.getDocs(colQuery).catch((err) => {
        if (err?.code === "permission-denied") {
          Logger.warn("OrderRepo", `Skipped unpermitted ${label} refresh`, colQuery?.path || "");
          return { docs: [], denied: true };
        }
        throw err;
      });
    const [rootSnap, groupSnap, completedSnap] = await Promise.all([
      safeGetDocs(f.collection(db, `${base}/active_orders`), "active_orders"),
      safeGetDocs(f.query(f.collectionGroup(db, "active_orders"), f.where("restaurantId", "==", rid)), "active_orders_group"),
      safeGetDocs(f.query(f.collection(db, `${base}/completed_orders`), f.orderBy("completedAt", "desc"), f.limit(100)), "completed_orders"),
    ]);
    const allActive = [...rootSnap.docs, ...groupSnap.docs].filter((d) =>
      d.ref.path.startsWith(base + "/"),
    );
    const settledDocs = completedSnap.denied
      ? (fallbackOrders || []).filter((o) => o.paid || ["PAID", "COMPLETED"].includes(o.sourceStatus))
      : completedSnap.docs.map((d) => OrderModel.fromFirestore(d));
    return [
      ...new Map(
        [...allActive.map((d) => OrderModel.fromFirestore(d)), ...settledDocs].map((o) => [o.id, o]),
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
    Logger.info("Billing", "Calling settleRestaurantOrder Cloud Function", payload);
    const result = await callFunction("settleRestaurantOrder", payload);
    Logger.success("Billing", "Bill settled successfully via Cloud Function", result);
    return result;
  }

  static async callGrantSetupBonusDays(restaurantId) {
    Logger.info("Subscription", "Calling grantSetupBonusDays Cloud Function", { restaurantId });
    const result = await callFunction("grantSetupBonusDays", { restaurantId });
    Logger.success("Subscription", "grantSetupBonusDays succeeded", result);
    return result;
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
      const existingData = current.exists() ? current.data() : {};
      const cleanItems = enrichedItems.map(({ menuCloudPath: _m, ...rest }) => rest);
      const combined = [...prior, ...cleanItems];
      const isComplimentary = Boolean(draft.complimentary || existingData.complimentary);
      const totals = OrderModel.calculateTotals(
        { ...draft, items: combined, discount: existing?.discount || 0, complimentary: isComplimentary },
        settings,
      );
      const resolvedCustomerName = draft.customerName || existing?.customerName || existingData.customerName || "";
      const resolvedCustomerPhone = draft.customerPhone || existing?.customerPhone || existingData.customerMobile || "";
      const resolvedNote = draft.note || existing?.note || existingData.specialNotes || "";
      const payload = {
        orderId,
        tableId: table?.id || existing?.tableId || "",
        floorId: table?.floorId || existing?.floorId || "",
        tableName: table?.name || (OrderModel.isDelivery(draft.orderType) ? "Delivery" : "Takeaway"),
        tableLabel: table?.name || (OrderModel.isDelivery(draft.orderType) ? "Delivery" : "Takeaway"),
        customerName: resolvedCustomerName,
        customerMobile: resolvedCustomerPhone,
        orderType: OrderModel.typeCode(draft.orderType) || "DINE_IN",
        items: OrderModel.toItemsPayload(combined),
        specialNotes: resolvedNote,
        note: resolvedNote,
        complimentary: isComplimentary,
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
        timestamp: existingData.timestamp || new Date().toISOString(),
        createdAt: existingData.createdAt || f.serverTimestamp(),
        updatedAt: f.serverTimestamp(),
        orderDocPath: ref.path,
      };
      tx.set(ref, DataCompressor.compactDocument(payload), { merge: true });
      if (tableRef) {
        tx.update(tableRef, {
          status: "OCCUPIED",
          currentBillAmount: String(totals.grandTotal),
          customerName: resolvedCustomerName,
        });
      }
    });
    return orderId;
  }

  static async hasOtherOpenTableOrder(tableCloudPath, excludeDocId) {
    const f = firestoreSDK;
    try {
      const orders = await f.getDocs(f.collection(db, `${tableCloudPath}/active_orders`));
      return orders.docs.some(
        (d) => d.id !== excludeDocId && !OrderModel.isTerminalOrSettledData(d.data()),
      );
    } catch {
      return false;
    }
  }

  static async transitionOrderTransaction({ rid, order, nextStatus, reason = "", siblingPath }) {
    const f = firestoreSDK;
    const ref = f.doc(db, order.cloudPath);
    const resolvedNext = nextStatus === "NEW" ? "PENDING" : nextStatus;
    const tableRef =
      rid && order.floorId && order.tableId ? f.doc(db, TableRepository.tablePath(rid, order.floorId, order.tableId)) : null;
    const hasOtherOpen =
      tableRef && ["CANCELLED", "REJECTED"].includes(resolvedNext)
        ? await OrderRepository.hasOtherOpenTableOrder(tableRef.path, ref.id)
        : false;
    let appliedUpdates = null;

    await f.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const tableSnap = tableRef ? await tx.get(tableRef) : null;
      if (!snap.exists()) throw new Error("Order no longer active");
      const d = snap.data();
      const current = String(d.orderStatus || "PENDING").toUpperCase();
      const next = resolvedNext;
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
      if (tableSnap?.exists() && next === "BILLING") {
        tx.update(tableRef, { status: "BILLING" });
      } else if (tableSnap?.exists() && ["CANCELLED", "REJECTED"].includes(next) && !hasOtherOpen) {
        tx.update(tableRef, { status: "FREE", customerName: "", currentBillAmount: "" });
      }
    });

    if (siblingPath && appliedUpdates) {
      await f.updateDoc(f.doc(db, siblingPath), appliedUpdates).catch(() => { });
    }
  }

  static async updateItemProgressTransaction({ rid, order, lineId, nextStatus, reason = "", settings, siblingPath }) {
    const f = firestoreSDK;
    const ref = f.doc(db, order.cloudPath);
    const tableRef =
      rid && order.floorId && order.tableId ? f.doc(db, TableRepository.tablePath(rid, order.floorId, order.tableId)) : null;
    const hasOtherOpen =
      tableRef && nextStatus === "REJECTED"
        ? await OrderRepository.hasOtherOpenTableOrder(tableRef.path, ref.id)
        : false;
    let updates = null;

    await f.runTransaction(db, async (tx) => {
      const docSnap = await tx.get(ref);
      const tableSnap = tableRef ? await tx.get(tableRef) : null;
      if (!docSnap.exists()) throw new Error("Order no longer active");
      const d = docSnap.data();
      const mapped = OrderModel.fromFirestore(docSnap);
      const index = mapped.items.findIndex((i) => i.id === lineId);
      if (index < 0) throw new Error("Item no longer exists");
      const items = (d.items || []).map((i) => ({ ...i }));
      const item = items[index];
      const current = item.itemStatus || "PENDING";
      const allowed = {
        PENDING: ["PREPARING", "REJECTED", "VOIDED"],
        PREPARING: ["READY", "REJECTED", "VOIDED"],
        READY: ["SERVED", "VOIDED"],
      };
      if (!allowed[current]?.includes(nextStatus)) throw new Error("Item status changed");
      if (nextStatus === "REJECTED" && !reason.trim()) throw new Error("Rejection reason is required");
      item.itemStatus = nextStatus;
      if (nextStatus === "PREPARING") item.orderedQuantity = item.quantity;
      if (nextStatus === "READY" || nextStatus === "SERVED") item.readyQuantity = item.quantity;
      if (reason) {
        item.rejectionReason = reason;
        item.rejectedAt = Date.now();
      }
      const active = items.filter((i) => !["REJECTED", "VOIDED"].includes(i.itemStatus));
      let status = active.some((i) => i.itemStatus === "PENDING")
        ? "PENDING"
        : active.some((i) => i.itemStatus === "PREPARING")
          ? "PREPARING"
          : active.every((i) => i.itemStatus === "SERVED")
            ? "SERVED"
            : "READY";
      if (!active.length) status = nextStatus === "VOIDED" ? "CANCELLED" : "REJECTED";
      const normalized = mapped.items.filter((_, n) => !["REJECTED", "VOIDED"].includes(items[n].itemStatus));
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
        ...(reason ? { rejectionReason: reason, rejectedAt: f.serverTimestamp() } : {}),
      };
      tx.update(ref, updates);
      if (tableSnap?.exists() && ["REJECTED", "CANCELLED"].includes(status) && !hasOtherOpen) {
        tx.update(tableRef, { status: "FREE", customerName: "", currentBillAmount: "" });
      }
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
      const maxPct = Number(settings?.maxDiscountPercent ?? 100);
      const maxAllowed = Math.round((base.subtotal * (maxPct / 100) + Number.EPSILON) * 100) / 100;
      if (!Number.isFinite(discount) || discount < 0 || discount > base.subtotal) {
        throw new Error("Invalid discount");
      }
      if (discount > maxAllowed + 0.01) {
        throw new Error(`Discount exceeds the outlet limit of ${maxPct}% (max ${OrderModel.formatCurrency(maxAllowed)})`);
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
      if (tableSnap?.exists() && status === "REJECTED" && !hasOtherOpen) {
        tx.update(tableRef, { status: "FREE", customerName: "", currentBillAmount: "" });
      }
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
      tx.set(completedRef, DataCompressor.compactDocument(payload));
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
    const forbiddenFlatFields = [
      "serviceChargeEnabled",
      "serviceChargePercent",
      "serviceChargeLabel",
      "serviceChargeDineInOnly",
      "serviceChargeApplyTax",
      "chargeTaxOnBills",
      "defaultTaxRate",
      "priceIncludesTax",
      "gstNumber",
      "panNumber",
      "fssaiNumber",
      "fssaiExpiryDate",
      "taxLabel",
      "upiId",
      "upiQrUrl",
    ];
    const sanitized = { ...payload };
    for (const key of forbiddenFlatFields) {
      delete sanitized[key];
    }
    const compacted = DataCompressor.compactDocument(sanitized);
    const nextHash = DataCompressor.fingerprint(compacted);
    if (lastSavedSettingsHash.get(rid) === nextHash) {
      Logger.debug("OrderRepo", "Skipped unchanged settings write", { rid, hash: nextHash });
      return false;
    }
    await f.setDoc(
      f.doc(db, OrderRepositoryPaths.restaurant(rid)),
      { ...compacted, updatedAt: f.serverTimestamp() },
      { merge: true },
    );
    lastSavedSettingsHash.set(rid, nextHash);
    const cachedRaw = SessionCache.getRestaurant(rid);
    if (cachedRaw) {
      SessionCache.setRestaurant(rid, { ...cachedRaw, ...compacted });
    } else {
      SessionCache.invalidateRestaurant(rid);
    }
    Logger.success("OrderRepo", "Saved normalized restaurant settings & updated SessionCache", { rid, hash: nextHash });
    return true;
  }

  static async updateOpenStatus(rid, nextStatus) {
    const f = firestoreSDK;
    await f.setDoc(
      f.doc(db, OrderRepositoryPaths.restaurant(rid)),
      { status: nextStatus, isOpen: nextStatus === "OPEN", updatedAt: f.serverTimestamp() },
      { merge: true },
    );
    const cachedRaw = SessionCache.getRestaurant(rid);
    if (cachedRaw) {
      SessionCache.setRestaurant(rid, { ...cachedRaw, status: nextStatus, isOpen: nextStatus === "OPEN" });
    } else {
      SessionCache.invalidateRestaurant(rid);
    }
  }

  static async markNotificationRead(rid, notificationId) {
    const f = firestoreSDK;
    await f.updateDoc(
      f.doc(db, `${OrderRepositoryPaths.restaurant(rid)}/notifications/${segment(notificationId)}`),
      { isRead: true, readAt: f.serverTimestamp() },
    );
  }

  static async markAllNotificationsRead(rid, notificationIds = []) {
    const ids = [...new Set((notificationIds || []).map((id) => String(id || "").trim()).filter(Boolean))];
    if (!rid || !ids.length) return;
    const f = firestoreSDK;
    const base = OrderRepositoryPaths.restaurant(rid);
    const CHUNK = 450;
    for (let i = 0; i < ids.length; i += CHUNK) {
      const batch = f.writeBatch(db);
      for (const id of ids.slice(i, i + CHUNK)) {
        batch.update(f.doc(db, `${base}/notifications/${segment(id)}`), {
          isRead: true,
          readAt: f.serverTimestamp(),
        });
      }
      await batch.commit();
    }
  }
}
