/**
 * Restaurant Registration & 5-Step Onboarding Wizard Controller (`onboarding.html`)
 */
import { RegistrationModel } from "../models/RegistrationModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { RegistrationRepository } from "../repo/RegistrationRepository.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { notify, renderOnboardingWizard } from "../views/UIHelper.js";

function initRegistrationPage() {
  if (document.body?.dataset.page !== "onboarding") return;
  const root = document.querySelector("#onboarding-root");
  if (!root) return;

  Logger.info("Onboarding", "Onboarding wizard page initialized");

  let step = 1;
  const data = {
    ownerName: "",
    restaurantName: "",
    ownerEmail: "",
    phone: "",
    address: "",
    gstin: "",
    fssai: "",
    taxEnabled: true,
    taxRate: 5,
    receiptPrefix: "RO",
    upiId: "",
    showLogo: true,
    showCustomer: true,
  };

  const titles = [
    "Owner & Restaurant",
    "Contact & Address",
    "Tax & Compliance",
    "Billing Preferences",
    "Review & Launch",
  ];

  let restoredSession = null;

  Logger.info("Onboarding", "Restoring authenticated owner session");
  AuthRepository.observeAuthState()
    .then(async (user) => {
      if (!user) {
        Logger.warn("Onboarding", "No active user session; redirecting to portals.html");
        window.location.replace("portals.html");
        return;
      }
      restoredSession = await AuthRepository.resolveSession(user).catch((err) => {
        Logger.error("Onboarding", "Failed to resolve owner session", err);
        return null;
      });
      if (!restoredSession) {
        await AuthRepository.signOut();
        window.location.replace("portals.html");
        return;
      }
      Logger.success("Onboarding", "Owner session restored", {
        uid: user.uid,
        role: restoredSession.role,
        restaurantId: restoredSession.restaurantId || "(new)",
      });
      data.ownerName = restoredSession.name || "";
      data.ownerEmail = restoredSession.email || "";
      data.phone = restoredSession.mobile || "";
      Logger.info("Onboarding", `Rendering wizard step ${step} of 5`, { title: titles[step - 1] });
      renderOnboardingWizard(root, step, titles, data);
    })
    .catch((err) => {
      Logger.error("Onboarding", "Auth state observer failed", err);
      renderOnboardingWizard(root, step, titles, data);
    });

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    if (el.dataset.action === "onboard-back") {
      step = Math.max(1, step - 1);
      Logger.info("Onboarding", `Navigated back to step ${step} of 5`, { title: titles[step - 1] });
      renderOnboardingWizard(root, step, titles, data);
    } else if (el.dataset.action === "onboard-logout") {
      Logger.info("Onboarding", "Owner signed out during onboarding");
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
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    for (const [k, v] of fd) data[k] = String(v).trim();
    if (step === 3) {
      data.taxEnabled = fd.has("taxEnabled");
      data.taxRate = Number(fd.get("taxRate"));
    }
    if (step === 4) {
      data.showLogo = fd.has("showLogo");
      data.showCustomer = fd.has("showCustomer");
    }

    try {
      if (step < 5) {
        Logger.info("Onboarding", `Completed step ${step} of 5`, { title: titles[step - 1] });
        step += 1;
        Logger.info("Onboarding", `Rendering wizard step ${step} of 5`, { title: titles[step - 1] });
        renderOnboardingWizard(root, step, titles, data);
      } else {
        const current = AuthRepository.currentUser();
        const uid = current?.uid;
        if (!uid) {
          Logger.error("Onboarding", "User unauthenticated during setup submission");
          notify("Authentication session expired. Please sign in again.");
          window.location.href = "portals.html";
          return;
        }

        const registrationModel = new RegistrationModel({
          ...data,
          ownerUid: uid,
          ownerFullName: data.ownerName,
          ownerMobile: data.phone || restoredSession?.mobile || "",
          restaurantId: restoredSession?.restaurantId || "",
        });

        Logger.info("Onboarding", "Completing restaurant setup...", { uid, restaurantName: registrationModel.restaurantName });
        const newRestaurantId = await RegistrationRepository.completeRestaurantRegistration(registrationModel);

        localStorage.setItem("restroone_restaurant_id", newRestaurantId);
        notify("Restaurant setup complete!");
        Logger.info("Onboarding", "Redirecting to Manager Dashboard...");
        window.location.href = "dashboard.html";
      }
    } catch (err) {
      Logger.error("Onboarding", "Onboarding submission failed", err);
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

initRegistrationPage();
