/**
 * Inventory Repository (`restaurants/{restaurantId}/inventory/{inventoryId}`)
 * Pure Firestore data access layer — no DOM or UI code.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { InventoryModel } from "../models/InventoryModel.js";
import { DataCompressor } from "../utils/Compressor.js";
import { Logger } from "../utils/Logger.js";

function segment(value) {
  if (typeof value !== "string" || !value || value.includes("/") || value === "." || value === "..") {
    throw new Error("Invalid database identifier");
  }
  return value;
}

export class InventoryRepository {
  static watchInventory(rid, onUpdate, onError) {
    const f = firestoreSDK;
    return f.onSnapshot(
      f.collection(db, `restaurants/${segment(rid)}/inventory`),
      (snap) => {
        onUpdate(snap.docs.map((docSnap) => InventoryModel.fromFirestore(docSnap)));
      },
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("InventoryRepo", `Inventory listener stopped gracefully (${err.code})`, { rid });
          return;
        }
        if (onError) onError(err);
      },
    );
  }

  static async saveInventoryItem(rid, entity) {
    const f = firestoreSDK;
    const entityId =
      entity.id || f.doc(f.collection(db, `restaurants/${segment(rid)}/inventory`)).id;
    const path = `restaurants/${segment(rid)}/inventory/${segment(entityId)}`;
    const model = new InventoryModel({ ...entity, id: entityId, cloudPath: path });
    const ref = f.doc(db, path);
    const payload = DataCompressor.compactDocument(model.toFirestorePayload(f.serverTimestamp()));

    await f.runTransaction(db, async (tx) => {
      await tx.get(ref);
      tx.set(ref, payload, { merge: true });
    });
    return model;
  }

  static async deleteInventoryItem(cloudPath) {
    const f = firestoreSDK;
    const ref = f.doc(db, cloudPath);
    await f.runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      if (!current.exists()) throw new Error("Record already removed");
      tx.delete(ref);
    });
  }
}
