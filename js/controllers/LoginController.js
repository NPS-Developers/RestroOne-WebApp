/**
 * Owner Login, Sign Up, Phone OTP & Onboarding Controller
 * Handles `index.html`, `signup.html`, and `onboarding.html` using AuthRepository & UIHelper.
 */
import { AuthRepository } from "../repo/AuthRepository.js";
import { landingPageFor } from "../models/UserModel.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { PhoneFormatter } from "../utils/PhoneFormatter.js";
import {
  closeModal,
  notify,
  openPhoneOTPModal,
  openResetPasswordModal,
  openVerifyOTPModal,
  renderOnboardingWizard,
} from "../views/UIHelper.js";

const page = document.body?.dataset.page || "";
let otpVerifier = null;
let otpConfirmation = null;
let signupVerifier = null;
let signupConfirmation = null;
let pendingSignupProfile = null;

function clearVerifiers() {
  if (otpVerifier) {
    try { otpVerifier.clear(); } catch { /* ignore */ }
    otpVerifier = null;
  }
  if (signupVerifier) {
    try { signupVerifier.clear(); } catch { /* ignore */ }
    signupVerifier = null;
  }
}

export async function redirectIfAuthenticated() {
  try {
    const user = await AuthRepository.observeAuthState();
    if (!user) return;
    const restored = await AuthRepository.resolveSession(user).catch(async () => {
      await AuthRepository.signOut();
      return null;
    });
    if (restored) {
      window.location.replace(landingPageFor(restored));
    }
  } catch {
    /* Stay on auth page when signed out. */
  }
}

