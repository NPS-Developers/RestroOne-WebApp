/**
 * Legal & Support Pages Controller
 * Handles `delete-account.html` OTP verification + backend submission and `support.html`.
 */
import { ErrorHandler } from "../js/utils/ErrorHandler.js";
import { Logger } from "../js/utils/Logger.js";
import { setFormBusy } from "../js/views/UIHelper.js";
import { LegalRepository } from "./LegalRepository.js";

function formatIndianMobile(input) {
  const cleaned = String(input || "").trim().replace(/\s+/g, "");
  if (!/^(?:\+?91)?\d{10}$/.test(cleaned)) {
    throw new Error("Enter a valid 10-digit registered mobile number");
  }
  return `+91${cleaned.slice(-10)}`;
}

function initDeleteAccountPage() {
  const form = document.querySelector("#delete-account-form");
  const otpForm = document.querySelector("#delete-otp-form");
  const confirmationBox = document.querySelector("#delete-confirmation-box");
  if (!form || !otpForm || !confirmationBox) return;

  Logger.info("Legal", "Delete Account page initialized");

  let recaptchaVerifier = null;
  let otpConfirmation = null;
  let pendingRequest = null;

  const clearVerifier = () => {
    if (recaptchaVerifier) {
      try {
        recaptchaVerifier.clear();
      } catch {
        /* ignore */
      }
      recaptchaVerifier = null;
    }
  };

  form.addEventListener("input", (event) => {
    const el = event.target;
    if (el.name === "mobile") {
      const digitsOnly = el.value.replace(/\D/g, "").slice(0, 10);
      if (el.value !== digitsOnly) el.value = digitsOnly;
    }
  });

  const showConfirmation = (res) => {
    form.classList.add("hidden");
    otpForm.classList.add("hidden");
    confirmationBox.classList.remove("hidden");
    const refEl = document.querySelector("#delete-ref-id");
    const dateEl = document.querySelector("#delete-submitted-date");
    if (refEl) refEl.textContent = res.referenceId;
    if (dateEl) {
      dateEl.textContent = new Date(res.submittedAt).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Kolkata",
      });
    }
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    setFormBusy(form, true);

    try {
      const mobile = formatIndianMobile(val("mobile"));
      const staffId = val("staffId");
      const accountType = val("accountType");
      const restaurantIdentifier = val("restaurantIdentifier");
      const reason = val("reason");
      const contactEmail = val("contactEmail");

      if (!accountType) throw new Error("Select your account type");
      if (contactEmail && !contactEmail.includes("@")) throw new Error("Enter a valid contact email");

      pendingRequest = {
        mobile,
        staffId,
        accountType,
        restaurantIdentifier,
        reason,
        contactEmail,
      };

      const currentUser = LegalRepository.currentUser();
      if (currentUser?.phoneNumber === mobile) {
        Logger.info("Legal", "Authenticated session matches requested mobile; submitting deletion request");
        const res = await LegalRepository.submitDeletionRequest(pendingRequest);
        showConfirmation(res);
        return;
      }

      Logger.info("Legal", "Sending OTP for deletion identity verification", { mobile, accountType });
      clearVerifier();
      recaptchaVerifier = LegalRepository.createRecaptchaVerifier("delete-recaptcha");
      await recaptchaVerifier.render();
      otpConfirmation = await LegalRepository.sendOtp(mobile, recaptchaVerifier);
      Logger.success("Legal", "Verification OTP sent", { mobile });

      form.classList.add("hidden");
      otpForm.classList.remove("hidden");
      const phoneLabel = document.querySelector("#delete-otp-phone");
      if (phoneLabel) phoneLabel.textContent = mobile;
      ErrorHandler.showToast("OTP sent to " + mobile);
    } catch (err) {
      Logger.error("Legal", "Deletion request initiation failed", err);
      clearVerifier();
      ErrorHandler.setFormError(form, err);
    } finally {
      setFormBusy(form, false);
    }
  });

  otpForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    ErrorHandler.clearFormError(otpForm);
    const fd = new FormData(otpForm);
    const code = String(fd.get("otp") || "").trim();
    setFormBusy(otpForm, true);

    try {
      if (!otpConfirmation || !pendingRequest) throw new Error("Please submit the deletion form first");
      if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit OTP");

      Logger.info("Legal", "Confirming deletion verification OTP");
      await otpConfirmation.confirm(code);
      otpConfirmation = null;
      clearVerifier();

      const res = await LegalRepository.submitDeletionRequest(pendingRequest);
      pendingRequest = null;
      showConfirmation(res);
      ErrorHandler.showToast("Deletion request submitted");
    } catch (err) {
      Logger.error("Legal", "Deletion OTP verification or submission failed", err);
      clearVerifier();
      ErrorHandler.setFormError(otpForm, err);
    } finally {
      setFormBusy(otpForm, false);
    }
  });
}

function initLegalPages() {
  const page = document.body?.dataset.page || "";
  Logger.info("Legal", "Legal/Support page initialized", { page });
  if (page === "delete-account") {
    initDeleteAccountPage();
  }
}

initLegalPages();
