/**
 * Menu Food Item Model (`restaurants/{restaurantId}/menu_categories/{catId}/menu_food_items/{foodId}`)
 */
const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

export class MenuItemModel {
  constructor(data = {}) {
    this.id = String(data.id || "");
    this.cloudPath = String(data.cloudPath || "");
    this.name = String(data.name || "Unnamed item");
    this.category = String(data.category || "");
    this.categoryId = String(data.categoryId || "");
    this.price = num(data.price);
    this.veg = data.veg !== false;
    this.available = data.available !== false;
    this.imageUrl = String(data.imageUrl || "");
    this.description = String(data.description || "");
    this.emoji = String(data.emoji || "\u{1F37D}");
    this.variants = Array.isArray(data.variants) ? data.variants : [];
    this.addons = Array.isArray(data.addons) ? data.addons : [];
  }

  static fromFirestore(docSnap, categoryId, categoryName) {
    const d = docSnap.data();
    const variants = (d.variants || []).map((v) => ({
      name: v.variantName ?? v.name ?? "",
      price: num(v.price),
    }));
    const basePrice = num(d.price) || (variants.length ? Math.min(...variants.map((v) => v.price)) : 0);
    return new MenuItemModel({
      id: docSnap.id,
      cloudPath: docSnap.ref.path,
      name: d.itemName || d.name || "Unnamed item",
      category: categoryName,
      categoryId,
      price: basePrice,
      veg: d.isVeg !== false,
      available: d.isActive !== false && String(d.status || "Active").toLowerCase() === "active",
      imageUrl: d.imageUrl || "",
      description: d.description || "",
      emoji: "\u{1F37D}",
      variants,
      addons: [],
    });
  }

  toFirestorePayload(categoryName) {
    return {
      id: this.id,
      itemName: this.name,
      categoryName,
      price: String(this.price),
      description: this.description || "",
      status: this.available ? "Active" : "Inactive",
      isVeg: this.veg,
      hasVariants: Boolean(this.variants?.length),
      variants: (this.variants || []).map((v) => ({
        variantName: v.name,
        price: v.price,
        isSelected: false,
      })),
      imageUrl: this.imageUrl || "",
    };
  }
}
