/**
 * Restaurant Registration 5-Step Wizard View (`/pages/auth/onboarding.html`)
 * Pure DOM rendering for Steps 1–5 and 4-card summary review with Edit jumps.
 */
import { appUrl } from "../config/appPaths.js";
import { RegistrationModel } from "../models/RegistrationModel.js";
import { Logger } from "../utils/Logger.js";
import { check, esc, field, select } from "./UIHelper.js";

export const REGISTRATION_STEPS = [
  "Owner & Restaurant Profile",
  "Location & Contact Details",
  "Tax & Compliance Configuration",
  "Branding & Operating Details",
  "Review, Summary & Submission",
];

const BUSINESS_TYPES = [
  "Restaurant",
  "Fine Dining",
  "Fast Food / QSR",
  "Café & Bakery",
  "Dhaba / Local Eatery",
  "Bar & Pub",
  "Food Court / Kiosk",
  "Cloud Kitchen",
  "Other",
];

const TAX_LABELS = ["GST", "VAT", "Sales Tax"];

export class RegistrationView {
  static renderSummary(model, logoPreviewUrl = "") {
    const logoSrc = logoPreviewUrl || model.restaurantLogoUri || "";
    const summaryCard = (title, stepNum, rows) => `
      <article class="card" style="padding:16px">
        <div class="row" style="margin-bottom:10px">
          <h3 style="margin:0;font-size:15px">${esc(title)}</h3>
          <button type="button" class="button small secondary" data-action="onboard-jump" data-id="${stepNum}">Edit</button>
        </div>
        ${rows
          .map(
            ([label, value]) =>
              `<div class="review-row"><span>${esc(label)}</span><strong>${esc(value || "—")}</strong></div>`,
          )
          .join("")}
      </article>
    `;

    const isEditing = Boolean(String(model.restaurantId || "").trim());
    const actionLabel = isEditing ? "Save &amp; Update Profile" : "Launch Restaurant";
    return `
      <div id="review-summary-container" class="stack" style="gap:12px">
        ${summaryCard("1. Owner & Restaurant", 1, [
          ["Owner Name", model.ownerFullName],
          ["Owner Email", model.ownerEmail],
          ["Owner Mobile", model.ownerMobile],
          ["Restaurant Name", model.restaurantName],
          ["Business Type", model.businessType],
          ["Legal Name", model.legalName || "—"],
          ["Display Name", model.displayName || model.restaurantName],
        ])}
        ${summaryCard("2. Location & Contact", 2, [
          ["Street Address", model.address],
          ["Landmark", model.landmark || "—"],
          ["City / State", `${model.city}, ${model.state}`],
          ["Country / PIN", `${model.country} - ${model.pinCode}`],
          ["Outlet Contact", model.contactNumber],
          ["Contact Email", model.contactEmail || "—"],
          ["WhatsApp", model.whatsappNumber || "—"],
        ])}
        ${summaryCard("3. Tax & Compliance", 3, [
          ["Charge Tax", model.chargeTaxOnBills ? "Enabled" : "Disabled"],
          ["Default Tax Rate", `${model.defaultTaxRate}% ${model.taxLabel}${model.priceIncludesTax ? " (Inclusive)" : ""}`],
          ["GST Number", model.gstNumber || "—"],
          ["PAN Number", model.panNumber || "—"],
          ["FSSAI Number", model.fssaiNumber || "—"],
          ["FSSAI Expiry", model.fssaiExpiryDate || "—"],
        ])}
        ${summaryCard("4. Branding & Operating Details", 4, [
          ["Logo", logoSrc ? "Selected (1:1 Cropped)" : "Default Logo"],
          ["Show Logo on Receipts", model.showLogoOnReceipts ? "Yes" : "No"],
          ["Seating Capacity", model.seatingCapacity],
          ["Open Days", model.openDays],
          ["Timezone", model.timezone],
        ])}
      </div>
      <div class="notice" style="margin-top:16px">Review your details above and click <strong>${actionLabel}</strong> to ${isEditing ? "save your changes" : "launch your workspace"}.</div>
    `;
  }

