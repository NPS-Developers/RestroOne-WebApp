/**
 * Owner Signup & Restaurant Onboarding Repository
 * Handles new owner registration (`registerUser`), initial `users/{uid}` profile, and `restaurants/{rid}` onboarding.
 */
import { auth, authSDK, db, firestoreSDK, callFunction } from "../config/firebase.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { Logger } from "../utils/Logger.js";
import { PhoneFormatter } from "../utils/PhoneFormatter.js";

export class OwnerOnboardingRepository {
  static async isMobileRegistered(e164, digits10) {
    const f = firestoreSDK;
    const normalizedE164 = PhoneFormatter.format(e164 || digits10);
    const cleanDigits = String(digits10 || normalizedE164).replace(/\D/g, "").slice(-10);
    const candidates = [...new Set([normalizedE164, cleanDigits].filter(Boolean))];
    if (!candidates.length) return false;
    try {
      Logger.debug("AuthRepo", "Checking mobile registration in mobileMappings and users", { mobile: normalizedE164 });
      const mappingSnap = normalizedE164
        ? await f.getDoc(f.doc(db, "mobileMappings", normalizedE164)).catch(() => null)
        : null;
      if (mappingSnap?.exists()) {
        Logger.info("AuthRepo", "Mobile found in mobileMappings", { mobile: normalizedE164 });
        return true;
      }

      const [byMobile, byPhone] = await Promise.all([
        f.getDocs(f.query(f.collection(db, "users"), f.where("mobile", "in", candidates))),
        f.getDocs(f.query(f.collection(db, "users"), f.where("phone", "in", candidates))),
      ]);
      return !byMobile.empty || !byPhone.empty;
    } catch {
      return false;
    }
  }

  static async registerOwnerAccount({ fullName, e164, digits10, email = "", password, referredByCode = "" }) {
    const cleanReferral = String(referredByCode || "").trim().toUpperCase();
    Logger.debug("AuthRepo", "Calling registerUser Cloud Function", { mobile: e164, fullName, hasReferral: Boolean(cleanReferral) });
    let regRes;
    try {
      regRes = await callFunction("registerUser", {
        fullName,
        mobile: e164,
        phone: digits10,
        email,
        password,
        role: AppRoleConstants.ROLE_OWNER_SINGLE,
        portalType: AppRoleConstants.PORTAL_RESTAURANT,
        ...(cleanReferral ? { referredByCode: cleanReferral, referralStatus: "PENDING_SETUP" } : {}),
      });
    } catch (err) {
      Logger.error("AuthRepo", "registerUser failed", { code: err?.code, message: err?.message });
      throw err;
    }

    const token = regRes?.token || regRes?.customToken;
    Logger.debug("AuthRepo", "registerUser response received", {
      hasToken: Boolean(token),
      uid: regRes?.uid || auth.currentUser?.uid || "",
    });
    if (token) {
      await authSDK.signInWithCustomToken(auth, token);
      Logger.debug("AuthRepo", "Signed in with custom token after registerUser", { uid: auth.currentUser?.uid });
    }
    return { user: auth.currentUser, regData: regRes };
  }

  static async markPhoneVerified(uid) {
    await firestoreSDK.setDoc(
      firestoreSDK.doc(db, "users", uid),
      { phoneVerified: true, isVerified: true, updatedAt: firestoreSDK.serverTimestamp() },
      { merge: true },
    );
  }

  static async saveNewOwnerProfile(uid, { fullName = "", mobile = "", email = "", referredByCode = "" } = {}) {
    const normalizedMobile = PhoneFormatter.format(mobile);
    const cleanReferral = String(referredByCode || "").trim().toUpperCase();
    Logger.debug("AuthRepo", "Saving new owner profile in users/{uid}", { uid, mobile: normalizedMobile, hasReferral: Boolean(cleanReferral) });
    await firestoreSDK.setDoc(
      firestoreSDK.doc(db, "users", uid),
      {
        uid,
        fullName,
        mobile: normalizedMobile,
        phone: normalizedMobile,
        email,
        role: AppRoleConstants.ROLE_OWNER_SINGLE,
        portalType: AppRoleConstants.PORTAL_RESTAURANT,
        isSetupComplete: false,
        restaurantId: "",
        phoneVerified: true,
        isVerified: true,
        status: "Active",
        ...(cleanReferral ? { referredByCode: cleanReferral, referralStatus: "PENDING_SETUP" } : {}),
        createdAt: firestoreSDK.serverTimestamp(),
        updatedAt: firestoreSDK.serverTimestamp(),
      },
      { merge: true },
    );
    Logger.success("AuthRepo", "New owner profile saved", { uid });
  }

