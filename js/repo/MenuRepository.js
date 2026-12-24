/**
 * Menu Category, Food Item & Add-on Repository
 * (`restaurants/{restaurantId}/menu_categories/{catId}/menu_food_items/{foodId}`)
 * Pure Firestore data access layer — no DOM or UI code.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { MenuItemModel } from "../models/MenuItemModel.js";
import { DataCompressor } from "../utils/Compressor.js";
import { Logger } from "../utils/Logger.js";

const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

function segment(value) {
  if (typeof value !== "string" || !value || value.includes("/") || value === "." || value === "..") {
    throw new Error("Invalid database identifier");
  }
  return value;
}

export class MenuRepository {
  static categoryPath(rid, cid) {
    return `restaurants/${segment(rid)}/menu_categories/${segment(cid)}`;
  }

  static foodPath(rid, cid, fid) {
    return `restaurants/${segment(rid)}/menu_categories/${segment(cid)}/menu_food_items/${segment(fid)}`;
  }

  static watchCategoriesAndItems(rid, { onCategories, onMenu }, onError) {
    const f = firestoreSDK;
    let active = true;
    const categories = new Map();
    const itemUnsubs = new Map();
    const itemSnapshots = new Map();
    const emitMenu = () => {
      onMenu(
        [...categories.values()].flatMap((category) =>
          (itemSnapshots.get(category.id) || []).map((docSnap) =>
            MenuItemModel.fromFirestore(docSnap, category.id, category.name),
          ),
        ),
      );
    };

    const stopCategories = f.onSnapshot(
      f.collection(db, `restaurants/${segment(rid)}/menu_categories`),
      (snap) => {
        if (!active) return;
        const nextCategories = snap.docs.map((docSnap) => ({
          id: docSnap.id,
          name: docSnap.data().menuCategoryName || docSnap.data().name || "Category",
        }));
        const nextIds = new Set(nextCategories.map((category) => category.id));
        for (const [categoryId, stop] of itemUnsubs) {
          if (!nextIds.has(categoryId)) {
            stop();
            itemUnsubs.delete(categoryId);
            itemSnapshots.delete(categoryId);
          }
        }
        categories.clear();
        nextCategories.forEach((category) => categories.set(category.id, category));
        const categoryRecords = [...categories.values()];
        onCategories(categoryRecords);
        emitMenu();

        if (!categoryRecords.length) {
          return;
        }

        for (const cat of categoryRecords) {
          if (itemUnsubs.has(cat.id)) continue;
          const stopFood = f.onSnapshot(
            f.collection(db, MenuRepository.categoryPath(rid, cat.id) + "/menu_food_items"),
            (foods) => {
              if (!active || !categories.has(cat.id)) return;
              itemSnapshots.set(cat.id, foods.docs);
              emitMenu();
            },
            (err) => {
              if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
                Logger.warn("MenuRepo", `Menu items listener stopped gracefully (${err.code})`, { rid, categoryId: cat.id });
                return;
              }
              if (active && onError) onError(err);
            },
          );
          itemUnsubs.set(cat.id, stopFood);
        }
      },
      (err) => {
        if (err?.code === "permission-denied" || err?.code === "unauthenticated") {
          Logger.warn("MenuRepo", `Menu categories listener stopped gracefully (${err.code})`, { rid });
          return;
        }
        if (active && onError) onError(err);
      },
    );

    return () => {
      active = false;
      itemUnsubs.forEach((stop) => stop());
      itemUnsubs.clear();
      itemSnapshots.clear();
      stopCategories();
    };
  }

  static async loadAddons(foodCloudPath) {
    const f = firestoreSDK;
    const snapshot = await f.getDocs(f.collection(db, foodCloudPath + "/addons"));
    return snapshot.docs.map((d) => ({
      id: d.id,
      name: d.data().name || "",
      price: num(d.data().price),
    }));
  }

  static async addCategory(rid, name) {
    const f = firestoreSDK;
    const ref = f.doc(f.collection(db, `restaurants/${segment(rid)}/menu_categories`));
    await f.setDoc(ref, { id: ref.id, menuCategoryName: name, itemCount: 0 });
    return { id: ref.id, name };
  }

  static async saveMenuItem(rid, categoryRecord, entity, existing) {
    const f = firestoreSDK;
    const entityId =
      entity.id || f.doc(f.collection(db, `restaurants/${segment(rid)}/menu`)).id;
    const path = MenuRepository.foodPath(rid, categoryRecord.id, entityId);
    const parentRef = f.doc(db, MenuRepository.categoryPath(rid, categoryRecord.id));
    const model = new MenuItemModel({
      ...entity,
      id: entityId,
      cloudPath: path,
      categoryId: categoryRecord.id,
      imageUrl: entity.imageUrl !== undefined ? entity.imageUrl : existing?.imageUrl || "",
    });
    const payload = DataCompressor.compactDocument(model.toFirestorePayload(categoryRecord.name));

    const replaceAddons = entity.replaceAddons === true;
    const previousAddons = replaceAddons
      ? await f.getDocs(f.collection(db, path + "/addons"))
      : { docs: [], size: 0 };
    const addonRefs = replaceAddons
      ? (entity.addons || []).map((a) => ({
          ref: f.doc(f.collection(db, path + "/addons")),
          data: { name: a.name, price: a.price },
        }))
      : [];
    if (addonRefs.length + previousAddons.size > 400) {
      throw new Error("Too many add-ons for a single edit");
    }

    await f.runTransaction(db, async (tx) => {
      const ref = f.doc(db, path);
      const old = await tx.get(ref);
      const parentDoc = await tx.get(parentRef);
      tx.set(ref, payload, { merge: true });
      if (!old.exists()) {
        tx.update(parentRef, { itemCount: num(parentDoc.data()?.itemCount) + 1 });
      }
      if (replaceAddons) {
        for (const d of previousAddons.docs) tx.delete(d.ref);
        for (const addon of addonRefs) tx.set(addon.ref, addon.data);
      }
    });

    return model;
  }

  static async deleteMenuItem(rid, item) {
    const f = firestoreSDK;
    const ref = f.doc(db, item.cloudPath);
    const parentRef = f.doc(db, MenuRepository.categoryPath(rid, item.categoryId));
    const addons = await f.getDocs(f.collection(db, item.cloudPath + "/addons"));

    await f.runTransaction(db, async (tx) => {
      const current = await tx.get(ref);
      const parent = await tx.get(parentRef);
      if (!current.exists()) throw new Error("Record already removed");
      tx.delete(ref);
      tx.update(parentRef, { itemCount: Math.max(0, num(parent.data()?.itemCount) - 1) });
      for (const addon of addons.docs) tx.delete(addon.ref);
    });
  }
}