  static renderStep(root, step, data, logoPreviewUrl = "") {
    if (!root) return;
    Logger.info("RegistrationView", `Rendering Step ${step} of 5`, { title: REGISTRATION_STEPS[step - 1] });

    let fields = "";
    if (step === 1) {
      const hasVerifiedMobile = Boolean(String(data.ownerMobile || "").trim());
      fields = `
        <div class="form-grid two">
          ${field("Owner Full Name *", "ownerFullName", data.ownerFullName, "text", 'id="ownerFullName" required maxlength="100"')}
          ${field("Owner Email *", "ownerEmail", data.ownerEmail, "email", 'id="ownerEmail" required maxlength="120"')}
          <div>
            ${field("Owner Mobile (10-digit) *", "ownerMobile", data.ownerMobile, "tel", `id="ownerMobile" required maxlength="14" placeholder="8888888888"${hasVerifiedMobile ? " readonly" : ""}`)}
            ${hasVerifiedMobile ? '<small class="muted" style="display:block;margin-top:4px">Verified login mobile (linked to your account).</small>' : ""}
          </div>
          ${field("Restaurant Name *", "restaurantName", data.restaurantName, "text", 'id="restaurantName" required maxlength="100"')}
          ${select("Business Type *", "businessType", BUSINESS_TYPES, data.businessType, 'id="businessType" required')}
          ${field("Legal / Registered Name", "legalName", data.legalName, "text", 'id="legalName" maxlength="120" placeholder="e.g. ABC Hospitality Pvt Ltd"')}
          ${field("Display Name on Receipts", "displayName", data.displayName, "text", 'id="displayName" maxlength="80" placeholder="e.g. Rasoi"')}
        </div>
      `;
    } else if (step === 2) {
      fields = `
        <label>Street Address *<textarea id="address" name="address" required maxlength="400">${esc(data.address)}</textarea></label>
        <div class="form-grid two">
          ${field("Landmark", "landmark", data.landmark, "text", 'id="landmark" maxlength="120" placeholder="e.g. Near Metro"')}
          ${field("City *", "city", data.city, "text", 'id="city" required maxlength="80"')}
          ${field("State *", "state", data.state, "text", 'id="state" required maxlength="80"')}
          ${field("Country *", "country", data.country, "text", 'id="country" required maxlength="60"')}
          ${field("PIN Code (6-digit) *", "pinCode", data.pinCode, "text", 'id="pinCode" required pattern="[0-9]{6}" inputmode="numeric" maxlength="6" placeholder="560001"')}
          ${field("Restaurant contact number *", "contactNumber", data.contactNumber, "tel", 'id="contactNumber" required maxlength="14" placeholder="10-digit number"')}
          ${field("Contact Email", "contactEmail", data.contactEmail, "email", 'id="contactEmail" maxlength="120"')}
          ${field("WhatsApp Number", "whatsappNumber", data.whatsappNumber, "tel", 'id="whatsappNumber" maxlength="14" placeholder="Optional 10-digit"')}
        </div>
      `;
    } else if (step === 3) {
      fields = `
        <div class="form-grid two">
          ${field("GST Number (15-char)", "gstNumber", data.gstNumber, "text", 'id="gstNumber" maxlength="15" style="text-transform:uppercase" placeholder="22AAAAA0000A1Z5"')}
          ${field("PAN Number (10-char)", "panNumber", data.panNumber, "text", 'id="panNumber" maxlength="10" style="text-transform:uppercase" placeholder="ABCDE1234F"')}
          ${select("Tax Label", "taxLabel", TAX_LABELS, data.taxLabel, 'id="taxLabel"')}
          ${field("Default Tax Rate (%)", "defaultTaxRate", data.defaultTaxRate, "number", 'id="defaultTaxRate" required min="0" max="100" step="any" inputmode="decimal" placeholder="e.g. 2.5, 5.5, 18.0"')}
          ${field("FSSAI Licence Number (14-digit)", "fssaiNumber", data.fssaiNumber, "text", 'id="fssaiNumber" maxlength="14" inputmode="numeric" placeholder="14-digit number"')}
          ${field("FSSAI Expiry Date (dd-mm-yyyy)", "fssaiExpiryDate", data.fssaiExpiryDate, "text", 'id="fssaiExpiryDate" maxlength="10" placeholder="31-12-2026"')}
        </div>
        <div class="tax-preset-row">
          <small class="muted">Quick GST Slabs:</small>
          ${[0, 5, 12, 18].map((r) => `<button type="button" class="chip ${Number(data.defaultTaxRate) === r ? "active" : ""}" data-action="set-tax-slab" data-id="${r}">${r}%</button>`).join("")}
        </div>
        <div class="form-grid two" style="gap:10px;margin-top:4px">
          ${check("Charge Tax on Bills", "chargeTaxOnBills", data.chargeTaxOnBills)}
          ${check("Price Includes Tax", "priceIncludesTax", data.priceIncludesTax)}
        </div>
      `;
    } else if (step === 4) {
      const preview = logoPreviewUrl || data.restaurantLogoUri || appUrl("assets/images/app_logo.jpeg");
      fields = `
        <div class="row-start" style="gap:16px;align-items:center">
          <img id="onboarding-logo-preview" src="${esc(preview)}" alt="Restaurant logo preview" style="width:72px;height:72px;border-radius:14px;object-fit:cover;border:1px solid var(--line);background:#fff">
          <label style="flex:1">
            Restaurant Logo (1:1 Center-Crop)
            <input id="restaurantLogoFile" name="restaurantLogoFile" type="file" accept="image/png,image/jpeg,image/webp">
          </label>
        </div>
        <div class="form-grid two">
          ${field("Seating Capacity", "seatingCapacity", data.seatingCapacity, "text", 'id="seatingCapacity" maxlength="10" placeholder="40"')}
          ${field("Open Days", "openDays", data.openDays, "text", 'id="openDays" maxlength="20" placeholder="7 / 7"')}
          ${field("Timezone", "timezone", data.timezone, "text", 'id="timezone" maxlength="60" placeholder="Asia/Kolkata"')}
          ${field("Receipt Invoice Prefix", "receiptPrefix", data.receiptPrefix, "text", 'id="receiptPrefix" maxlength="12" placeholder="RO"')}
        </div>
        <div class="stack" style="gap:8px;margin-top:6px">
          ${check("Show Logo on Receipts", "showLogoOnReceipts", data.showLogoOnReceipts)}
          ${check("Show Customer Details on Receipts", "showCustomer", data.showCustomer)}
        </div>
      `;
    } else {
      fields = RegistrationView.renderSummary(new RegistrationModel(data), logoPreviewUrl);
    }

    const isEditing = Boolean(String(data?.restaurantId || "").trim());
    const submitLabel = step === 5 ? (isEditing ? "Save & Update Profile →" : "Launch Restaurant →") : "Continue →";
    const shortLabels = ["1. Profile", "2. Location", "3. Tax", "4. Branding", "5. Review"];
    root.innerHTML = `
      <div id="step-progress-indicator" class="progress-label">STEP ${step} OF 5 · ${REGISTRATION_STEPS[step - 1]}</div>
      <div class="wizard-step-pills">
        ${shortLabels
          .map((lbl, idx) => {
            const num = idx + 1;
            const cls = num < step ? "done" : num === step ? "current" : "";
            const jumpAttr = num < step ? `data-action="onboard-jump" data-id="${num}"` : "";
            return `<button type="button" class="wizard-step-pill ${cls}" ${jumpAttr} ${num >= step ? "disabled" : ""}>${num < step ? "✓ " : ""}${lbl}</button>`;
          })
          .join("")}
      </div>
      <div class="wizard-progress">${Array.from({ length: 5 }, (_, i) => `<span class="${i < step ? "active" : ""}"></span>`).join("")}</div>
      <form id="onboarding-form" data-form="onboarding" class="form-grid">
        ${fields}
        <p class="error-message" data-form-error role="alert"></p>
        <div class="form-actions">
          ${step > 1 ? '<button type="button" class="button secondary" data-action="onboard-back">Back</button>' : '<button type="button" class="button secondary" data-action="onboard-logout">Sign Out</button>'}
          <button type="submit" id="btn-complete-registration" class="button">${submitLabel}</button>
        </div>
      </form>
    `;
  }
}
