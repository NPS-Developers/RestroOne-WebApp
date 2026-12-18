/**
 * Centralized Role, Portal, Table Status, Order Status & Order Type Constants
 * Mirrors Android `AppRoleConstants.kt` for 1:1 cross-platform parity.
 */
export const AppRoleConstants = {
  // Roles (Matching Android AppRoleConstants.kt)
  ROLE_OWNER_MULTI: "owner_multi",
  ROLE_OWNER_SINGLE: "owner_single",
  ROLE_MANAGER: "manager",
  ROLE_WAITER: "waiter_staff",
  ROLE_CHEF: "chef",
  ROLE_CASHIER: "cashier",

  // Portal Types
  PORTAL_MULTI_RESTAURANT: "multi_restaurant",
  PORTAL_RESTAURANT: "restaurant_portal",
  PORTAL_STAFF: "staff",

  // Table Statuses
  STATUS_TABLE_FREE: "FREE",
  STATUS_TABLE_OCCUPIED: "OCCUPIED",
  STATUS_TABLE_RESERVED: "RESERVED",
  STATUS_TABLE_BILLING: "BILLING",

  // Order Statuses
  STATUS_ORDER_PENDING: "PENDING",
  STATUS_ORDER_PREPARING: "PREPARING",
  STATUS_ORDER_READY: "READY",
  STATUS_ORDER_SERVED: "SERVED",
  STATUS_ORDER_BILLING: "BILLING",
  STATUS_ORDER_PAID: "PAID",
  STATUS_ORDER_COMPLETED: "COMPLETED",
  STATUS_ORDER_REJECTED: "REJECTED",
  STATUS_ORDER_CANCELLED: "CANCELLED",

  // Order Types
  ORDER_TYPE_DINE_IN: "DINE_IN",
  ORDER_TYPE_TAKE_AWAY: "TAKE_AWAY",
  ORDER_TYPE_DELIVERY: "DELIVERY",

  // Dedicated Role Workspace Map (1:1 with Android staff_dash screens)
  ROLE_WORKSPACE_MAP: {
    waiter_staff: "/pages/operations/pos.html",
    waiter: "/pages/operations/pos.html",
    chef: "/pages/operations/kds.html",
    chef_staff: "/pages/operations/kds.html",
    cook: "/pages/operations/kds.html",
    kitchen: "/pages/operations/kds.html",
    cashier: "/pages/operations/billing.html",
    billing: "/pages/operations/billing.html",
    manager: "/pages/admin/dashboard.html",
    owner_single: "/pages/admin/dashboard.html",
    owner_multi: "/pages/admin/dashboard.html",
    owner: "/pages/admin/dashboard.html",
    admin: "/pages/admin/dashboard.html",
  },
};
