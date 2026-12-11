/**
 * Owner Login & Sign Up Controller
 * Handles `index.html` and `signup.html` using AuthRepository & UIHelper.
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
  setAuthLoading,
  setFormBusy,
} from "../views/UIHelper.js";

const page = document.body?.dataset.page || "";
let otpVerifier = null;
let otpConfirmation = null;
let signupVerifier = null;
let signupConfirmation = null;
let pendingSignupProfile = null;

function formatIndianMobile(input) {
  const cleaned = String(input || "").trim().replace(/\s+/g, "");
  if (!/^(?:\+?91)?\d{10}$/.test(cleaned)) {
    throw new Error("Enter a valid 10-digit mobile number");
  }
  return `+91${cleaned.slice(-10)}`;
}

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
      Logger.info("Auth", "Active session detected; redirecting", {
        ownerName: restored.name || "Team Member",
        role: restored.role,
      });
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
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    let navigating = false;
    setFormBusy(form, true);
    if (action !== "reset-password") {
      setAuthLoading(true, action === "verify-otp" ? "Verifying your account" : "Connecting securely");
    }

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
        navigating = true;
        window.location.href = landingPageFor(userData);
      } else if (action === "reset-password") {
        const email = val("email");
        if (!email.includes("@")) throw new Error("Use phone OTP to verify an existing mobile account");
        await AuthRepository.sendPasswordReset(email);
        closeModal();
        notify("Password reset email sent");
      }
    } catch (err) {
      setAuthLoading(false);
      clearVerifiers();
      ErrorHandler.setFormError(form, err);
    } finally {
      setFormBusy(form, false);
      if (!navigating) setAuthLoading(false);
    }
  });
}

function initOwnerAuthPages() {
  if (!["owner-login", "signup"].includes(page)) return;
  Logger.info(page === "signup" ? "SignUp" : "Auth", `Initialized ${page} page`);
  bindSharedAuthEvents("owner");
  redirectIfAuthenticated();

  document.addEventListener("input", (event) => {
    const el = event.target;
    if (
      (el.name === "phone" && el.closest('[data-form="signup"]')) ||
      (el.name === "identifier" && el.closest('[data-form="owner-login"]'))
    ) {
      const digitsOnly = el.value.replace(/\D/g, "").slice(0, 10);
      if (el.value !== digitsOnly) el.value = digitsOnly;
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!["owner-login", "signup", "verify-signup-otp"].includes(action)) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    let navigating = false;
    setFormBusy(form, true);
    setAuthLoading(
      true,
      action === "owner-login" ? "Signing in" : action === "signup" ? "Creating your account" : "Verifying your account",
    );

    try {
      if (action === "owner-login") {
        const identifier = val("identifier");
        const password = val("password");
        if (!identifier) throw new Error("Enter your 10-digit phone number");
        if (!/^\d{10}$/.test(identifier)) throw new Error("Enter a valid 10-digit phone number");
        if (!password) throw new Error("Enter your password");
        localStorage.setItem("restroone-last-portal", "owner");
        Logger.info("Auth", "Owner sign-in attempt", {
          method: "mobile",
          identifier,
        });
        const userData = await AuthRepository.loginOwnerByMobile(PhoneFormatter.format(identifier), password);
        Logger.success("Auth", "Owner signed in", {
          ownerName: userData.name || "Owner",
          role: userData.role,
        });
        form.querySelector('[name="password"]').value = "";
        navigating = true;
        window.location.href = landingPageFor(userData);
      } else if (action === "signup") {
        const fullName = val("fullName");
        const phone = val("phone");
        const password = val("password");
        if (fullName.length < 2) throw new Error("Enter your full name");
        const formattedMobile = formatIndianMobile(phone);
        const digits10 = formattedMobile.slice(-10);
        if (password.length < 8) throw new Error("Password must be at least 8 characters");
        if (password !== val("confirm")) throw new Error("Passwords do not match");
        if (!fd.has("terms")) throw new Error("Please accept the terms of service");

        Logger.info("SignUp", "Checking if mobile number is already registered", { mobile: formattedMobile });
        if (await AuthRepository.isMobileRegistered(formattedMobile, digits10)) {
          throw new Error("This mobile number is already registered.");
        }

        Logger.info("SignUp", "Owner registration attempt — verifying Phone OTP first", { fullName, mobile: formattedMobile });
        pendingSignupProfile = { fullName, mobile: formattedMobile, digits10, email: "", password };
        clearVerifiers();
        Logger.info("SignUp", "Initializing reCAPTCHA and sending Phone OTP", { mobile: formattedMobile });
        signupVerifier = AuthRepository.createRecaptchaVerifier("signup-recaptcha");
        await signupVerifier.render();
        signupConfirmation = await AuthRepository.signInWithPhoneNumber(formattedMobile, signupVerifier);
        Logger.success("SignUp", "Phone OTP sent", { mobile: formattedMobile });

        form.classList.add("hidden");
        const otpForm = document.querySelector("#signup-otp-form");
        if (otpForm) otpForm.classList.remove("hidden");
        const phoneLabel = document.querySelector("#signup-otp-phone");
        if (phoneLabel) phoneLabel.textContent = PhoneFormatter.formatDisplay(formattedMobile);
        notify("OTP sent to " + PhoneFormatter.formatDisplay(formattedMobile));
      } else if (action === "verify-signup-otp") {
        const code = val("code");
        if (!signupConfirmation) throw new Error("Request a fresh OTP first");
        if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit OTP");

        Logger.info("SignUp", "Verifying 6-digit signup OTP");
        const result = await signupConfirmation.confirm(code);
        signupConfirmation = null;
        clearVerifiers();
        Logger.success("SignUp", "Phone OTP verified successfully!", { uid: result.user.uid });

        const profileToRegister = pendingSignupProfile || {
          fullName: result.user.displayName || "",
          mobile: result.user.phoneNumber || "",
          digits10: String(result.user.phoneNumber || "").replace(/\D/g, "").slice(-10),
          email: "",
          password: "",
        };

        Logger.info("SignUp", "Calling registerUser Cloud Function", { mobile: profileToRegister.mobile });
        let regData;
        try {
          ({ regData } = await AuthRepository.registerOwnerAccount({
            fullName: profileToRegister.fullName,
            e164: profileToRegister.mobile,
            digits10: profileToRegister.digits10,
            email: "",
            password: profileToRegister.password,
          }));
        } catch (regErr) {
          await AuthRepository.signOut().catch(() => {});
          throw regErr;
        }
        Logger.success("SignUp", "User registered via Cloud Function", regData);

        await AuthRepository.saveNewOwnerProfile(result.user.uid, {
          fullName: profileToRegister.fullName,
          mobile: profileToRegister.mobile,
          email: "",
        });
        pendingSignupProfile = null;
        Logger.info("SignUp", "Opening 5-step onboarding wizard...");
        notify("Account verified! Let's set up your restaurant.");
        navigating = true;
        window.location.href = "onboarding.html";
      }
    } catch (err) {
      setAuthLoading(false);
      Logger.error("Auth", `${action} failed`, err);
      clearVerifiers();
      ErrorHandler.setFormError(form, err);
    } finally {
      setFormBusy(form, false);
      if (!navigating) setAuthLoading(false);
    }
  });
}

initOwnerAuthPages();
