/**
 * Restaurant Registration & 5-Step Onboarding Wizard Controller (`onboarding.html`)
 */
import { RegistrationModel } from "../models/RegistrationModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { RegistrationRepository } from "../repo/RegistrationRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { RegistrationView } from "../views/RegistrationView.js";
import { notify, setFormBusy } from "../views/UIHelper.js";

function initRegistrationPage() {
  if (document.body?.dataset.page !== "onboarding") return;
  const root = document.querySelector("#onboarding-root");
  if (!root) return;

  Logger.info("RegistrationController", "Initializing 5-Step Registration Controller");

  let step = 1;
  const data = {
    ownerName: "",
    ownerEmail: "",
    phone: "",
    restaurantName: "",
    businessType: "Fine Dine",
    legalName: "",
    address: "",
    city: "",
    pincode: "",
    cuisineType: "Multi-Cuisine",
    openingTime: "09:00 AM",
    closingTime: "11:00 PM",
    seatingCapacity: 30,
    hasDineIn: true,
    hasTakeaway: true,
    hasDelivery: true,
    gstin: "",
    fssai: "",
    taxEnabled: true,
    taxRate: 5,
    taxLabel: "GST",
    isTaxInclusive: false,
    receiptPrefix: "RO",
    upiId: "",
    serviceChargeEnabled: false,
    serviceChargePercent: 0,
    serviceChargeLabel: "Service Charge",
    showLogo: true,
    showCustomer: true,
  };

  let restoredSession = null;

  Logger.info("RegistrationController", "Restoring authenticated owner session");
  AuthRepository.observeAuthState()
    .then(async (user) => {
      if (!user) {
        Logger.warn("RegistrationController", "No active user session; redirecting to portals.html");
        window.location.replace("portals.html");
        return;
      }
      restoredSession = await AuthRepository.resolveSession(user).catch((err) => {
        Logger.error("RegistrationController", "Failed to resolve owner session", err);
        return null;
      });
      if (!restoredSession) {
        await AuthRepository.signOut();
        window.location.replace("portals.html");
        return;
      }
      Logger.success("RegistrationController", "Owner session restored", {
        ownerName: restoredSession.name || "Owner",
        role: restoredSession.role,
      });
      data.ownerName = restoredSession.name || "";
      data.ownerEmail = restoredSession.email || "";
      data.phone = restoredSession.mobile || "";
      RegistrationView.renderStep(root, step, data);
    })
    .catch((err) => {
      Logger.error("RegistrationController", "Auth state observer failed", err);
      RegistrationView.renderStep(root, step, data);
    });

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    if (el.dataset.action === "onboard-back") {
      step = Math.max(1, step - 1);
      RegistrationView.renderStep(root, step, data);
    } else if (el.dataset.action === "onboard-logout") {
      Logger.info("RegistrationController", "Owner signed out during onboarding");
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
      window.location.href = "portals.html";
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.dataset?.form !== "onboarding") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);

    const fd = new FormData(form);
    for (const [k, v] of fd) data[k] = String(v).trim();
    if (step === 2) {
      data.seatingCapacity = Number(fd.get("seatingCapacity")) || 30;
      data.hasDineIn = fd.has("hasDineIn");
      data.hasTakeaway = fd.has("hasTakeaway");
      data.hasDelivery = fd.has("hasDelivery");
    } else if (step === 3) {
      data.taxEnabled = fd.has("taxEnabled");
      data.isTaxInclusive = fd.has("isTaxInclusive");
      data.taxRate = Number(fd.get("taxRate")) || 0;
    } else if (step === 4) {
      data.serviceChargeEnabled = fd.has("serviceChargeEnabled");
      data.serviceChargePercent = Number(fd.get("serviceChargePercent")) || 0;
      data.showLogo = fd.has("showLogo");
      data.showCustomer = fd.has("showCustomer");
    }

    if (step < 5) {
      step += 1;
      RegistrationView.renderStep(root, step, data);
      return;
    }

    const current = AuthRepository.currentUser();
    const uid = current?.uid;
    if (!uid) {
      Logger.error("RegistrationController", "User unauthenticated during setup submission");
      notify("Authentication session expired. Please sign in again.");
      window.location.href = "portals.html";
      return;
    }

    setFormBusy(form, true);
    try {
      const model = new RegistrationModel({
        ...data,
        ownerUid: uid,
        ownerFullName: data.ownerName,
        ownerMobile: data.phone || restoredSession?.mobile || "",
        restaurantId: restoredSession?.restaurantId || "",
      });

      Logger.info("RegistrationController", "Submitting registration payload...", model);
      const restaurantId = await RegistrationRepository.completeRestaurantRegistration(model);
      localStorage.setItem("restroone_restaurant_id", restaurantId);
      notify("Restaurant setup complete!");
      Logger.success("RegistrationController", "Registration complete! Opening Dashboard...");
      window.location.href = "dashboard.html";
    } catch (err) {
      Logger.error("RegistrationController", "Registration failed", err);
      ErrorHandler.setFormError(form, err);
    } finally {
      setFormBusy(form, false);
    }
  });
}

initRegistrationPage();