export function bindSharedAuthEvents(portalType = "owner") {
  document.addEventListener("click", (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    if (action === "close") {
      closeModal();
      return;
    }
    if (action === "toggle-password") {
      const input = el.parentElement?.querySelector("input");
      if (input) input.type = input.type === "password" ? "text" : "password";
      return;
    }
    if (action === "phone-otp") {
      localStorage.setItem("restroone-last-portal", portalType);
      openPhoneOTPModal();
      return;
    }
    if (action === "forgot-password") {
      openResetPasswordModal();
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!["request-otp", "verify-otp", "reset-password"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();

    try {
      if (action === "request-otp") {
        const { e164 } = PhoneFormatter.normalize(val("phone"));
        clearVerifiers();
        otpVerifier = AuthRepository.createRecaptchaVerifier("recaptcha-container");
        await otpVerifier.render();
        otpConfirmation = await AuthRepository.signInWithPhoneNumber(e164, otpVerifier);
        openVerifyOTPModal(PhoneFormatter.formatDisplay(e164));
      } else if (action === "verify-otp") {
        const code = val("code");
        if (!otpConfirmation) throw new Error("Request a fresh OTP first");
        if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit OTP");
        const result = await otpConfirmation.confirm(code);
        otpConfirmation = null;
        clearVerifiers();
        let userData;
        try {
          userData = await AuthRepository.resolveSession(result.user);
        } catch (err) {
          await AuthRepository.signOut();
          throw err;
        }
        window.location.href = landingPageFor(userData);
      } else if (action === "reset-password") {
        const email = val("email");
        if (!email.includes("@")) throw new Error("Use phone OTP to verify an existing mobile account");
        await AuthRepository.sendPasswordReset(email);
        closeModal();
        notify("Password reset email sent");
      }
    } catch (err) {
      clearVerifiers();
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

function initOnboardingPage() {
  const root = document.querySelector("#onboarding-root");
  if (!root) return;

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

  AuthRepository.observeAuthState()
    .then(async (user) => {
      if (!user) {
        window.location.replace("index.html");
        return;
      }
      restoredSession = await AuthRepository.resolveSession(user).catch(() => null);
      if (!restoredSession) {
        await AuthRepository.signOut();
        window.location.replace("index.html");
        return;
      }
      data.ownerName = restoredSession.name || "";
      data.ownerEmail = restoredSession.email || "";
      data.phone = restoredSession.mobile || "";
      renderOnboardingWizard(root, step, titles, data);
    })
    .catch(() => renderOnboardingWizard(root, step, titles, data));

  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el) return;
    if (el.dataset.action === "onboard-back") {
      step = Math.max(1, step - 1);
      renderOnboardingWizard(root, step, titles, data);
    } else if (el.dataset.action === "onboard-logout") {
      await AuthRepository.signOut();
      localStorage.removeItem("restroone_staff_permissions");
      window.location.href = "index.html";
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
        step += 1;
        renderOnboardingWizard(root, step, titles, data);
      } else {
        const current = AuthRepository.currentUser();
        const uid = current?.uid;
        const rid = restoredSession?.restaurantId || uid;
        if (!uid || !rid) throw new Error("Sign in again to complete restaurant setup.");
        await AuthRepository.completeRestaurantOnboarding(uid, rid, data);
        notify("Restaurant setup complete!");
        window.location.href = "dashboard.html";
      }
    } catch (err) {
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

function initOwnerAuthPages() {
  if (page === "onboarding") {
    initOnboardingPage();
    return;
  }
  if (!["owner-login", "signup"].includes(page)) return;
  bindSharedAuthEvents("owner");
  redirectIfAuthenticated();

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!["owner-login", "signup", "verify-signup-otp"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();

    try {
      if (action === "owner-login") {
        const identifier = val("identifier");
        const password = val("password");
        if (!identifier) throw new Error("Enter your mobile number or email");
        if (!password) throw new Error("Enter your password");
        localStorage.setItem("restroone-last-portal", "owner");
        Logger.info("Auth", "Owner sign-in attempt", { method: identifier.includes("@") ? "email" : "mobile" });
        const userData = identifier.includes("@")
          ? await AuthRepository.loginWithEmail(identifier, password)
          : await AuthRepository.loginOwnerByMobile(PhoneFormatter.format(identifier), password);
        Logger.success("Auth", "Owner signed in", { uid: userData.uid, role: userData.role, restaurantId: userData.restaurantId });
        form.querySelector('[name="password"]').value = "";
        window.location.href = landingPageFor(userData);
      } else if (action === "signup") {
        const fullName = val("fullName");
        const phone = val("phone");
        const email = val("email");
        const password = val("password");
        if (fullName.length < 2) throw new Error("Enter your full name");
        const { digits10, e164 } = PhoneFormatter.normalize(phone);
        if (!PhoneFormatter.isValidIndianMobile(digits10)) throw new Error("Enter a valid 10-digit mobile number");
        if (!email.includes("@")) throw new Error("Enter a valid email address");
        if (password.length < 8) throw new Error("Password must be at least 8 characters");
        if (password !== val("confirm")) throw new Error("Passwords do not match");
        if (!fd.has("terms")) throw new Error("Please accept the terms of service");

        Logger.info("SignUp", "Owner registration attempt", { email, mobile: e164 });
        const { user, regData } = await AuthRepository.registerOwnerAccount({ fullName, e164, digits10, email, password });
        Logger.success("SignUp", "User credentials registered via Cloud Function", regData);
        pendingSignupProfile = { fullName, mobile: e164, email };
        clearVerifiers();
        Logger.info("SignUp", "Initializing reCAPTCHA and sending Phone OTP", { mobile: e164 });
        signupVerifier = AuthRepository.createRecaptchaVerifier("signup-recaptcha");
        await signupVerifier.render();
        signupConfirmation = await AuthRepository.linkPhoneNumber(user, e164, signupVerifier);
        Logger.success("SignUp", "Phone OTP sent", { mobile: e164 });

        form.classList.add("hidden");
        const otpForm = document.querySelector("#signup-otp-form");
        if (otpForm) otpForm.classList.remove("hidden");
        const phoneLabel = document.querySelector("#signup-otp-phone");
        if (phoneLabel) phoneLabel.textContent = PhoneFormatter.formatDisplay(e164);
        notify("OTP sent to " + PhoneFormatter.formatDisplay(e164));
      } else if (action === "verify-signup-otp") {
        const code = val("code");
        if (!signupConfirmation) throw new Error("Request a fresh OTP first");
        if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit OTP");
        Logger.info("SignUp", "Verifying 6-digit signup OTP");
        const result = await signupConfirmation.confirm(code);
        signupConfirmation = null;
        clearVerifiers();
        await AuthRepository.saveNewOwnerProfile(result.user.uid, {
          fullName: pendingSignupProfile?.fullName || result.user.displayName || "",
          mobile: pendingSignupProfile?.mobile || result.user.phoneNumber || "",
          email: pendingSignupProfile?.email || result.user.email || "",
        });
        pendingSignupProfile = null;
        Logger.info("SignUp", "New owner registered successfully! Opening Onboarding Wizard...");
        notify("Account verified! Let's set up your restaurant.");
        window.location.href = "onboarding.html";
      }
    } catch (err) {
      Logger.error("Auth", `${action} failed`, err);
      clearVerifiers();
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

initOwnerAuthPages();
