/**
 * Owner Login & Sign Up Controller
 * Handles `/index.html` and `/pages/auth/signup.html` using AuthRepository & UIHelper.
 */
import { appUrl } from "../config/appPaths.js";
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
let signupResendTimer = null;

function clearSignupResendTimer() {
  if (signupResendTimer) {
    clearInterval(signupResendTimer);
    signupResendTimer = null;
  }
}

function startSignupResendCooldown(seconds = 30) {
  clearSignupResendTimer();
  const btn = document.querySelector("#signup-resend-otp-btn");
  if (!btn) return;
  let remaining = Math.max(0, Number(seconds) || 0);
  const syncLabel = () => {
    if (remaining > 0) {
      btn.disabled = true;
      btn.textContent = `Resend OTP (${remaining}s)`;
    } else {
      btn.disabled = false;
      btn.textContent = "Resend OTP";
    }
  };
  syncLabel();
  if (remaining <= 0) return;
  signupResendTimer = setInterval(() => {
    remaining -= 1;
    syncLabel();
    if (remaining <= 0) clearSignupResendTimer();
  }, 1000);
}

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
  if (page === "signup") return;
  try {
    Logger.debug("Auth", "Checking for existing authenticated session", { page });
    const user = await AuthRepository.observeAuthState();
    if (!user) {
      Logger.debug("Auth", "No active Firebase user on auth page");
      return;
    }
    const restored = await AuthRepository.resolveSession(user).catch(async (err) => {
      Logger.warn("Auth", "Existing session could not be resolved; signing out", { message: err?.message });
      await AuthRepository.signOut();
      return null;
    });
    if (restored) {
      if (restored.role === "Owner" && restored.isSetupComplete === false) {
        Logger.info("Auth", "Incomplete onboarding session detected; staying on login page");
        return;
      }
      const target = landingPageFor(restored);
      Logger.info("Auth", "Active session detected; redirecting", {
        uid: restored.uid,
        ownerName: restored.name || "Team Member",
        role: restored.role,
        sourceRole: restored.sourceRole,
        restaurantId: restored.restaurantId,
        target,
      });
      window.location.replace(target);
    }
  } catch (err) {
    Logger.debug("Auth", "redirectIfAuthenticated skipped", { message: err?.message });
    /* Stay on auth page when signed out. */
  }
}

