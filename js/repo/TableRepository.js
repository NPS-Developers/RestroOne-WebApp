/**
 * Floor & Dining Table Repository (`res_floors` & `floor_tables`)
 * Pure Firestore data access layer — no DOM or UI code.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { TableModel } from "../models/TableModel.js";
import { OrderModel } from "../models/OrderModel.js";
import { DataCompressor } from "../utils/Compressor.js";
import { Logger } from "../utils/Logger.js";

const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

function segment(value) {
  if (typeof value !== "string" || !value || value.includes("/") || value === "." || value === "..") {
    throw new Error("Invalid database identifier");
  }
  return value;
}

export class TableRepository {
  static floorPath(rid, fid) {
    return `restaurants/${segment(rid)}/res_floors/${segment(fid)}`;
  }

  static tablePath(rid, fid, tid) {
    return `restaurants/${segment(rid)}/res_floors/${segment(fid)}/floor_tables/${segment(tid)}`;
  }

  static watchFloorsAndTables(rid, { onFloors, onTables }, onError) {
    const f = firestoreSDK;
    let active = true;
    const floors = new Map();
    const tableUnsubs = new Map();
    const tableSnapshots = new Map();
    const emitTables = () => {
      const orderedFloors = [...floors.values()].sort((a, b) => a.display - b.display);
      onTables(
        orderedFloors.flatMap((floor) =>
          (tableSnapshots.get(floor.id) || []).map((docSnap) =>
            TableModel.fromFirestore(docSnap, floor.id, floor.name),
          ),
        ),
      );
    };

    const stopFloors = f.onSnapshot(
      f.collection(db, `restaurants/${segment(rid)}/res_floors`),
      (snap) => {
        if (!active) return;
        const nextFloors = snap.docs.map((docSnap) => ({
            id: docSnap.id,
            name: docSnap.data().floorName || docSnap.data().name || "Floor",
            display: docSnap.data().displayFloor || 0,
          }));
        const nextIds = new Set(nextFloors.map((floor) => floor.id));
        for (const [floorId, stop] of tableUnsubs) {
          if (!nextIds.has(floorId)) {
            stop();
            tableUnsubs.delete(floorId);
            tableSnapshots.delete(floorId);
          }
        }
        floors.clear();
        nextFloors.forEach((floor) => floors.set(floor.id, floor));
        const floorRecords = [...floors.values()].sort((a, b) => a.display - b.display);
        onFloors(floorRecords);
        if (!floorRecords.length || tableSnapshots.size >= floorRecords.length) {
          emitTables();
        }

        if (!floorRecords.length) {
          return;
        }

        for (const fl of floorRecords) {
          if (tableUnsubs.has(fl.id)) continue;
          const stopFloorTables = f.onSnapshot(
            f.collection(db, TableRepository.floorPath(rid, fl.id) + "/floor_tables"),
            (tableSnap) => {
              if (!active || !floors.has(fl.id)) return;
              tableSnapshots.set(fl.id, tableSnap.docs);
              emitTables();
            },
            (err) => {
              if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
                Logger.warn("TableRepo", `Floor tables listener stopped gracefully (${err.code})`, { rid, floorId: fl.id });
                return;
              }
              if (active && onError) onError(err);
            },
          );
          tableUnsubs.set(fl.id, stopFloorTables);
        }
      },
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("TableRepo", `Floors listener stopped gracefully (${err.code})`, { rid });
          return;
        }
        if (active && onError) onError(err);
      },
    );

    return () => {
      active = false;
      tableUnsubs.forEach((stop) => stop());
      tableUnsubs.clear();
      tableSnapshots.clear();
      stopFloors();
    };
  }

  static async addFloor(rid, floorName, displayIndex) {
    const f = firestoreSDK;
    const ref = f.doc(f.collection(db, `restaurants/${segment(rid)}/res_floors`));
    await f.setDoc(ref, {
      floorId: ref.id,
      floorName,
      displayFloor: displayIndex,
      tableCount: 0,
    });
    return { id: ref.id, name: floorName, display: displayIndex };
  }

  static async saveTable(rid, floorRecord, entity, existing) {
    const f = firestoreSDK;
    const entityId =
      entity.id || f.doc(f.collection(db, `restaurants/${segment(rid)}/tables`)).id;
    const path = TableRepository.tablePath(rid, floorRecord.id, entityId);
    const parentRef = f.doc(db, TableRepository.floorPath(rid, floorRecord.id));
    const model = new TableModel({
      ...entity,
      id: entityId,
      cloudPath: path,
      floorId: floorRecord.id,
      cloudStatus: existing?.cloudStatus || "FREE",
    });

    await f.runTransaction(db, async (tx) => {
      const ref = f.doc(db, path);
      const old = await tx.get(ref);
      const parentDoc = await tx.get(parentRef);
      tx.set(ref, DataCompressor.compactDocument(model.toFirestorePayload()), { merge: true });
      if (!old.exists()) {
        tx.update(parentRef, { tableCount: num(parentDoc.data()?.tableCount) + 1 });
      }
    });
    return model;
  }

  static async deleteTable(rid, table) {
    const f = firestoreSDK;
    const tableOrders = await f.getDocs(f.collection(db, table.cloudPath + "/active_orders"));
    if (!tableOrders.empty) throw new Error("Table still has active orders");
    const ref = f.doc(db, table.cloudPath);
    const parentRef = f.doc(db, TableRepository.floorPath(rid, table.floorId));

    await f.runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      const parent = await tx.get(parentRef);
      if (!current.exists()) throw new Error("Record already removed");
      if (current.data().status !== "FREE") throw new Error("Table is no longer free");
      tx.delete(ref);
      tx.update(parentRef, { tableCount: Math.max(0, num(parent.data()?.tableCount) - 1) });
    });
  }

  static async reserveTable(tableCloudPath, name, phone, { guests = "", time = "", notes = "" } = {}) {
    const f = firestoreSDK;
    const ref = f.doc(db, tableCloudPath);
    await f.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists() || snap.data().status !== "FREE") throw new Error("Table is not free");
      tx.update(ref, {
        status: "RESERVED",
        customerName: name,
        customerMobile: phone || "",
        partySize: guests ? String(guests) : "",
        reservationTime: time || "",
        reservationNotes: notes || "",
      });
    });
  }

  static async releaseReservation(tableCloudPath) {
    const f = firestoreSDK;
    const ref = f.doc(db, tableCloudPath);
    await f.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.data()?.status !== "RESERVED") throw new Error("Only reserved tables can be released");
      tx.update(ref, {
        status: "FREE",
        customerName: "",
        customerMobile: "",
        partySize: "",
        reservationTime: "",
        reservationNotes: "",
      });
    });
  }

  static async forceFreeTable(tableCloudPath) {
    const f = firestoreSDK;
    const orders = await f.getDocs(f.collection(db, `${tableCloudPath}/active_orders`));
    const hasOpen = orders.docs.some((d) => !OrderModel.isTerminalOrSettledData(d.data()));
    if (hasOpen) throw new Error("Table still has an active order. Settle or cancel it first.");
    await f.updateDoc(f.doc(db, tableCloudPath), {
      status: "FREE",
      customerName: "",
      customerMobile: "",
      currentBillAmount: "",
      partySize: "",
      reservationTime: "",
      reservationNotes: "",
    });
  }
}
