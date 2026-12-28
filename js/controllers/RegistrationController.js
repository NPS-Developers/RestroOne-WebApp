/**
 * Restaurant Registration & 5-Step Onboarding Wizard Controller (`/pages/auth/onboarding.html`)
 */
import { appUrl } from "../config/appPaths.js";
import { RegistrationModel } from "../models/RegistrationModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { RegistrationRepository } from "../repo/RegistrationRepository.js";
import { StorageService } from "../services/StorageService.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { PhoneFormatter } from "../utils/PhoneFormatter.js";
import { SessionCache } from "../utils/SessionCache.js";
import { RegistrationView } from "../views/RegistrationView.js";
import { notify, setFormBusy } from "../views/UIHelper.js";

function validateTenDigitPhone(value, label) {
  const digits = String(value || "").replace(/\D/g, "");
  const clean = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  if (!/^\d{10}$/.test(clean)) {
    throw new Error(`Enter a valid 10-digit ${label}`);
  }
  return PhoneFormatter.format(clean);
}

function initRegistrationPage() {
  if (document.body?.dataset.page !== "onboarding") return;
  const root = document.querySelector("#onboarding-root");
  if (!root) return;

  Logger.info("RegistrationController", "Initializing 5-Step Registration Controller");

  let step = 1;
  let logoPreviewUrl = "";
  const data = {
    ownerFullName: "",
    ownerEmail: "",
    ownerMobile: "",
    restaurantName: "",
    businessType: "Restaurant",
    legalName: "",
    displayName: "",
    address: "",
    landmark: "",
    city: "",
    state: "",
    country: "India",
    pinCode: "",
    contactNumber: "",
    contactEmail: "",
    whatsappNumber: "",
    gstNumber: "",
    panNumber: "",
    chargeTaxOnBills: true,
    defaultTaxRate: 5.0,
    priceIncludesTax: false,
    taxLabel: "GST",
    fssaiNumber: "",
    fssaiExpiryDate: "",
    restaurantLogoUri: "",
    logoFile: null,
    showLogoOnReceipts: true,
    seatingCapacity: "40",
    openDays: "7 / 7",
    timezone: "Asia/Kolkata",
    receiptPrefix: "RO",
    showCustomer: true,
  };

  let restoredSession = null;

  Logger.info("RegistrationController", "Restoring authenticated owner session");
  AuthRepository.observeAuthState()
    .then(async (user) => {
      if (!user) {
        Logger.warn("RegistrationController", "No active user session; redirecting to portals.html");
        window.location.replace(appUrl("pages/auth/portals.html"));
        return;
      }
      restoredSession = await AuthRepository.resolveSession(user).catch((err) => {
        Logger.error("RegistrationController", "Failed to resolve owner session", err);
        return null;
      });
      if (!restoredSession) {
        await AuthRepository.signOut();
        window.location.replace(appUrl("pages/auth/portals.html"));
        return;
      }
      Logger.success("RegistrationController", "Owner session restored", {
        ownerName: restoredSession.name || "Owner",
        role: restoredSession.role,
      });
      data.ownerFullName = restoredSession.name || "";
      data.ownerEmail = restoredSession.email || "";
      data.ownerMobile = PhoneFormatter.format(restoredSession.mobile || "");
      data.contactNumber = data.contactNumber || data.ownerMobile;
      data.contactEmail = data.contactEmail || data.ownerEmail;
      RegistrationView.renderStep(root, step, data, logoPreviewUrl);
    })
    .catch((err) => {
      Logger.error("RegistrationController", "Auth state observer failed", err);
      RegistrationView.renderStep(root, step, data, logoPreviewUrl);
    });

  document.addEventListener("change", async (event) => {
    const el = event.target;
    if (el.id !== "restaurantLogoFile") return;
    const file = el.files?.[0];
    if (!file) return;
    try {
      const croppedBlob = await StorageService.cropImageSquare(file, 256);
      if (logoPreviewUrl) URL.revokeObjectURL(logoPreviewUrl);
      logoPreviewUrl = URL.createObjectURL(croppedBlob);
      data.logoFile = file;
      const img = document.querySelector("#onboarding-logo-preview");
      if (img) img.src = logoPreviewUrl;
      Logger.info("RegistrationController", "Logo cropped 1:1 for preview", { name: file.name });
    } catch (err) {
      notify(ErrorHandler.format(err));
      el.value = "";
    }
  });

  const snapshotCurrentForm = () => {
    const form = document.querySelector("#onboarding-form");
    if (!form) return;
    const fd = new FormData(form);
    for (const [k, v] of fd) {
      if (k !== "restaurantLogoFile") data[k] = String(v).trim();
    }
    if (step === 3) {
      data.chargeTaxOnBills = fd.has("chargeTaxOnBills");
      data.priceIncludesTax = fd.has("priceIncludesTax");
    } else if (step === 4) {
      data.showLogoOnReceipts = fd.has("showLogoOnReceipts");
      data.showCustomer = fd.has("showCustomer");
    }
  };

  document.addEventListener("input", (event) => {
    const el = event.target;
    if (el.id === "gstNumber" || el.id === "panNumber") {
      el.value = el.value.toUpperCase();
    } else if (el.id === "pinCode" || el.id === "fssaiNumber") {
      el.value = el.value.replace(/\D/g, "");
    }
  });

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    if (action === "onboard-back") {
      snapshotCurrentForm();
      step = Math.max(1, step - 1);
      RegistrationView.renderStep(root, step, data, logoPreviewUrl);
    } else if (action === "onboard-jump") {
      snapshotCurrentForm();
      const targetStep = Number(el.dataset.id);
      if (targetStep >= 1 && targetStep <= 4) {
        step = targetStep;
        RegistrationView.renderStep(root, step, data, logoPreviewUrl);
      }
    } else if (action === "set-tax-slab") {
      const rate = Number(el.dataset.id);
      data.defaultTaxRate = rate;
      const input = document.querySelector("#defaultTaxRate");
      if (input) input.value = String(rate);
      el.closest(".tax-preset-row")?.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === el));
    } else if (action === "onboard-logout") {
      Logger.info("RegistrationController", "Owner signed out during onboarding");
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
      window.location.href = appUrl("pages/auth/portals.html");
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    if (form.dataset?.form !== "onboarding") return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);

    const fd = new FormData(form);
    for (const [k, v] of fd) {
      if (k !== "restaurantLogoFile") data[k] = String(v).trim();
    }

    try {
      if (step === 1) {
        if (restoredSession?.mobile) {
          data.ownerMobile = PhoneFormatter.format(restoredSession.mobile);
        }
        data.ownerMobile = validateTenDigitPhone(data.ownerMobile, "owner mobile number");
        if (!data.ownerEmail.includes("@")) throw new Error("Enter a valid owner email address");
        data.displayName = data.displayName || data.restaurantName;
        data.contactNumber = data.contactNumber || data.ownerMobile;
        data.contactEmail = data.contactEmail || data.ownerEmail;
      } else if (step === 2) {
        if (!/^\d{6}$/.test(data.pinCode)) throw new Error("Enter a valid 6-digit PIN code");
        data.contactNumber = validateTenDigitPhone(data.contactNumber, "outlet contact number");
        if (data.whatsappNumber) {
          data.whatsappNumber = validateTenDigitPhone(data.whatsappNumber, "WhatsApp number");
        }
      } else if (step === 3) {
        data.gstNumber = data.gstNumber.toUpperCase();
        data.panNumber = data.panNumber.toUpperCase();
        if (data.gstNumber && data.gstNumber.length !== 15) throw new Error("GST Number must be 15 characters");
        if (data.panNumber && data.panNumber.length !== 10) throw new Error("PAN Number must be 10 characters");
        if (data.fssaiNumber && !/^\d{14}$/.test(data.fssaiNumber)) throw new Error("FSSAI Number must be 14 digits");
        data.chargeTaxOnBills = fd.has("chargeTaxOnBills");
        data.priceIncludesTax = fd.has("priceIncludesTax");
        data.defaultTaxRate = Number(fd.get("defaultTaxRate"));
        if (!Number.isFinite(data.defaultTaxRate) || data.defaultTaxRate < 0 || data.defaultTaxRate > 100) {
          throw new Error("Enter a valid tax rate between 0 and 100");
        }
      } else if (step === 4) {
        data.showLogoOnReceipts = fd.has("showLogoOnReceipts");
        data.showCustomer = fd.has("showCustomer");
      }

      if (step < 5) {
        step += 1;
        RegistrationView.renderStep(root, step, data, logoPreviewUrl);
        return;
      }

      const current = AuthRepository.currentUser();
      const uid = current?.uid;
      if (!uid) {
        Logger.error("RegistrationController", "User unauthenticated during setup submission");
        notify("Authentication session expired. Please sign in again.");
        window.location.href = appUrl("pages/auth/portals.html");
        return;
      }

      setFormBusy(form, true);
      const model = new RegistrationModel({
        ...data,
        ownerUid: uid,
        restaurantId: restoredSession?.restaurantId || "",
      });

      Logger.info("RegistrationController", "Submitting registration payload...", model);
      const restaurantId = await RegistrationRepository.completeRestaurantRegistration(model);
      SessionCache.clearAll();
      localStorage.setItem("restroone_restaurant_id", restaurantId);
      notify("Restaurant setup complete!");
      Logger.success("RegistrationController", "Registration complete! Opening Dashboard...");
      window.location.href = appUrl("pages/admin/dashboard.html");
    } catch (err) {
      Logger.error("RegistrationController", "Registration failed", err);
      ErrorHandler.setFormError(form, err);
    } finally {
      setFormBusy(form, false);
    }
  });
}

initRegistrationPage();
