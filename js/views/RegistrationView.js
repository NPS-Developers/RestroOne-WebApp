/**
 * Restaurant Registration 5-Step Wizard View (`onboarding.html`)
 * Pure DOM rendering for Steps 1–5 and summary review.
 */
import { RegistrationModel } from "../models/RegistrationModel.js";
import { Logger } from "../utils/Logger.js";
import { check, esc, field, select } from "./UIHelper.js";

export const REGISTRATION_STEPS = [
  "Owner & Restaurant Profile",
  "Operating Details",
  "Tax & Compliance",
  "Billing & Receipt Preferences",
  "Review & Launch",
];

export class RegistrationView {
  static renderSummary(model) {
    const orderModes = [
      model.hasDineIn ? "Dine-In" : "",
      model.hasTakeaway ? "Takeaway" : "",
      model.hasDelivery ? "Delivery" : "",
    ]
      .filter(Boolean)
      .join(", ");

    return `
      <div id="review-summary-container" class="stack" style="gap:10px">
        <div class="review-row"><span>Restaurant</span><strong>${esc(model.restaurantName)} (${esc(model.businessType)})</strong></div>
        <div class="review-row"><span>Legal Name</span><strong>${esc(model.legalName || model.restaurantName)}</strong></div>
        <div class="review-row"><span>Owner</span><strong>${esc(model.ownerFullName)} · ${esc(model.ownerMobile)}</strong></div>
        <div class="review-row"><span>Email</span><strong>${esc(model.ownerEmail || "—")}</strong></div>
        <div class="review-row"><span>Address</span><strong>${esc([model.address, model.city, model.pincode].filter(Boolean).join(", ") || "—")}</strong></div>
        <div class="review-row"><span>Cuisine &amp; Capacity</span><strong>${esc(model.cuisineType)} · ${model.seatingCapacity} seats</strong></div>
        <div class="review-row"><span>Hours</span><strong>${esc(model.openingTime)} – ${esc(model.closingTime)}</strong></div>
        <div class="review-row"><span>Order Modes</span><strong>${esc(orderModes || "Dine-In")}</strong></div>
        <div class="review-row"><span>GSTIN / FSSAI</span><strong>${esc(model.gstin || "N/A")} · ${esc(model.fssai || "N/A")}</strong></div>
        <div class="review-row"><span>Tax</span><strong>${model.taxEnabled ? `${model.taxRate}% ${esc(model.taxLabel)}${model.isTaxInclusive ? " (Inclusive)" : ""}` : "Disabled"}</strong></div>
        <div class="review-row"><span>Receipt &amp; UPI</span><strong>Prefix: ${esc(model.receiptPrefix)} · UPI: ${esc(model.upiId || "N/A")}</strong></div>
        <div class="review-row"><span>Service Charge</span><strong>${model.serviceChargeEnabled ? `${model.serviceChargePercent}% (${esc(model.serviceChargeLabel)})` : "Disabled"}</strong></div>
      </div>
      <div class="notice" style="margin-top:16px">Submitting saves your restaurant setup and opens your Manager Workspace.</div>
    `;
  }