  static async completeRestaurantOnboarding(uid, rid, data) {
    const restaurantRef = rid
      ? firestoreSDK.doc(db, "restaurants", rid)
      : firestoreSDK.doc(firestoreSDK.collection(db, "restaurants"));
    const newRestaurantId = rid || restaurantRef.id;
    const normalizedOwnerMobile = PhoneFormatter.format(data.ownerMobile || data.phone || "");
    const normalizedContact = PhoneFormatter.format(data.contactNumber || data.phone || normalizedOwnerMobile);
    const normalizedWhatsapp = data.whatsappNumber ? PhoneFormatter.format(data.whatsappNumber) : "";

    const restaurantPayload = {
      restaurantId: newRestaurantId,
      ownerUid: uid,
      restaurantName: data.restaurantName || "",
      ownerName: data.ownerName || "",
      ownerMobile: normalizedOwnerMobile,
      mobile: normalizedOwnerMobile,
      phone: normalizedContact,
      status: "OPEN",
      isOpen: true,
      isSetupComplete: true,
      updatedAt: firestoreSDK.serverTimestamp(),
      ...(rid ? {} : { createdAt: firestoreSDK.serverTimestamp() }),

      ownerProfile: {
        ownerFullName: data.ownerName || "",
        ownerEmail: data.ownerEmail || "",
        ownerMobile: normalizedOwnerMobile,
      },

      restaurantProfile: {
        restaurantName: data.restaurantName || "",
        businessType: data.businessType || "Restaurant",
        legalName: data.legalName || "",
        displayName: data.displayName || data.restaurantName || "",
        seatingCapacity: String(data.seatingCapacity || "—"),
        openDays: data.openDays || "7 / 7",
        timezone: data.timezone || "Asia/Kolkata",
      },

      addressInfo: {
        address: data.address || "",
        landmark: data.landmark || "",
        pinCode: data.pinCode || "",
        city: data.city || "",
        state: data.state || "",
        country: data.country || "India",
        contactNumber: normalizedContact,
        contactEmail: data.ownerEmail || "",
        whatsappNumber: normalizedWhatsapp,
        website: data.website || "",
      },

      taxSettings: {
        chargeTaxOnBills: Boolean(data.taxEnabled),
        defaultTaxRate: Number(data.taxRate) || 0.0,
        priceIncludesTax: Boolean(data.priceIncludesTax),
        gstNumber: data.gstin || data.gstNumber || "",
        panNumber: data.panNumber || "",
        fssaiNumber: data.fssai || data.fssaiNumber || "",
        fssaiExpiryDate: data.fssaiExpiryDate || "",
        taxLabel: "GST",
      },

      billingPrinterSettings: {
        currency: "INR",
        currencySymbol: "₹",
        language: "en",
        invoicePrefix: data.receiptPrefix || "INV-",
        startingInvoiceNumber: "1",
        printSize: data.printSize || "80mm",
        restaurantLogoUri: data.restaurantLogoUri || null,
        showLogoOnReceipts: Boolean(data.showLogo),
        customHeaderTagline: data.customHeaderTagline || "",
        customFooterMessage: data.customFooterMessage || "Thank You Visit Again",
        showGstin: true,
        showFssai: true,
        showCustomerInfo: Boolean(data.showCustomer),
      },

      serviceChargeSettings: {
        enabled: Boolean(data.serviceChargeEnabled),
        percent: Number(data.serviceChargePercent) || 5.0,
        label: "Service Charge",
        dineInOnly: Boolean(data.serviceChargeDineInOnly),
        applyTax: Boolean(data.serviceChargeApplyTax),
      },

      upiSettings: {
        upiId: data.upiId || "",
        upiQrUrl: data.upiQrUrl || "",
      },

      ...(rid
        ? {}
        : {
            subscription: {
              status: "TRIAL",
              planId: "free_trial_30",
              startDateTimestamp: Date.now(),
              expiryDateTimestamp: Date.now() + 30 * 24 * 60 * 60 * 1000,
              trialDaysRemaining: 30,
              bonusClaimed: false,
              autoRenew: false,
            },
          }),
    };

    await firestoreSDK.setDoc(restaurantRef, restaurantPayload, rid ? { merge: true } : undefined);
    Logger.success("AuthRepo", "Completed normalized restaurant onboarding", {
      restaurantId: newRestaurantId,
      ownerUid: uid,
      ownerMobile: normalizedOwnerMobile,
    });

    await firestoreSDK.setDoc(
      firestoreSDK.doc(db, "users", uid),
      {
        restaurantId: newRestaurantId,
        restaurantIds: [newRestaurantId],
        restaurantName: data.restaurantName,
        isSetupComplete: true,
        role: AppRoleConstants.ROLE_OWNER_SINGLE,
        portalType: AppRoleConstants.PORTAL_RESTAURANT,
        updatedAt: firestoreSDK.serverTimestamp(),
      },
      { merge: true },
    );

    try {
      await callFunction("completeRestaurantSetup", {
        restaurantId: newRestaurantId,
        restaurantName: data.restaurantName || "",
      });
    } catch (fnErr) {
      Logger.warn("AuthRepo", "completeRestaurantSetup call skipped/failed", { message: fnErr?.message });
    }
    return newRestaurantId;
  }
}
