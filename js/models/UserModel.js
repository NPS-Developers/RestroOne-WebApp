/**
 * User Profile, Portal Routing & Authenticated Session Model (`users/{uid}`)
 */
export const ROLE_VIEWS = {
  Owner: [
    "dashboard",
    "restaurants",
    "tables",
    "pos",
    "orders",
    "kitchen",
    "billing",
    "menu",
    "staff",
    "inventory",
    "customers",
    "reports",
    "logs",
    "settings",
    "profile",
    "subscription",
    "help",
  ],
  Manager: [
    "dashboard",
    "tables",
    "pos",
    "orders",
    "kitchen",
    "billing",
    "menu",
    "staff",
    "inventory",
    "customers",
    "reports",
    "logs",
    "settings",
    "profile",
    "subscription",
    "help",
  ],
  Waiter: ["tables", "pos", "orders", "profile", "help"],
  Kitchen: ["kitchen", "inventory", "profile", "help"],
  Cashier: ["billing", "pos", "orders", "customers", "profile", "help"],
  Admin: ["dashboard", "restaurants", "logs", "profile", "help"],
};

export function landingPageFor(userData) {
  const role = String(userData?.sourceRole || userData?.role || "").toLowerCase();
  if (userData?.isSetupComplete === false && (role === "owner_single" || role === "owner")) {
    return "onboarding.html";
  }
  if (role === "chef" || role === "chef_staff" || role === "cook" || role === "kitchen") {
    return "kds.html";
  }
  if (role === "cashier" || role === "billing") {
    return "billing.html";
  }
  if (role === "waiter" || role === "waiter_staff") {
    return "pos.html";
  }
  return "dashboard.html";
}

export class UserModel {
  constructor(data = {}) {
    this.uid = String(data.uid || "");
    this.name = String(data.name || data.fullName || data.staffName || "Team Member");
    this.fullName = this.name;
    this.email = String(data.email || "");
    this.authEmail = String(data.authEmail || "");
    this.mobile = String(data.mobile || data.phone || "");
    this.role = String(data.role || "");
    this.sourceRole = String(data.sourceRole || "");
    this.restaurantId = String(data.restaurantId || "");
    this.restaurantIds = Array.isArray(data.restaurantIds) ? data.restaurantIds : [];
    this.staffDocId = String(data.staffDocId || "");
    this.permissions = Array.isArray(data.permissions) ? data.permissions : [];
    this.status = String(data.status || "Active");
    this.isVerified = data.isVerified !== false;
    this.isSetupComplete = data.isSetupComplete === true;
    this.phoneVerified = data.phoneVerified === true;
    this.isMultiOwner = Boolean(data.isMultiOwner);
    this.globalAdmin = Boolean(data.globalAdmin);
  }

  static fromFirestore(docSnap) {
    if (!docSnap?.exists()) return null;
    const d = docSnap.data();
    return new UserModel({
      ...d,
      uid: d.uid || docSnap.id,
      fullName: d.fullName || d.staffName || d.name || "Team Member",
      mobile: d.mobile || d.phone || "",
    });
  }

  hasRestaurantAccess(restaurantId) {
    if (this.globalAdmin) return true;
    return this.restaurantId === restaurantId || this.restaurantIds.includes(restaurantId);
  }
}
