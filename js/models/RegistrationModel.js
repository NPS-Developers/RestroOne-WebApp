/**
 * Restaurant Registration Data Model
 * 1:1 field alignment with Android `RegistrationDataModel.kt`
 */
import { firestoreSDK } from "../config/firebase.js";

export class RegistrationModel {
  constructor(data = {}) {
    // 1. Owner Profile (Step 1)
    this.ownerUid = String(data.ownerUid || "");
    this.ownerFullName = String(data.ownerFullName || data.ownerName || "");
    this.ownerEmail = String(data.ownerEmail || "");
    this.ownerMobile = String(data.ownerMobile || data.phone || "");

    // 2. Restaurant Basic Profile (Step 1)
    this.restaurantId = String(data.restaurantId || "");
    this.restaurantName = String(data.restaurantName || "");
    this.businessType = String(data.businessType || "Fine Dine");
    this.legalName = String(data.legalName || data.restaurantName || "");
    this.phone = String(data.phone || data.ownerMobile || "");
    this.address = String(data.address || "");
    this.city = String(data.city || "");
    this.pincode = String(data.pincode || "");

    // 3. Operating Details (Step 2)
    this.cuisineType = String(data.cuisineType || "Multi-Cuisine");
    this.openingTime = String(data.openingTime || "09:00 AM");
    this.closingTime = String(data.closingTime || "11:00 PM");
    this.seatingCapacity = Number(data.seatingCapacity ?? 30);
    this.hasDineIn = Boolean(data.hasDineIn ?? true);
    this.hasTakeaway = Boolean(data.hasTakeaway ?? true);
    this.hasDelivery = Boolean(data.hasDelivery ?? true);

    // 4. Tax & Compliance (Step 3)
    this.gstin = String(data.gstin || "");
    this.fssai = String(data.fssai || "");
    this.taxEnabled = Boolean(data.taxEnabled ?? true);
    this.taxRate = Number(data.taxRate ?? 5);
    this.taxLabel = String(data.taxLabel || "GST");
    this.isTaxInclusive = Boolean(data.isTaxInclusive ?? false);

    // 5. Billing & Receipt Preferences (Step 4)
    this.receiptPrefix = String(data.receiptPrefix || "RO");
    this.upiId = String(data.upiId || "");
    this.serviceChargeEnabled = Boolean(data.serviceChargeEnabled ?? false);
    this.serviceChargePercent = Number(data.serviceChargePercent ?? 0);
    this.serviceChargeLabel = String(data.serviceChargeLabel || "Service Charge");
    this.showLogo = Boolean(data.showLogo ?? true);
    this.showCustomer = Boolean(data.showCustomer ?? true);

    // Setup Status (Step 5)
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
      legalName: this.legalName,
      phone: this.phone,
      contactPhone: this.phone,
      address: this.address,
      city: this.city,
      pincode: this.pincode,
      cuisineType: this.cuisineType,
      openingTime: this.openingTime,
      closingTime: this.closingTime,
      seatingCapacity: this.seatingCapacity,
      hasDineIn: this.hasDineIn,
      hasTakeaway: this.hasTakeaway,
      hasDelivery: this.hasDelivery,
      gstin: this.gstin,
      gstNumber: this.gstin,
      fssai: this.fssai,
      fssaiNumber: this.fssai,
      taxEnabled: this.taxEnabled,
      chargeTaxOnBills: this.taxEnabled,
      taxRate: this.taxRate,
      defaultTaxRate: String(this.taxRate),
      taxLabel: this.taxLabel,
      isTaxInclusive: this.isTaxInclusive,
      receiptPrefix: this.receiptPrefix,
      upiId: this.upiId,
      serviceChargeEnabled: this.serviceChargeEnabled,
      serviceChargePercent: this.serviceChargePercent,
      serviceChargeLabel: this.serviceChargeLabel,
      showLogo: this.showLogo,
      showCustomer: this.showCustomer,
      taxSettings: {
        chargeTaxOnBills: this.taxEnabled,
        defaultTaxRate: this.taxRate,
        gstNumber: this.gstin,
        fssaiNumber: this.fssai,
        taxLabel: this.taxLabel,
        isTaxInclusive: this.isTaxInclusive,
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
