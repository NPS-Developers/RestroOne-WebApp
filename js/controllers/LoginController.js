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
} from "../views/UIHelper.js";

const page = document.body?.dataset.page || "";
let otpVerifier = null;
let otpConfirmation = null;
let signupVerifier = null;
let signupConfirmation = null;
let pendingSignupProfile = null;

function formatIndianMobile(input) {
  const digits = String(input || "").replace(/\D/g, "");
  const clean = digits.length > 10 ? digits.slice(-10) : digits;
  if (clean.length !== 10) throw new Error("Enter a valid 10-digit mobile number");
  return `+91${clean}`;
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

function initOwnerAuthPages() {
  if (!["owner-login", "signup"].includes(page)) return;
  Logger.info(page === "signup" ? "SignUp" : "Auth", `Initialized ${page} page`);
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
        const formattedMobile = formatIndianMobile(phone);
        const digits10 = formattedMobile.slice(-10);
        if (!email.includes("@")) throw new Error("Enter a valid email address");
        if (password.length < 8) throw new Error("Password must be at least 8 characters");
        if (password !== val("confirm")) throw new Error("Passwords do not match");
        if (!fd.has("terms")) throw new Error("Please accept the terms of service");

        Logger.info("SignUp", "Owner registration attempt — verifying Phone OTP first", { email, mobile: formattedMobile });
        pendingSignupProfile = { fullName, mobile: formattedMobile, digits10, email, password };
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
          email: result.user.email || "",
          password: "",
        };

        Logger.info("SignUp", "Calling registerUser Cloud Function", { mobile: profileToRegister.mobile });
        const { regData } = await AuthRepository.registerOwnerAccount({
          fullName: profileToRegister.fullName,
          e164: profileToRegister.mobile,
          digits10: profileToRegister.digits10,
          email: profileToRegister.email,
          password: profileToRegister.password,
        });
        Logger.success("SignUp", "User registered via Cloud Function", regData);

        await AuthRepository.saveNewOwnerProfile(result.user.uid, {
          fullName: profileToRegister.fullName,
          mobile: profileToRegister.mobile,
          email: profileToRegister.email,
        });
        pendingSignupProfile = null;
        Logger.info("SignUp", "Opening 5-step onboarding wizard...");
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