export function bindSharedAuthEvents(portalType = "owner") {
  document.addEventListener("click", async (event) => {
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
      return;
    }
    if (action === "signup-back") {
      signupConfirmation = null;
      clearSignupResendTimer();
      clearVerifiers();
      document.querySelector("#signup-otp-form")?.classList.add("hidden");
      document.querySelector("#signup-form")?.classList.remove("hidden");
      return;
    }
    if (action === "signup-resend-otp") {
      const otpForm = document.querySelector("#signup-otp-form");
      if (!pendingSignupProfile?.mobile) {
        clearSignupResendTimer();
        document.querySelector("#signup-otp-form")?.classList.add("hidden");
        document.querySelector("#signup-form")?.classList.remove("hidden");
        notify("Please enter your mobile number again.", "error");
        return;
      }
      if (otpForm) ErrorHandler.clearFormError(otpForm);
      setFormBusy(otpForm, true);
      setAuthLoading(true, "Resending OTP");
      try {
        clearVerifiers();
        Logger.info("SignUp", "Resending Phone OTP", { mobile: pendingSignupProfile.mobile });
        signupVerifier = AuthRepository.createRecaptchaVerifier("signup-otp-recaptcha");
        await signupVerifier.render();
        signupConfirmation = await AuthRepository.signInWithPhoneNumber(pendingSignupProfile.mobile, signupVerifier);
        const codeInput = otpForm?.querySelector('input[name="code"]');
        if (codeInput) codeInput.value = "";
        startSignupResendCooldown(30);
        Logger.success("SignUp", "Phone OTP resent", { mobile: pendingSignupProfile.mobile });
        notify("OTP resent to " + PhoneFormatter.formatDisplay(pendingSignupProfile.mobile));
      } catch (err) {
        Logger.error("Auth", "signup-resend-otp failed", err);
        clearVerifiers();
        if (otpForm) ErrorHandler.setFormError(otpForm, err);
      } finally {
        setAuthLoading(false);
        setFormBusy(otpForm, false);
        const btn = document.querySelector("#signup-resend-otp-btn");
        if (btn && signupResendTimer) btn.disabled = true;
      }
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
        Logger.info("Auth", "Requesting Phone OTP", { mobile: e164, portalType });
        clearVerifiers();
        otpVerifier = AuthRepository.createRecaptchaVerifier("recaptcha-container");
        await otpVerifier.render();
        otpConfirmation = await AuthRepository.signInWithPhoneNumber(e164, otpVerifier);
        Logger.success("Auth", "Phone OTP sent", { mobile: e164 });
        openVerifyOTPModal(PhoneFormatter.formatDisplay(e164));
      } else if (action === "verify-otp") {
        const code = val("code");
        if (!otpConfirmation) throw new Error("Request a fresh OTP first");
        if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit OTP");
        Logger.info("Auth", "Verifying Phone OTP", { portalType });
        const result = await otpConfirmation.confirm(code);
        otpConfirmation = null;
        clearVerifiers();
        Logger.debug("Auth", "Phone OTP confirmed; resolving session", { uid: result.user.uid });
        let userData;
        try {
          userData = await AuthRepository.resolveSession(result.user);
          if (!["Owner", "Admin"].includes(userData.role)) {
            throw new Error("Manager and Staff accounts must log in via the Staff Login Portal.");
          }
        } catch (err) {
          Logger.error("Auth", "Phone OTP session resolution failed; signing out", err);
          await AuthRepository.signOut();
          throw err;
        }
        const target = landingPageFor(userData);
        Logger.success("Auth", "Phone OTP sign-in complete; redirecting", {
          uid: userData.uid,
          role: userData.role,
          restaurantId: userData.restaurantId,
          target,
        });
        navigating = true;
        window.location.href = target;
      } else if (action === "reset-password") {
        const email = val("email");
        if (!email.includes("@")) throw new Error("Use phone OTP to verify an existing mobile account");
        Logger.info("Auth", "Sending password reset email", { email });
        await AuthRepository.sendPasswordReset(email);
        closeModal();
        notify("Password reset email sent");
      }
    } catch (err) {
      Logger.error("Auth", `Shared auth action "${action}" failed`, err);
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
  if (page !== "signup") redirectIfAuthenticated();

  document.addEventListener("input", (event) => {
    const el = event.target;
    if (
      (el.name === "phone" && el.closest('[data-form="signup"]')) ||
      (el.name === "identifier" && el.closest('[data-form="owner-login"]'))
    ) {
      const digitsOnly = el.value.replace(/\D/g, "").slice(0, 10);
      if (el.value !== digitsOnly) el.value = digitsOnly;
    }
    if (page === "signup" && ["password", "confirm"].includes(el.name)) {
      const pw = document.querySelector("#signup-password")?.value || "";
      const cf = document.querySelector("#signup-confirm")?.value || "";
      const hint = document.querySelector("#signup-match-hint");
      if (!hint) return;
      hint.classList.remove("ok", "warn");
      if (!pw && !cf) {
        hint.textContent = "Use 8+ characters for strong account security.";
      } else if (pw.length < 8) {
        hint.textContent = `Password too short (${pw.length}/8 characters minimum)`;
        hint.classList.add("warn");
      } else if (!cf) {
        hint.textContent = "Strong length ✓ — now confirm your password";
        hint.classList.add("ok");
      } else if (pw === cf) {
        hint.textContent = "Passwords match ✓ Ready to verify OTP";
        hint.classList.add("ok");
      } else {
        hint.textContent = "Passwords do not match yet";
        hint.classList.add("warn");
      }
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
        const { e164 } = PhoneFormatter.normalize(identifier);
        if (!PhoneFormatter.isValidIndianMobile(e164)) {
          throw new Error("Enter a valid 10-digit Indian mobile number");
        }
        if (!password) throw new Error("Enter your password");
        localStorage.setItem("restroone-last-portal", "owner");
        Logger.info("Auth", "Owner sign-in attempt", {
          method: "mobile",
          identifier: e164,
        });
        const userData = await AuthRepository.loginOwnerByMobile(e164, password);
        const target = landingPageFor(userData);
        Logger.success("Auth", "Owner signed in; redirecting", {
          uid: userData.uid,
          ownerName: userData.name || "Owner",
          role: userData.role,
          sourceRole: userData.sourceRole,
          restaurantId: userData.restaurantId,
          isSetupComplete: userData.isSetupComplete,
          target,
        });
        form.querySelector('[name="password"]').value = "";
        navigating = true;
        window.location.href = target;
      } else if (action === "signup") {
        const fullName = val("fullName");
        const phone = val("phone");
        const password = val("password");
        const referredByCode = val("referralCode").toUpperCase().replace(/[^A-Z0-9-]/g, "");
        if (fullName.length < 2) throw new Error("Enter your full name");
        const formattedMobile = formatIndianMobile(phone);
        const digits10 = formattedMobile.slice(-10);
        if (password.length < 8) throw new Error("Password must be at least 8 characters");
        if (password !== val("confirm")) throw new Error("Passwords do not match");
        if (!fd.has("terms")) throw new Error("Please accept the terms of service");

        Logger.info("SignUp", "Checking if mobile number is already registered", { mobile: formattedMobile });
        if (await AuthRepository.isMobileRegistered(formattedMobile, digits10)) {
          const signInLink = document.querySelector('.portal-footer a[href*="owner-login"]');
          if (signInLink) {
            signInLink.style.fontWeight = "700";
            signInLink.style.textDecoration = "underline";
          }
          throw new Error("This mobile number is already registered. Please sign in to your account instead.");
        }

        Logger.info("SignUp", "Owner registration attempt — verifying Phone OTP first", { fullName, mobile: formattedMobile, hasReferral: Boolean(referredByCode) });
        pendingSignupProfile = { fullName, mobile: formattedMobile, digits10, email: "", password, referredByCode };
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
        startSignupResendCooldown(30);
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
          mobile: PhoneFormatter.format(result.user.phoneNumber || ""),
          digits10: String(result.user.phoneNumber || "").replace(/\D/g, "").slice(-10),
          email: "",
          password: "",
        };

        Logger.info("SignUp", "Calling registerUser Cloud Function", { mobile: profileToRegister.mobile });
        let regUser;
        let regData;
        try {
          ({ user: regUser, regData } = await AuthRepository.registerOwnerAccount({
            fullName: profileToRegister.fullName,
            e164: profileToRegister.mobile,
            digits10: profileToRegister.digits10,
            email: "",
            password: profileToRegister.password,
            referredByCode: profileToRegister.referredByCode || "",
          }));
        } catch (regErr) {
          await AuthRepository.signOut().catch(() => {});
          throw regErr;
        }
        Logger.success("SignUp", "User registered via Cloud Function", regData);

        const activeUid = regUser?.uid || regData?.uid || result.user.uid;
        try {
          await AuthRepository.saveNewOwnerProfile(activeUid, {
            fullName: profileToRegister.fullName,
            mobile: profileToRegister.mobile,
            email: "",
            referredByCode: profileToRegister.referredByCode || "",
          });
        } catch (profileErr) {
          Logger.warn("SignUp", "Client profile sync skipped; using server-created profile", {
            uid: activeUid,
            code: profileErr?.code,
            message: profileErr?.message,
          });
        }
        pendingSignupProfile = null;
        Logger.info("SignUp", "Opening 5-step onboarding wizard...");
        notify("Account verified! Let's set up your restaurant.");
        navigating = true;
        window.location.href = appUrl("pages/auth/onboarding.html");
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
