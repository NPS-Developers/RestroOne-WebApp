/**
 * Staff Login Portal Controller (`staff-login.html`)
 */
import { AuthRepository } from "../repo/AuthRepository.js";
import { getLandingPageForRole } from "../services/AuthService.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { setAuthLoading, setFormBusy } from "../views/UIHelper.js";
import { bindSharedAuthEvents, redirectIfAuthenticated } from "./LoginController.js";

function initStaffLoginPage() {
  if (document.body?.dataset.page !== "staff-login") return;
  Logger.info("StaffAuth", "Staff login page initialized");
  bindSharedAuthEvents("staff");
  redirectIfAuthenticated();

  const ridInput = document.querySelector('#staff-login-form [name="restaurantId"]');
  const savedRid = localStorage.getItem("restroone_restaurant_id") || "";
  if (ridInput && !ridInput.value && savedRid) ridInput.value = savedRid;
  Logger.debug("StaffAuth", "Staff login form ready", {
    hasSavedRestaurantId: Boolean(savedRid),
    savedRestaurantId: savedRid || undefined,
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.dataset?.form !== "staff-login") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    let navigating = false;
    setFormBusy(form, true);
    setAuthLoading(true, "Signing in to staff workspace");

    try {
      const staffId = val("identifier");
      const password = val("password");
      const restaurantId = val("restaurantId");
      if (!staffId) throw new Error("Enter your Staff ID or mobile number");
      if (!password) throw new Error("Enter your password");

      localStorage.setItem("restroone-last-portal", "staff");
      Logger.info("StaffAuth", "Staff sign-in attempt", {
        staffId,
        restaurantId: restaurantId || "(auto)",
      });
      const { session, staffProfile } = await AuthRepository.loginStaff(staffId, password, restaurantId);
      const staffRole = session.sourceRole || staffProfile?.role || session.role;
      const resolvedStaffId = staffProfile?.staffId || session.staffDocId || staffId;
      const resolvedStaffName = staffProfile?.staffName || session.name || "";
      const resolvedRestaurantId = session.restaurantId || restaurantId || "";

      Logger.success("StaffAuth", "Staff signed in", {
        uid: session.uid,
        staffName: resolvedStaffName || "Staff",
        staffId: resolvedStaffId,
        staffDocId: session.staffDocId || undefined,
        role: staffRole,
        normalizedRole: session.role,
        restaurantId: resolvedRestaurantId,
        permissionsCount: Array.isArray(session.permissions) ? session.permissions.length : 0,
      });
      localStorage.setItem("role", staffRole);
      localStorage.setItem("staffId", resolvedStaffId);
      localStorage.setItem("staffName", resolvedStaffName);
      if (resolvedRestaurantId) {
        localStorage.setItem("restaurantId", resolvedRestaurantId);
        localStorage.setItem("restroone_restaurant_id", resolvedRestaurantId);
      }
      localStorage.setItem("restroone_staff_permissions", JSON.stringify(session.permissions || []));
      form.querySelector('[name="password"]').value = "";

      const landingPage = getLandingPageForRole(staffRole);
      Logger.info("StaffAuth", "Redirecting staff to workspace", { role: staffRole, page: landingPage });
      navigating = true;
      window.location.href = landingPage;
    } catch (err) {
      setAuthLoading(false);
      Logger.error("StaffAuth", "Staff sign-in failed", err);
      ErrorHandler.setFormError(form, err);
    } finally {
      setFormBusy(form, false);
      if (!navigating) setAuthLoading(false);
    }
  });
}

initStaffLoginPage();
