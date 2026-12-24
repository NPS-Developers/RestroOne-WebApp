/**
 * Customer Directory Repository (`restaurants/{restaurantId}/customers`)
 * Pure Firestore data access layer — no DOM or UI code.
 * Provides live snapshot subscription for the customer directory.
 * Note: Customers are auto-created when orders are settled with customer info.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { Logger } from "../utils/Logger.js";

function segment(value) {
  if (typeof value !== "string" || !value || value.includes("/") || value === "." || value === "..") {
    throw new Error("Invalid database identifier");
  }
  return value;
}

export class CustomerRepository {
  /**
   * Subscribe to live customer list for a restaurant.
   * @param {string} rid - Restaurant ID
   * @param {function} onUpdate - Called with an array of customer objects
   * @param {function} [onError] - Called on Firestore error
   * @returns {function} Unsubscribe function
   */
  static subscribe(rid, onUpdate, onError) {
    const f = firestoreSDK;
    return f.onSnapshot(
      f.collection(db, `restaurants/${segment(rid)}/customers`),
      (snap) => {
        const customers = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: d.customerName || d.name || "Guest",
            phone: d.customerPhone || d.phone || d.mobile || "",
            email: d.email || "",
            visits: Number(d.visitCount || d.visits || 0),
            totalSpent: Number(d.totalSpent || d.lifetimeSpend || 0),
            lastVisit: d.lastVisitAt?.toMillis?.() || d.lastVisitAt?.seconds * 1000 || null,
            cloudPath: docSnap.ref.path,
          };
        }).sort((a, b) => (b.totalSpent || 0) - (a.totalSpent || 0));
        onUpdate(customers);
      },
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("CustomerRepo", `Customers listener stopped gracefully (${err.code})`, { rid });
          return;
        }
        if (onError) onError(err);
      },
    );
  }
}
