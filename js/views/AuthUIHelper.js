/**
 * Authentication UI Helpers, OTP Modals, Onboarding Wizard & Role Route Guard
 */
import { appUrl } from "../config/appPaths.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { getLandingPageForRole, isPageAllowedForRole } from "../services/AuthService.js";
import { Logger } from "../utils/Logger.js";
import { showModal } from "./ModalManager.js";
import { esc, notify } from "./UIPrimitives.js";

export function loginRedirectUrl() {
  return appUrl("pages/auth/portals.html");
}

/**
 * Disables or re-enables all inputs, selects, textareas, and buttons inside a form during async submission.
 * @param {HTMLFormElement|null} form
 * @param {boolean} busy
 */
export function setFormBusy(form, busy) {
  if (!form) return;
  form.setAttribute("aria-busy", busy ? "true" : "false");
  for (const el of form.querySelectorAll("input, select, textarea, button")) {
    if (busy) {
      el.dataset.wasDisabled = el.disabled ? "1" : "";
      el.disabled = true;
    } else {
      el.disabled = el.dataset.wasDisabled === "1";
      delete el.dataset.wasDisabled;
    }
  }
}

let authLoaderImage = null;
let authLoaderImageVisibility = "";

export function setAuthLoading(busy, message = "Please wait") {
  let overlay = document.querySelector("#auth-loading-overlay");
  if (!busy) {
    overlay?.remove();
    if (authLoaderImage) authLoaderImage.style.visibility = authLoaderImageVisibility;
    authLoaderImage = null;
    authLoaderImageVisibility = "";
    return;
  }

  if (overlay) {
    overlay.setAttribute("aria-label", message);
    overlay.querySelector(".auth-loader-label").textContent = message;
    return;
  }

  authLoaderImage = [...document.querySelectorAll(".desktop-brand-logo, .mobile-brand-logo")].find((image) => {
    const rect = image.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(image).visibility !== "hidden";
  });
  if (!authLoaderImage) return;

  const rect = authLoaderImage.getBoundingClientRect();
  const naturalWidth = authLoaderImage.naturalWidth || rect.width;
  const naturalHeight = authLoaderImage.naturalHeight || rect.height;
  const scale = Math.min(rect.width / naturalWidth, rect.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  authLoaderImageVisibility = authLoaderImage.style.visibility;
  authLoaderImage.style.visibility = "hidden";

  overlay = document.createElement("div");
  overlay.id = "auth-loading-overlay";
  overlay.className = "auth-loader-overlay";
  overlay.setAttribute("role", "status");
  overlay.setAttribute("aria-live", "polite");
  overlay.setAttribute("aria-label", message);
  overlay.style.left = `${rect.left + (rect.width - width) / 2}px`;
  overlay.style.top = `${rect.top + (rect.height - height) / 2}px`;
  overlay.style.width = `${width}px`;
  overlay.style.height = `${height}px`;
  overlay.innerHTML = `<div class="brand-loader-mark" aria-hidden="true">${"<span></span>".repeat(16)}</div><span class="auth-loader-label"></span>`;
  overlay.querySelector(".auth-loader-label").textContent = message;
  document.body.append(overlay);
}

/**
 * Verifies that the active authenticated user's role is permitted on the current HTML page.
 * Shows an unauthorized toast alert and redirects back to the role's dedicated workspace if not.
 * @param {object} activeSession
 * @param {string} [page]
 * @returns {boolean}
 */
export function enforceRoleRouteGuard(activeSession, page = document.body?.dataset.page || "") {
  if (!activeSession || !page) return true;
  const role = activeSession.sourceRole || activeSession.role;
  const hashView = page === "dashboard" && typeof location !== "undefined" ? location.hash.slice(1) : "";
  if (hashView && ROLE_VIEWS[activeSession.role]?.includes(hashView)) {
    Logger.debug("RouteGuard", "Allowing permitted dashboard sub-view", {
      page,
      hashView,
      role: activeSession.role,
    });
    return true;
  }
  if (isPageAllowedForRole(page, role)) return true;

  const targetPage = getLandingPageForRole(role);
  Logger.warn("RouteGuard", "Unauthorized page access blocked", {
    page,
    role: activeSession.role,
    sourceRole: activeSession.sourceRole,
    redirectTo: targetPage,
  });
  notify(`Unauthorized access. Redirecting to ${targetPage}...`);
  setTimeout(() => {
    window.location.replace(targetPage);
  }, 750);
  return false;
}

export function openPhoneOTPModal() {
  showModal(
    "Sign In with Mobile OTP",
    `<form data-form="request-otp">
       <label>Mobile Number (+91)<input name="phone" type="tel" required placeholder="+91 98765 43210" autocomplete="tel"></label>
       <div id="recaptcha-container" style="margin-top:12px"></div>
       <p class="error-message" data-form-error role="alert"></p>
       <div class="form-actions">
         <button type="button" class="button secondary" data-action="close">Cancel</button>
         <button type="submit" class="button">Send OTP</button>
       </div>
     </form>`,
  );
}

export function openVerifyOTPModal(formattedPhone) {
  showModal(
    "Verify Mobile Number",
    `<p class="muted">Enter the code sent to ${esc(formattedPhone)}</p>
     <form data-form="verify-otp">
       <label>6-digit OTP<input name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" autocomplete="one-time-code"></label>
       <p class="error-message" data-form-error role="alert"></p>
       <div class="form-actions">
         <button type="button" class="button secondary" data-action="close">Cancel</button>
         <button type="submit" class="button">Verify &amp; Open Workspace</button>
       </div>
     </form>`,
  );
}

export function openResetPasswordModal() {
  showModal(
    "Reset Password",
    `<form data-form="reset-password">
       <label>Registered Email Address<input name="email" type="email" required placeholder="owner@restaurant.com" autocomplete="email"></label>
       <p class="error-message" data-form-error role="alert"></p>
       <div class="form-actions">
         <button type="button" class="button secondary" data-action="close">Cancel</button>
         <button type="submit" class="button">Send Reset Email</button>
       </div>
     </form>`,
  );
}

export function renderOnboardingWizard(root, step, titles, data) {
  let fields = "";
  if (step === 1) {
    fields = `
      <label>Owner Full Name *<input name="ownerName" type="text" value="${esc(data.ownerName)}" required maxlength="100"></label>
      <label>Restaurant Name *<input name="restaurantName" type="text" value="${esc(data.restaurantName)}" required maxlength="100"></label>
      <label>Owner Email<input name="ownerEmail" type="email" value="${esc(data.ownerEmail)}" maxlength="120"></label>
    `;
  } else if (step === 2) {
    fields = `
      <label>Restaurant Contact *<input name="phone" type="tel" value="${esc(data.phone)}" required pattern="[0-9+ ]{10,15}" placeholder="+91 9876543210"></label>
      <label>Restaurant Address *<textarea name="address" required maxlength="400">${esc(data.address)}</textarea></label>
    `;
  } else if (step === 3) {
    fields = `
      <label>GSTIN (Optional)<input name="gstin" type="text" value="${esc(data.gstin)}" maxlength="15"></label>
      <label>FSSAI License (Optional)<input name="fssai" type="text" value="${esc(data.fssai)}" maxlength="20"></label>
      <label class="check-label"><input type="checkbox" name="taxEnabled" ${data.taxEnabled ? "checked" : ""}>Charge Tax on Bills</label>
      <label>Default Tax Rate (%)<input name="taxRate" type="number" value="${esc(data.taxRate)}" required min="0" max="100" step="0.01"></label>
    `;
  } else if (step === 4) {
    fields = `
      <label>Receipt Invoice Prefix *<input name="receiptPrefix" type="text" value="${esc(data.receiptPrefix)}" required maxlength="12"></label>
      <label>UPI ID (Optional)<input name="upiId" type="text" value="${esc(data.upiId)}" maxlength="100" placeholder="merchant@upi"></label>
      <label class="check-label"><input type="checkbox" name="showLogo" ${data.showLogo ? "checked" : ""}>Show Logo on Receipts</label>
      <label class="check-label"><input type="checkbox" name="showCustomer" ${data.showCustomer ? "checked" : ""}>Show Customer Details</label>
    `;
  } else {
    fields = `
      ${Object.entries(data)
        .map(
          ([k, v]) =>
            `<div class="review-row"><span>${esc(k.replace(/([A-Z])/g, " $1"))}</span><strong>${esc(v === "" ? "—" : v)}</strong></div>`,
        )
        .join("")}
      <div class="notice" style="margin-top:16px">Submitting saves your restaurant setup and opens your Manager Workspace.</div>
    `;
  }

  root.innerHTML = `
    <div class="progress-label">STEP ${step} OF 5 · ${titles[step - 1]}</div>
    <div class="wizard-progress">${Array.from({ length: 5 }, (_, i) => `<span class="${i < step ? "active" : ""}"></span>`).join("")}</div>
    <form id="onboarding-form" data-form="onboarding" class="form-grid">
      ${fields}
      <p class="error-message" data-form-error role="alert"></p>
      <div class="form-actions">
        ${step > 1 ? '<button type="button" class="button secondary" data-action="onboard-back">Back</button>' : '<button type="button" class="button secondary" data-action="onboard-logout">Sign Out</button>'}
        <button type="submit" class="button">${step === 5 ? "Complete Setup & Launch →" : "Continue →"}</button>
      </div>
    </form>
  `;
}
