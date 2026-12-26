/**
 * Restaurant Registration Data Model
 * 1:1 field alignment with Android `RegistrationDataModel.kt`
 */
import { PhoneFormatter } from "../utils/PhoneFormatter.js";

export class RegistrationModel {
  constructor(data = {}) {
    // Step 1: Owner & Restaurant Information
    this.ownerUid = String(data.ownerUid || "");
    this.ownerFullName = String(data.ownerFullName || data.ownerName || "");
    this.ownerEmail = String(data.ownerEmail || "");
    this.ownerMobile = PhoneFormatter.format(data.ownerMobile || data.phone || "");

    this.restaurantId = String(data.restaurantId || data.id || "");
    this.restaurantName = String(data.restaurantName || "");
    this.businessType = String(data.businessType || "Restaurant");
    this.legalName = String(data.legalName || "");
    this.displayName = String(data.displayName || data.restaurantName || "");

    // Step 2: Location & Contact Details
    this.address = String(data.address || "");
    this.landmark = String(data.landmark || "");
    this.city = String(data.city || "");
    this.state = String(data.state || "");
    this.country = String(data.country || "India");
    this.pinCode = String(data.pinCode || data.pincode || "");
    this.contactNumber = PhoneFormatter.format(data.contactNumber || data.phone || data.ownerMobile || "");
    this.contactEmail = String(data.contactEmail || data.ownerEmail || "");
    this.whatsappNumber = data.whatsappNumber ? PhoneFormatter.format(data.whatsappNumber) : "";

    // Step 3: Tax & Compliance Configuration
    this.gstNumber = String(data.gstNumber || data.gstin || "").toUpperCase();
    this.panNumber = String(data.panNumber || "").toUpperCase();
    this.chargeTaxOnBills = Boolean(data.chargeTaxOnBills ?? data.taxEnabled ?? true);
    this.defaultTaxRate = Number(data.defaultTaxRate ?? data.taxRate ?? 5);
    this.priceIncludesTax = Boolean(data.priceIncludesTax ?? data.isTaxInclusive ?? false);
    this.taxLabel = String(data.taxLabel || "GST");
    this.fssaiNumber = String(data.fssaiNumber || data.fssai || "");
    this.fssaiExpiryDate = String(data.fssaiExpiryDate || "");

    // Step 4: Branding & Operating Details
    this.restaurantLogoUri = String(data.restaurantLogoUri || "");
    this.logoFile = data.logoFile || null;
    this.showLogoOnReceipts = Boolean(data.showLogoOnReceipts ?? data.showLogo ?? true);
    this.seatingCapacity = String(data.seatingCapacity ?? "40");
    this.openDays = String(data.openDays || "7 / 7");
    this.timezone = String(data.timezone || "Asia/Kolkata");
    this.receiptPrefix = String(data.receiptPrefix || "RO");
    this.showCustomer = Boolean(data.showCustomer ?? true);

    this.createdAt = data.createdAt || Date.now();
    this.isSetupComplete = true;
    this.isRestaurantSetup = true;
  }

  toFirestoreMap() {
    const formattedUpdatedAt = new Date().toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    });

    return {
      restaurantId: this.restaurantId,
      ownerUid: this.ownerUid,
      restaurantName: this.restaurantName,
      ownerName: this.ownerFullName,
      ownerMobile: this.ownerMobile,
      mobile: this.ownerMobile,
      phone: this.contactNumber || this.ownerMobile,
      ownerProfile: {
        ownerFullName: this.ownerFullName,
        ownerEmail: this.ownerEmail,
        ownerMobile: this.ownerMobile,
      },
      restaurantProfile: {
        restaurantName: this.restaurantName,
        businessType: this.businessType,
        legalName: this.legalName,
        displayName: this.displayName || this.restaurantName,
        restaurantLogoUri: this.restaurantLogoUri,
        seatingCapacity: this.seatingCapacity,
        openDays: this.openDays,
        timezone: this.timezone,
      },
      addressInfo: {
        address: this.address,
        landmark: this.landmark,
        city: this.city,
        state: this.state,
        pinCode: this.pinCode,
        country: this.country,
        contactNumber: this.contactNumber,
        contactEmail: this.contactEmail,
        whatsappNumber: this.whatsappNumber,
      },
      taxSettings: {
        chargeTaxOnBills: this.chargeTaxOnBills,
        defaultTaxRate: Number(this.defaultTaxRate),
        taxLabel: this.taxLabel,
        priceIncludesTax: this.priceIncludesTax,
        gstNumber: this.gstNumber,
        panNumber: this.panNumber,
        fssaiNumber: this.fssaiNumber,
        fssaiExpiryDate: this.fssaiExpiryDate,
      },
      billingPrinterSettings: {
        invoicePrefix: this.receiptPrefix,
        restaurantLogoUri: this.restaurantLogoUri,
        showLogoOnReceipts: this.showLogoOnReceipts,
        showCustomerInfo: this.showCustomer,
      },
      operatingDetails: {
        seatingCapacity: this.seatingCapacity,
        openDays: this.openDays,
        timezone: this.timezone,
      },
      serviceChargeSettings: {
        enabled: false,
        percent: 5,
        label: "Service Charge",
        dineInOnly: false,
        applyTax: false,
      },
      upiSettings: {
        upiId: "",
        upiQrUrl: "",
      },
      subscription: {
        status: "TRIAL",
        planId: "free_trial_30",
        startDateTimestamp: Date.now(),
        expiryDateTimestamp: Date.now() + 30 * 24 * 60 * 60 * 1000,
        trialDaysRemaining: 30,
        bonusClaimed: false,
        autoRenew: false,
      },
      status: "Active",
      isSetupComplete: true,
      updatedAt: formattedUpdatedAt,
      createdAt: this.createdAt,
    };
  }
}
