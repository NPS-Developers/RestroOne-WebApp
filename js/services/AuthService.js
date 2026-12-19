/**
 * Role Workspace Routing & Route-Guard Service
 * Maps staff/owner roles to dedicated HTML workspaces and enforces RBAC page access.
 */
import { appUrl } from "../config/appPaths.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { Logger } from "../utils/Logger.js";

const PAGE_ALLOWED_ROLES = {
  dashboard: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    "owner",
    "admin",
    "master",
    "super_admin",
  ],
  pos: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    AppRoleConstants.ROLE_WAITER,
    "owner",
    "waiter",
    AppRoleConstants.ROLE_CASHIER,
    "billing",
  ],
  kds: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    AppRoleConstants.ROLE_CHEF,
    "owner",
    "chef_staff",
    "cook",
    "kitchen",
  ],
  billing: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    AppRoleConstants.ROLE_CASHIER,
    "owner",
    "billing",
  ],
  menu: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    "owner",
  ],
  staff: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    "owner",
  ],
  inventory: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    AppRoleConstants.ROLE_CHEF,
    "owner",
    "chef_staff",
    "cook",
    "kitchen",
  ],
  customers: [
    AppRoleConstants.ROLE_OWNER_MULTI,
    AppRoleConstants.ROLE_OWNER_SINGLE,
    AppRoleConstants.ROLE_MANAGER,
    AppRoleConstants.ROLE_CASHIER,
    "owner",
    "billing",
  ],
};

/**
 * Returns the dedicated HTML workspace page for a given role.
 * @param {string} role
 * @returns {string}
 */
export function getLandingPageForRole(role) {
  const normalizedRole = String(role || "").trim().toLowerCase();

  switch (normalizedRole) {
    case AppRoleConstants.ROLE_WAITER: // "waiter_staff"
    case "waiter":
      return appUrl("pages/operations/pos.html"); // Waiter POS Order Taking Workspace

    case AppRoleConstants.ROLE_CHEF: // "chef"
    case "chef_staff":
    case "cook":
    case "kitchen":
      return appUrl("pages/operations/kds.html"); // Kitchen Display System (Chef Workspace)

    case AppRoleConstants.ROLE_CASHIER: // "cashier"
    case "billing":
      return appUrl("pages/operations/billing.html"); // Cashier Settlement Workspace

    case AppRoleConstants.ROLE_MANAGER: // "manager"
    case AppRoleConstants.ROLE_OWNER_SINGLE: // "owner_single"
    case AppRoleConstants.ROLE_OWNER_MULTI: // "owner_multi"
    case "owner":
    case "admin":
    case "master":
    case "super_admin":
      return appUrl("pages/admin/dashboard.html"); // Manager Workspace

    default:
      return appUrl(AppRoleConstants.ROLE_WORKSPACE_MAP[normalizedRole] || "pages/operations/pos.html");
  }
}

/**
 * Redirects directly to the role's assigned workspace HTML page.
 * @param {object} profile - Session or staff profile containing `sourceRole` or `role`.
 * @param {string} [logTag="StaffAuth"]
 * @returns {string} The target workspace URL.
 */
export function redirectToRoleWorkspace(profile, logTag = "StaffAuth") {
  const role = String(profile?.sourceRole || profile?.role || "").trim().toLowerCase();
  const targetPage = getLandingPageForRole(role);
  Logger.info(logTag, `Direct redirect for role '${role}' -> ${targetPage}`);
  window.location.href = targetPage;
  return targetPage;
}

/**
 * Checks whether the given role is authorized to open the specified workspace page.
 * @param {string} page - `document.body.dataset.page`
 * @param {string} role - `session.sourceRole || session.role`
 * @returns {boolean}
 */
export function isPageAllowedForRole(page, role) {
  const normalizedPage = String(page || "").trim().toLowerCase();
  const allowedRoles = PAGE_ALLOWED_ROLES[normalizedPage];
  if (!allowedRoles) return true;
  const normalizedRole = String(role || "").trim().toLowerCase();
  return allowedRoles.includes(normalizedRole);
}
