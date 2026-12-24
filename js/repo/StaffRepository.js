/**
 * Staff Roster Repository (`restaurants/{restaurantId}/staff`)
 * Uses Cloud Functions (`createStaff`, `updateStaff`, `deleteStaff`) with safe Firestore roster fallback.
 * Pure data/backend layer — no DOM or UI code.
 */
import { db, firestoreSDK, callFunction } from "../config/firebase.js";
import { StaffModel, DEFAULT_ROLE_MAP } from "../models/StaffModel.js";
import { Logger } from "../utils/Logger.js";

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
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("StaffRepo", `Staff listener stopped gracefully (${err.code})`, { restaurantId });
          return;
        }
        if (onError) onError(err);
      },
    );
  }

  static async createStaff(restaurantId, staffData) {
    try {
      Logger.info("StaffRepo", "Calling createStaff Cloud Function", {
        restaurantId,
        name: staffData.name,
        role: staffData.role,
        staffId: staffData.staffId || "(auto)",
      });
      const res = await callFunction("createStaff", { restaurantId, ...staffData });
      Logger.success("StaffRepo", "Staff created via Cloud Function", res);
      return res;
    } catch (err) {
      if (!isNotFound(err)) {
        Logger.error("StaffRepo", "createStaff Cloud Function failed", err);
        throw err;
      }
      Logger.warn("StaffRepo", "createStaff not deployed; using Firestore transaction fallback");
      return StaffRepository.saveStaff(restaurantId, staffData, null);
    }
  }

  static async updateStaff(restaurantId, staffDocId, updateData, existing = null) {
    try {
      Logger.info("StaffRepo", "Calling updateStaff Cloud Function", { restaurantId, staffDocId });
      const res = await callFunction("updateStaff", { restaurantId, staffDocId, ...updateData });
      Logger.success("StaffRepo", "Staff updated via Cloud Function", res);
      return res;
    } catch (err) {
      if (!isNotFound(err)) {
        Logger.error("StaffRepo", "updateStaff Cloud Function failed", err);
        throw err;
      }
      Logger.warn("StaffRepo", "updateStaff not deployed; using Firestore transaction fallback");
      return StaffRepository.saveStaff(restaurantId, { ...updateData, id: staffDocId }, existing);
    }
  }

  static async deleteStaff(restaurantId, staffDocId) {
    try {
      Logger.info("StaffRepo", "Calling deleteStaff Cloud Function", { restaurantId, staffDocId });
      const res = await callFunction("deleteStaff", { restaurantId, staffDocId });
      Logger.success("StaffRepo", "Staff deleted via Cloud Function", res);
      return res;
    } catch (err) {
      if (isNotFound(err)) {
        throw new Error("Account deprovisioning requires the trusted backend deleteStaff function.");
      }
      Logger.error("StaffRepo", "deleteStaff Cloud Function failed", err);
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
