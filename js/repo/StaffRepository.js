/**
 * Staff Roster Repository (`restaurants/{restaurantId}/staff`)
 * Uses Cloud Functions (`createStaff`, `updateStaff`, `deleteStaff`) with safe Firestore roster fallback.
 * Pure data/backend layer — no DOM or UI code.
 */
import { db, firestoreSDK, callFunction } from "../config/firebase.js";
import { StaffModel, DEFAULT_ROLE_MAP } from "../models/StaffModel.js";

export const STAFF_MODULES = [
  "menu",
  "tables",
  "orders",
  "kitchen",
  "billing",
  "inventory",
  "reports",
  "staff",
];

function isNotFound(err) {
  return err?.code === "functions/not-found" || String(err?.message || "").includes("not-found");
}

export class StaffRepository {
  static subscribe(restaurantId, onUpdate, onError) {
    const colRef = firestoreSDK.collection(db, `restaurants/${restaurantId}/staff`);
    return firestoreSDK.onSnapshot(
      colRef,
      (snap) => {
        const roster = snap.docs.map((docSnap) => StaffModel.fromFirestore(docSnap, DEFAULT_ROLE_MAP));
        onUpdate(roster);
      },
      (err) => {
        if (onError) onError(err);
      },
    );
  }

  static async createStaff(restaurantId, staffData) {
    try {
      return await callFunction("createStaff", { restaurantId, ...staffData });
    } catch (err) {
      if (!isNotFound(err)) throw err;
      return StaffRepository.saveStaff(restaurantId, staffData, null);
    }
  }

  static async updateStaff(restaurantId, staffDocId, updateData, existing = null) {
    try {
      return await callFunction("updateStaff", { restaurantId, staffDocId, ...updateData });
    } catch (err) {
      if (!isNotFound(err)) throw err;
      return StaffRepository.saveStaff(restaurantId, { ...updateData, id: staffDocId }, existing);
    }
  }

  static async deleteStaff(restaurantId, staffDocId) {
    try {
      return await callFunction("deleteStaff", { restaurantId, staffDocId });
    } catch (err) {
      if (isNotFound(err)) {
        throw new Error("Account deprovisioning requires the trusted backend deleteStaff function.");
      }
      throw err;
    }
  }

  static async saveStaff(restaurantId, entity, existing) {
    const staffDocId =
      entity.id || firestoreSDK.doc(firestoreSDK.collection(db, `restaurants/${restaurantId}/staff`)).id;
    const model = new StaffModel({
      ...existing,
      ...entity,
      id: staffDocId,
      staffId: entity.staffId || existing?.staffId || `WEB-${staffDocId.slice(0, 8).toUpperCase()}`,
    });
    const path = `restaurants/${restaurantId}/staff/${staffDocId}`;
    const ref = firestoreSDK.doc(db, path);
    const payload = model.toFirestorePayload(firestoreSDK.serverTimestamp());

    await firestoreSDK.runTransaction(db, async (tx) => {
      await tx.get(ref);
      tx.set(ref, payload, { merge: true });
    });

    model.cloudPath = path;
    return model;
  }
}
