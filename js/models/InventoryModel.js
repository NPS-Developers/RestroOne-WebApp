/**
 * Inventory Item Model (`restaurants/{restaurantId}/inventory/{inventoryId}`)
 */
const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

export class InventoryModel {
  constructor(data = {}) {
    this.id = String(data.id || "");
    this.name = String(data.name || "");
    this.quantity = num(data.quantity);
    this.unit = String(data.unit || "pieces");
    this.threshold = num(data.threshold);
    this.cloudPath = String(data.cloudPath || "");
  }

  isLowStock() {
    return this.quantity <= this.threshold;
  }

  static fromFirestore(docSnap) {
    const d = docSnap.data();
    return new InventoryModel({
      id: docSnap.id,
      name: d.itemName || d.name || "",
      quantity: num(d.itemQuantity ?? d.currentStock),
      unit: d.itemUnit || d.unit || "pieces",
      threshold: num(d.minThreshold ?? d.minStock),
      cloudPath: docSnap.ref.path,
    });
  }

  toFirestorePayload(lastUpdated) {
    return {
      inventoryId: this.id,
      itemName: this.name,
      itemQuantity: this.quantity,
      itemUnit: this.unit,
      minThreshold: this.threshold,
      lastUpdated,
    };
  }
}
