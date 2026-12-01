/**
 * Staff Profile Model (`restaurants/{restaurantId}/staff/{id}`)
 */
const num = (v) => Number(String(v ?? 0).replace(/[^0-9.\-]/g, "")) || 0;

export const DEFAULT_ROLE_MAP = {
  owner_multi: "Owner",
  owner_single: "Owner",
  owner: "Owner",
  manager: "Manager",
  waiter: "Waiter",
  waiter_staff: "Waiter",
  kitchen: "Kitchen",
  chef: "Kitchen",
  chef_staff: "Kitchen",
  cook: "Kitchen",
  cashier: "Cashier",
  billing: "Cashier",
  admin: "Admin",
  master: "Admin",
  super_admin: "Admin",
};

export class StaffModel {
  constructor(data = {}) {
    this.id = String(data.id || "");
    this.staffId = String(data.staffId || "");
    this.name = String(data.name || data.staffName || "");
    this.role = String(data.role || "Waiter");
    this.department = String(data.department || "Floor");
    this.mobile = String(data.mobile || data.phone || "");
    this.email = String(data.email || "");
    this.shift = String(data.shift || "Evening");
    this.salary = num(data.salary);
    this.active = data.active !== false;
    this.joiningDate = String(data.joiningDate || "");
    this.permissions = Array.isArray(data.permissions) ? data.permissions : [];
    this.authUid = String(data.authUid || "");
    this.cloudPath = String(data.cloudPath || "");
  }

  static fromFirestore(docSnap, roleMap = DEFAULT_ROLE_MAP) {
    const d = docSnap.data();
    return new StaffModel({
      id: docSnap.id,
      staffId: d.staffId || d.employeeId || docSnap.id,
      name: d.staffName || d.fullName || d.name || "",
      role: roleMap[String(d.role || "").toLowerCase()] || "Waiter",
      department: d.department || "Floor",
      mobile: d.mobile || d.phone || "",
      email: d.email || "",
      shift: d.shift || "",
      salary: num(d.salary),
      active: d.active !== false && ["active", "enabled"].includes(String(d.status || "Active").toLowerCase()),
      joiningDate: d.joiningDate || "",
      permissions: d.permissions || [],
      authUid: d.authUid || "",
      cloudPath: docSnap.ref.path,
    });
  }

  toFirestorePayload(updatedAt) {
    const dept =
      { Kitchen: "Kitchen", Cashier: "Billing", Manager: "Management", Waiter: "Floor" }[this.role] || "Floor";
    return {
      id: this.id,
      staffId: this.staffId || "WEB-" + this.id.slice(0, 8).toUpperCase(),
      staffName: this.name,
      role: this.role,
      department: this.department || dept,
      mobile: this.mobile || "",
      email: this.email || "",
      shift: this.shift,
      salary: String(this.salary || 0),
      joiningDate: this.joiningDate || "",
      status: this.active ? "Active" : "Suspended",
      permissions: this.permissions || [],
      updatedAt,
    };
  }
}
