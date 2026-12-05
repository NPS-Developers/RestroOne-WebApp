/**
 * Staff Login Portal Controller (`staff-login.html`)
 */
import { AuthRepository } from "../repo/AuthRepository.js";
import { landingPageFor } from "../models/UserModel.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { bindSharedAuthEvents, redirectIfAuthenticated } from "./LoginController.js";

function initStaffLoginPage() {
  if (document.body?.dataset.page !== "staff-login") return;
  bindSharedAuthEvents("staff");
  redirectIfAuthenticated();

  const ridInput = document.querySelector('#staff-login-form [name="restaurantId"]');
  const savedRid = localStorage.getItem("restroone_restaurant_id") || "";
  if (ridInput && !ridInput.value && savedRid) ridInput.value = savedRid;

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.dataset?.form !== "staff-login") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();

    try {
      const staffId = val("identifier");
      const password = val("password");
      const restaurantId = val("restaurantId");
      if (!staffId) throw new Error("Enter your Staff ID or mobile number");
      if (!password) throw new Error("Enter your password");

      localStorage.setItem("restroone-last-portal", "staff");
      Logger.info("Auth", "Staff sign-in attempt", { staffId });
      const { session } = await AuthRepository.loginStaff(staffId, password, restaurantId);
      Logger.success("Auth", "Staff signed in", { uid: session.uid, role: session.role, restaurantId: session.restaurantId });
      if (session.restaurantId) {
        localStorage.setItem("restroone_restaurant_id", session.restaurantId);
      }
      localStorage.setItem("restroone_staff_permissions", JSON.stringify(session.permissions || []));
      form.querySelector('[name="password"]').value = "";
      window.location.href = landingPageFor(session);
    } catch (err) {
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

initStaffLoginPage();