  static renderStep(root, step, data) {
    if (!root) return;
    Logger.info("RegistrationView", `Rendering Step ${step} of 5`, { title: REGISTRATION_STEPS[step - 1] });

    let fields = "";
    if (step === 1) {
      fields = `
        <div class="form-grid two">
          ${field("Owner Full Name *", "ownerName", data.ownerName, "text", 'id="ownerName" required maxlength="100"')}
          ${field("Owner Email", "ownerEmail", data.ownerEmail, "email", 'id="ownerEmail" maxlength="120"')}
          ${field("Restaurant / Contact Phone *", "phone", data.phone, "tel", 'id="phone" required pattern="[0-9+ ]{10,15}" placeholder="+91 9876543210"')}
          ${field("Restaurant Name *", "restaurantName", data.restaurantName, "text", 'id="restaurantName" required maxlength="100"')}
          ${select("Business Type *", "businessType", ["Fine Dine", "QSR", "Cafe", "Bakery", "Restaurant"], data.businessType, 'id="businessType"')}
          ${field("Legal Business Name", "legalName", data.legalName, "text", 'id="legalName" maxlength="120" placeholder="Optional"')}
          ${field("City *", "city", data.city, "text", 'id="city" required maxlength="80"')}
          ${field("Pincode *", "pincode", data.pincode, "text", 'id="pincode" required pattern="[0-9]{6}" maxlength="6" placeholder="492001"')}
        </div>
        <label>Restaurant Address *<textarea id="address" name="address" required maxlength="400">${esc(data.address)}</textarea></label>
      `;
    } else if (step === 2) {
      fields = `
        <div class="form-grid two">
          ${field("Cuisine Type *", "cuisineType", data.cuisineType, "text", 'id="cuisineType" required maxlength="80" placeholder="Multi-Cuisine"')}
          ${field("Seating Capacity *", "seatingCapacity", data.seatingCapacity, "number", 'id="seatingCapacity" required min="1" max="2000"')}
          ${field("Opening Time *", "openingTime", data.openingTime, "text", 'id="openingTime" required maxlength="20" placeholder="09:00 AM"')}
          ${field("Closing Time *", "closingTime", data.closingTime, "text", 'id="closingTime" required maxlength="20" placeholder="11:00 PM"')}
        </div>
        <div class="stack" style="gap:8px;margin-top:6px">
          ${check("Dine-In Service", "hasDineIn", data.hasDineIn)}
          ${check("Takeaway / Counter Pickup", "hasTakeaway", data.hasTakeaway)}
          ${check("Delivery Orders", "hasDelivery", data.hasDelivery)}
        </div>
      `;
    } else if (step === 3) {
      fields = `
        <div class="form-grid two">
          ${field("GSTIN (Optional)", "gstin", data.gstin, "text", 'id="gstin" maxlength="15"')}
          ${field("FSSAI License (Optional)", "fssai", data.fssai, "text", 'id="fssai" maxlength="20"')}
          ${field("Tax Label", "taxLabel", data.taxLabel, "text", 'id="taxLabel" maxlength="20"')}
          ${field("Default Tax Rate (%)", "taxRate", data.taxRate, "number", 'id="taxRate" required min="0" max="100" step="0.01"')}
        </div>
        <div class="stack" style="gap:8px;margin-top:6px">
          ${check("Charge Tax on Bills", "taxEnabled", data.taxEnabled)}
          ${check("Prices are Tax-Inclusive", "isTaxInclusive", data.isTaxInclusive)}
        </div>
      `;
    } else if (step === 4) {
      fields = `
        <div class="form-grid two">
          ${field("Receipt Invoice Prefix *", "receiptPrefix", data.receiptPrefix, "text", 'id="receiptPrefix" required maxlength="12"')}
          ${field("UPI ID (Optional)", "upiId", data.upiId, "text", 'id="upiId" maxlength="100" placeholder="merchant@upi"')}
          ${field("Service Charge Label", "serviceChargeLabel", data.serviceChargeLabel, "text", 'id="serviceChargeLabel" maxlength="40"')}
          ${field("Service Charge (%)", "serviceChargePercent", data.serviceChargePercent, "number", 'id="serviceChargePercent" min="0" max="50" step="0.1"')}
        </div>
        <div class="stack" style="gap:8px;margin-top:6px">
          ${check("Enable Service Charge", "serviceChargeEnabled", data.serviceChargeEnabled)}
          ${check("Show Logo on Receipts", "showLogo", data.showLogo)}
          ${check("Show Customer Details on Receipts", "showCustomer", data.showCustomer)}
        </div>
      `;
    } else {
      fields = RegistrationView.renderSummary(new RegistrationModel(data));
    }

    root.innerHTML = `
      <div id="step-progress-indicator" class="progress-label">STEP ${step} OF 5 · ${REGISTRATION_STEPS[step - 1]}</div>
      <div class="wizard-progress">${Array.from({ length: 5 }, (_, i) => `<span class="${i < step ? "active" : ""}"></span>`).join("")}</div>
      <form id="onboarding-form" data-form="onboarding" class="form-grid">
        ${fields}
        <p class="error-message" data-form-error role="alert"></p>
        <div class="form-actions">
          ${step > 1 ? '<button type="button" class="button secondary" data-action="onboard-back">Back</button>' : '<button type="button" class="button secondary" data-action="onboard-logout">Sign Out</button>'}
          <button type="submit" id="btn-complete-registration" class="button">${step === 5 ? "Complete Setup & Launch →" : "Continue →"}</button>
        </div>
      </form>
    `;
  }
}
