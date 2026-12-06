/**
 * Restaurant Registration Data Model
 * 1:1 field alignment with Android `RegistrationDataModel.kt`
 */
import { firestoreSDK } from "../config/firebase.js";

export class RegistrationModel {
  constructor(data = {}) {
    // Owner Profile
    this.ownerUid = String(data.ownerUid || "");
    this.ownerFullName = String(data.ownerFullName || data.ownerName || "");
    this.ownerEmail = String(data.ownerEmail || "");
    this.ownerMobile = String(data.ownerMobile || data.phone || "");

    // Restaurant Profile
    this.restaurantId = String(data.restaurantId || "");
    this.restaurantName = String(data.restaurantName || "");
    this.businessType = String(data.businessType || "Restaurant");
    this.address = String(data.address || "");
    this.phone = String(data.phone || "");

    // Tax & Compliance
    this.gstin = String(data.gstin || "");
    this.fssai = String(data.fssai || "");
    this.taxEnabled = Boolean(data.taxEnabled ?? true);
    this.taxRate = Number(data.taxRate ?? 5);
    this.taxLabel = String(data.taxLabel || "GST");

    // Billing & Receipt Settings
    this.receiptPrefix = String(data.receiptPrefix || "RO");
    this.upiId = String(data.upiId || "");
    this.showLogo = Boolean(data.showLogo ?? true);
    this.showCustomer = Boolean(data.showCustomer ?? true);

    // Setup Status
    this.isSetupComplete = true;
  }

  toFirestoreMap() {
    return {
      restaurantId: this.restaurantId,
      restaurantName: this.restaurantName,
      ownerUid: this.ownerUid,
      ownerId: this.ownerUid,
      ownerFullName: this.ownerFullName,
      ownerName: this.ownerFullName,
      ownerEmail: this.ownerEmail,
      ownerMobile: this.ownerMobile,
      businessType: this.businessType,
      address: this.address,
      phone: this.phone,
      contactPhone: this.phone,
      gstin: this.gstin,
      gstNumber: this.gstin,
      fssai: this.fssai,
      fssaiNumber: this.fssai,
      taxEnabled: this.taxEnabled,
      chargeTaxOnBills: this.taxEnabled,
      taxRate: this.taxRate,
      defaultTaxRate: String(this.taxRate),
      taxLabel: this.taxLabel,
      receiptPrefix: this.receiptPrefix,
      upiId: this.upiId,
      showLogo: this.showLogo,
      showCustomer: this.showCustomer,
      taxSettings: {
        chargeTaxOnBills: this.taxEnabled,
        defaultTaxRate: this.taxRate,
        gstNumber: this.gstin,
        fssaiNumber: this.fssai,
        taxLabel: this.taxLabel,
      },
      billingPrinterSettings: {
        invoicePrefix: this.receiptPrefix,
        showLogoOnReceipts: this.showLogo,
        showCustomerInfo: this.showCustomer,
      },
      upiSettings: { upiId: this.upiId },
      status: "Active",
      setupCompleted: true,
      isSetupComplete: true,
      createdAt: firestoreSDK.serverTimestamp(),
      updatedAt: firestoreSDK.serverTimestamp(),
    };
  }
}
