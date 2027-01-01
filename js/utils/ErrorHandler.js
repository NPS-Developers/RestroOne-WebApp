/**
 * User-Friendly Error Formatter & UI Notification Helpers
 */
const CODE_MESSAGES = {
  "auth/invalid-credential": "Invalid login credentials. Check your mobile, email, or password.",
  "auth/wrong-password": "Incorrect password. Please try again.",
  "auth/user-not-found": "No account found with these credentials.",
  "auth/user-disabled": "This account has been disabled.",
  "auth/email-already-in-use": "An account with this mobile number or email already exists.",
  "auth/weak-password": "Password must be at least 8 characters long.",
  "auth/invalid-verification-code": "Invalid 6-digit OTP code. Please check and try again.",
  "auth/code-expired": "This OTP has expired. Request a new code.",
  "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
  "auth/network-request-failed": "Network error. Check your internet connection.",
  "permission-denied": "Access denied by Firestore security rules.",
  "functions/unauthenticated": "Please sign in again to continue.",
  "functions/permission-denied": "Your account does not have permission for this action.",
  "functions/not-found": "Requested backend authentication service was not found.",
  "functions/internal": "Something went wrong on the server. Please check your details and try again.",
  SUBSCRIPTION_EXPIRED: "Your restaurant's subscription pass has expired. Please upgrade to continue.",
};

let toastTimer;

export class ErrorHandler {
  static format(error) {
    if (!error) return "Something went wrong. Please try again.";
    if (error.isSubscriptionExpired || String(error.message || "").toUpperCase().includes("SUBSCRIPTION_EXPIRED")) {
      return CODE_MESSAGES.SUBSCRIPTION_EXPIRED;
    }
    const code = String(error.code || "").trim();
    const msg = String(error.message || "").replace(/^Firebase:\s*/i, "").trim();
    if (code === "functions/not-found" && msg && !/^not[-_ ]?found$/i.test(msg)) {
      return msg;
    }
    if (code === "functions/unauthenticated" && msg && !/^unauthenticated$/i.test(msg)) {
      return msg;
    }
    if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code];
    return msg || String(error).trim() || "Something went wrong. Please try again.";
  }

  static showToast(message) {
    const el = document.querySelector("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("visible"), 3500);
  }

  static setFormError(form, error) {
    const target = form?.querySelector("[data-form-error]");
    const text = ErrorHandler.format(error);
    if (target) target.textContent = text;
    else ErrorHandler.showToast(text);
  }

  static clearFormError(form) {
    const target = form?.querySelector("[data-form-error]");
    if (target) target.textContent = "";
  }
}
