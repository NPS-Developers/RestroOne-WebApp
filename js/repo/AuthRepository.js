/**
 * Auth Repository (`users/{uid}`, `restaurants/{rid}/members/{uid}`, Cloud Function logins, Phone OTP)
 * Pure Firebase Auth / Firestore / Cloud Functions layer — no DOM or browser storage access.
 */
import { auth, db, authSDK, firestoreSDK, callFunction, FirebaseFlags } from "../config/firebase.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { UserModel } from "../models/UserModel.js";
import { DEFAULT_ROLE_MAP } from "../models/StaffModel.js";
import { Logger } from "../utils/Logger.js";

function isFnMissing(err) {
  return err?.code === "functions/not-found" || String(err?.message || "").includes("not-found");
}

export class AuthRepository {
  static currentUser() {
    return auth.currentUser;
  }

  static observeAuthState() {
    if (!FirebaseFlags.enabled) {
      Logger.debug("AuthRepo", "Firebase disabled; skipping observeAuthState");
      return Promise.resolve(null);
    }
    if (auth.currentUser) {
      return Promise.resolve(auth.currentUser);
    }
    return new Promise((resolve) => {
      const stop = authSDK.onAuthStateChanged(auth, (user) => {
        queueMicrotask(() => {
          stop();
          Logger.debug("AuthRepo", "Auth state observed", user ? { uid: user.uid, isAnonymous: user.isAnonymous } : { user: null });
          resolve(user || null);
        });
      });
    });
  }

  static async resolveSession(user, hints = {}) {
    Logger.debug("AuthRepo", "Resolving session", {
      uid: user?.uid,
      hintRestaurantId: hints.restaurantId || "",
      hintRole: hints.role || "",
      hasStaffProfileHint: Boolean(hints.staffProfile),
    });
    const f = firestoreSDK;
    const hasProfileHint = Boolean(hints.userProfile && typeof hints.userProfile === "object");
    const userDocRef = f.doc(db, "users", user.uid);
    const readCachedUser = async () => {
      if (f.getDocFromCache) {
        const cached = await f.getDocFromCache(userDocRef).catch(() => null);
        if (cached?.exists()) {
          // Keep cache fresh in background without blocking page render
          f.getDoc(userDocRef).catch(() => null);
          return cached;
        }
      }
      return f.getDoc(userDocRef).catch((err) => {
        Logger.warn("AuthRepo", "Failed to read users/{uid} doc", { uid: user.uid, code: err?.code, message: err?.message });
        return null;
      });
    };
    const [token, userDoc] = await Promise.all([
      user.getIdTokenResult(),
      hasProfileHint ? Promise.resolve(null) : readCachedUser(),
    ]);
    let profile = null;
    let staffDocId = "";

    if (hasProfileHint) {
      profile = hints.userProfile;
      Logger.debug("AuthRepo", "Using userProfile from authenticateUser hint", {
        uid: user.uid,
        role: profile.role || "",
        portalType: profile.portalType || "",
        restaurantId: profile.restaurantId || "",
        status: profile.status || "Active",
        isSetupComplete: profile.isSetupComplete,
      });
    } else if (userDoc?.exists()) {
      profile = userDoc.data();
      Logger.debug("AuthRepo", "Loaded users/{uid} profile", {
        uid: user.uid,
        role: profile.role || "",
        portalType: profile.portalType || "",
        restaurantId: profile.restaurantId || "",
        status: profile.status || "Active",
        isSetupComplete: profile.isSetupComplete,
      });
    } else {
      Logger.debug("AuthRepo", "No users/{uid} doc; checking staff collections", { uid: user.uid });
    }

    if (!profile) {
      const savedRid =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("restroone_restaurant_id") || localStorage.getItem("restaurantId") || ""
          : "";
      const savedStaffId = typeof localStorage !== "undefined" ? localStorage.getItem("staffId") || "" : "";
      const rid = String(
        hints.restaurantId ||
          token.claims.restaurantId ||
          (Array.isArray(token.claims.restaurantIds) ? token.claims.restaurantIds[0] : "") ||
          savedRid ||
          "",
      ).trim();
      const hintStaffDocId = String(
        hints.staffProfile?.staffDocId || hints.staffProfile?.id || token.claims.staffDocId || "",
      ).trim();

      if (rid) {
        Logger.debug("AuthRepo", "Trying direct restaurant-scoped staff lookup", {
          rid,
          uid: user.uid,
          hintStaffDocId: hintStaffDocId || undefined,
        });
        const mapStaffDoc = (docSnap, source) => {
          profile = {
            ...docSnap.data(),
            restaurantId: rid,
            fullName: docSnap.data().staffName || docSnap.data().fullName,
            isVerified: true,
          };
          staffDocId = docSnap.id;
          Logger.debug("AuthRepo", `Matched staff doc via ${source}`, { rid, staffDocId, role: profile.role });
        };

        if (hintStaffDocId) {
          const byDocId = await f.getDoc(f.doc(db, "restaurants", rid, "staff", hintStaffDocId)).catch(() => null);
          if (byDocId?.exists()) mapStaffDoc(byDocId, "direct staffDocId");
        }
        if (!profile) {
          const byUidDoc = await f.getDoc(f.doc(db, "restaurants", rid, "staff", user.uid)).catch(() => null);
          if (byUidDoc?.exists()) mapStaffDoc(byUidDoc, "direct uid doc");
        }
        if (!profile) {
          const staffCol = f.collection(db, "restaurants", rid, "staff");
          const byAuthUid = await f
            .getDocs(f.query(staffCol, f.where("authUid", "==", user.uid)))
            .catch(() => ({ size: 0, docs: [] }));
          if (byAuthUid.size === 1) {
            mapStaffDoc(byAuthUid.docs[0], "authUid query");
          } else {
            const byUidField = await f
              .getDocs(f.query(staffCol, f.where("uid", "==", user.uid)))
              .catch(() => ({ size: 0, docs: [] }));
            if (byUidField.size === 1) {
              mapStaffDoc(byUidField.docs[0], "uid query");
            } else if (savedStaffId) {
              const byStaffId = await f
                .getDocs(f.query(staffCol, f.where("staffId", "==", savedStaffId)))
                .catch(() => ({ size: 0, docs: [] }));
              if (byStaffId.size === 1) mapStaffDoc(byStaffId.docs[0], "staffId query");
            }
          }
        }
      } else {
        Logger.debug("AuthRepo", "No restaurantId available for direct staff lookup", { uid: user.uid });
      }

      if (!profile && !token.claims.appRole && !token.claims.role && token.claims.admin !== true) {
        Logger.warn("AuthRepo", "No profile or claims found for user", { uid: user.uid, claims: token.claims });
        throw new Error("Account has no unique authorized staff binding. Link its Firebase UID on the backend.");
      }
      if (!profile) {
        Logger.debug("AuthRepo", "Synthesizing profile from token claims/hints", { uid: user.uid, claims: token.claims });
        profile = {
          uid: user.uid,
          fullName: user.displayName || hints.staffProfile?.staffName || "Team Member",
          status: "Active",
          isVerified: true,
          permissions: hints.staffProfile?.permissions || [],
        };
      }
    }

    const status = String(profile.status || "Active").toLowerCase();
    if (!["active", "enabled"].includes(status) || profile.isActive === false) {
      throw new Error("This account is not active");
    }
    if (profile.isVerified === false) {
      throw new Error("Account verification is incomplete");
    }

    const claimRestaurantIds = [
      token.claims.restaurantId,
      ...(Array.isArray(token.claims.restaurantIds) ? token.claims.restaurantIds : []),
    ];
    const candidateRestaurantIds = [
      ...new Set(
        [
          ...claimRestaurantIds,
          hints.restaurantId,
          ...(Array.isArray(hints.restaurantIds) ? hints.restaurantIds : []),
          profile.restaurantId,
          profile.activeRestaurantId,
          ...(Array.isArray(profile.restaurantIds) ? profile.restaurantIds : []),
          ...(Array.isArray(profile.ownedRestaurantIds) ? profile.ownedRestaurantIds : []),
        ].filter((x) => typeof x === "string" && x.trim()),
      ),
    ];

    const memberships = [];
    const memberDocs = await Promise.all(candidateRestaurantIds.map((restaurantId) =>
      f.getDoc(f.doc(db, "restaurants", restaurantId, "members", user.uid)).catch(() => null),
    ));
    for (let i = 0; i < candidateRestaurantIds.length; i++) {
      const restaurantId = candidateRestaurantIds[i];
      const member = memberDocs[i];
      if (member?.exists() && member.data().active !== false) {
        const data = member.data();
        if (typeof data.role === "string") {
          memberships.push({ restaurantId, role: data.role.toLowerCase() });
        }
      }
    }


    let ownedRestaurantIds = [];
    if (!memberships.length && !candidateRestaurantIds.length) {
      const [byOwnerUid, byOwnerId] = await Promise.all([
        f.getDocs(f.query(f.collection(db, "restaurants"), f.where("ownerUid", "==", user.uid))).catch(() => ({ docs: [] })),
        f.getDocs(f.query(f.collection(db, "restaurants"), f.where("ownerId", "==", user.uid))).catch(() => ({ docs: [] })),
      ]);
      ownedRestaurantIds = [...new Set([...byOwnerUid.docs, ...byOwnerId.docs].map((d) => d.id))];
    }

    const portalFallbackRole =
      profile.portalType === AppRoleConstants.PORTAL_MULTI_RESTAURANT
        ? AppRoleConstants.ROLE_OWNER_MULTI
        : profile.portalType === AppRoleConstants.PORTAL_RESTAURANT
          ? AppRoleConstants.ROLE_OWNER_SINGLE
          : "";
    const profileRole = String(profile.role || hints.role || portalFallbackRole || "").toLowerCase();
    const claimRole = String(token.claims.appRole || token.claims.role || "").toLowerCase();
    const fallbackOwnerRole =
      ownedRestaurantIds.length > 1
        ? AppRoleConstants.ROLE_OWNER_MULTI
        : ownedRestaurantIds.length === 1
          ? AppRoleConstants.ROLE_OWNER_SINGLE
          : "";
    const resolvedSourceRole = claimRole || memberships[0]?.role || profileRole || fallbackOwnerRole;
    const code = resolvedSourceRole === "owner" && memberships.length > 1
      ? AppRoleConstants.ROLE_OWNER_MULTI
      : resolvedSourceRole;
    const role =
      token.claims.admin === true
        ? "Admin"
        : code === AppRoleConstants.ROLE_OWNER_MULTI
          ? "Owner"
          : DEFAULT_ROLE_MAP[code];

    if (!role) {
      Logger.warn("AuthRepo", "Role resolution failed", { claimRole, memberships, profileRole, fallbackOwnerRole });
      throw new Error("No valid role is assigned to this account.");
    }
    if (role === "Admin" && token.claims.admin !== true) {
      throw new Error("Global admin access requires a verified backend claim");
    }
    if (profile.uid && profile.uid !== user.uid && !staffDocId) {
      throw new Error("Profile identity does not match Firebase Auth");
    }

    const verifiedRestaurantIds = memberships.length
      ? memberships.map((m) => m.restaurantId)
      : [...new Set([...claimRestaurantIds, ...ownedRestaurantIds, ...candidateRestaurantIds].filter((x) => typeof x === "string" && x.trim()))];

    if (!verifiedRestaurantIds.length && token.claims.admin !== true && !(role === "Owner" && profile.isSetupComplete === false)) {
      Logger.warn("AuthRepo", "No restaurant linked to account", { uid: user.uid, role, candidateRestaurantIds, ownedRestaurantIds });
      throw new Error("No restaurant is linked to this account.");
    }

    const setupComplete =
      profile.isSetupComplete === true ||
      (verifiedRestaurantIds.length > 0 && profile.isSetupComplete !== false);

    const sessionModel = new UserModel({
      uid: user.uid,
      name: profile.fullName || profile.staffName || user.displayName || "Team Member",
      email: profile.email || user.email || "",
      mobile: profile.mobile || profile.phone || user.phoneNumber || "",
      role,
      sourceRole: code,
      restaurantId: verifiedRestaurantIds[0] || "",
      restaurantIds: verifiedRestaurantIds,
      staffDocId: staffDocId || profile.staffDocId || "",
      permissions: Array.isArray(profile.permissions) ? profile.permissions : [],
      isSetupComplete: setupComplete,
      isMultiOwner: code === AppRoleConstants.ROLE_OWNER_MULTI,
      globalAdmin: token.claims.admin === true,
    });
    Logger.success("AuthRepo", "Session resolved", {
      uid: sessionModel.uid,
      role: sessionModel.role,
      sourceRole: sessionModel.sourceRole,
      restaurantId: sessionModel.restaurantId,
      restaurantCount: sessionModel.restaurantIds.length,
      staffDocId: sessionModel.staffDocId || undefined,
      isSetupComplete: sessionModel.isSetupComplete,
    });
    return sessionModel;
  }

  static async loginWithEmail(email, password) {
    Logger.debug("AuthRepo", "Calling signInWithEmailAndPassword", { email });
    const cred = await authSDK.signInWithEmailAndPassword(auth, email, password);
    try {
      return await AuthRepository.resolveSession(cred.user);
    } catch (e) {
      Logger.error("AuthRepo", "Email login session resolution failed; signing out", e);
      await authSDK.signOut(auth);
      throw e;
    }
  }

  static async loginOwnerByMobile(e164Mobile, password) {
    Logger.debug("AuthRepo", "Calling authenticateUser Cloud Function", { mobile: e164Mobile });
    const data = await callFunction("authenticateUser", { mobile: e164Mobile, password });
    if (!data?.token) {
      Logger.error("AuthRepo", "authenticateUser returned no token", { hasData: Boolean(data) });
      throw new Error("No authentication token returned");
    }
    Logger.debug("AuthRepo", "authenticateUser succeeded; signing in with custom token", {
      restaurantId: data.restaurantId || data.user?.restaurantId || "",
      role: data.role || data.user?.role || "",
    });
    const cred = await authSDK.signInWithCustomToken(auth, data.token);
    try {
      return await AuthRepository.resolveSession(cred.user, {
        restaurantId: data.restaurantId || data.user?.restaurantId || "",
        restaurantIds: data.restaurantIds || data.user?.restaurantIds || [],
        role: data.role || data.user?.role || "",
        userProfile: data.user || null,
      });
    } catch (e) {
      Logger.error("AuthRepo", "Owner session resolution failed; signing out", e);
      await authSDK.signOut(auth);
      throw e;
    }
  }

  static async loginStaff(staffId, password, restaurantId = "") {
    const payload = {
      staffId,
      candidate: staffId,
      password,
      restaurantId: restaurantId || undefined,
    };
    Logger.debug("AuthRepo", "Calling authenticateStaff Cloud Function", {
      staffId,
      restaurantId: restaurantId || "(auto)",
    });
    let resData;
    try {
      resData = await callFunction("authenticateStaff", payload);
    } catch (err) {
      Logger.warn("AuthRepo", "authenticateStaff failed", { code: err?.code, message: err?.message });
      if (isFnMissing(err)) {
        Logger.debug("AuthRepo", "Falling back to staffLogin Cloud Function", { staffId });
        try {
          resData = await callFunction("staffLogin", payload);
        } catch (fallbackErr) {
          Logger.error("AuthRepo", "staffLogin fallback failed", { code: fallbackErr?.code, message: fallbackErr?.message });
          const code = String(fallbackErr?.code || "");
          if (code === "functions/internal" || code === "functions/not-found") {
            throw new Error("No staff found with this ID or mobile number.");
          }
          throw fallbackErr;
        }
      } else {
        const code = String(err?.code || "");
        if (code === "functions/internal" || code === "functions/not-found") {
          throw new Error("No staff found with this ID or mobile number.");
        }
        throw err;
      }
    }

    const token =
      typeof resData === "string" ? resData : resData?.token || resData?.customToken || resData?.authToken;
    if (!token) {
      Logger.error("AuthRepo", "Staff login response missing token", { keys: typeof resData === "object" && resData ? Object.keys(resData) : typeof resData });
      throw new Error("No staff found with this ID or mobile number.");
    }

    const resolvedRid = (typeof resData === "object" && resData?.restaurantId) || restaurantId;
    Logger.debug("AuthRepo", "Staff token received; signing in with custom token", {
      resolvedRid: resolvedRid || "(none)",
      hasProfile: Boolean(typeof resData === "object" && resData?.profile),
    });
    const cred = await authSDK.signInWithCustomToken(auth, token);
    try {
      const resolved = await AuthRepository.resolveSession(cred.user, {
        restaurantId: resolvedRid,
        staffProfile: typeof resData === "object" ? resData?.profile : undefined,
      });
      if (resolved.role === "Owner") {
        Logger.warn("AuthRepo", "Rejected Owner login on Staff portal", { uid: cred.user.uid });
        throw new Error("No staff found with this ID. Owners must sign in on the Owner & Manager portal.");
      }
      return {
        session: resolved,
        staffProfile: typeof resData === "object" ? resData?.profile : undefined,
        ownerUid: typeof resData === "object" ? resData?.ownerUid || "" : "",
      };
    } catch (e) {
      Logger.error("AuthRepo", "Staff session resolution failed; signing out", e);
      await authSDK.signOut(auth);
      throw e;
    }
  }

  static async isMobileRegistered(e164, digits10) {
    const f = firestoreSDK;
    const candidates = [...new Set([e164, digits10].filter(Boolean))];
    if (!candidates.length) return false;
    try {
      const [byMobile, byPhone] = await Promise.all([
        f.getDocs(f.query(f.collection(db, "users"), f.where("mobile", "in", candidates))),
        f.getDocs(f.query(f.collection(db, "users"), f.where("phone", "in", candidates))),
      ]);
      return !byMobile.empty || !byPhone.empty;
    } catch {
      return false;
    }
  }

  static async registerOwnerAccount({ fullName, e164, digits10, email = "", password }) {
    const regRes = await callFunction("registerUser", {
      fullName,
      mobile: e164,
      phone: digits10,
      email,
      password,
      role: AppRoleConstants.ROLE_OWNER_SINGLE,
      portalType: AppRoleConstants.PORTAL_RESTAURANT,
    });

    const token = regRes?.token || regRes?.customToken;
    if (token) {
      await authSDK.signInWithCustomToken(auth, token);
    }
    return { user: auth.currentUser, regData: regRes };
  }

  static createRecaptchaVerifier(containerId) {
    return new authSDK.RecaptchaVerifier(auth, containerId, { size: "normal" });
  }

  static linkPhoneNumber(user, e164, verifier) {
    return authSDK.linkWithPhoneNumber(user, e164, verifier);
  }

  static signInWithPhoneNumber(e164, verifier) {
    return authSDK.signInWithPhoneNumber(auth, e164, verifier);
  }

  static async markPhoneVerified(uid) {
    await firestoreSDK.setDoc(
      firestoreSDK.doc(db, "users", uid),
      { phoneVerified: true, isVerified: true, updatedAt: firestoreSDK.serverTimestamp() },
      { merge: true },
    );
  }

  static async saveNewOwnerProfile(uid, { fullName = "", mobile = "", email = "" } = {}) {
    await firestoreSDK.setDoc(
      firestoreSDK.doc(db, "users", uid),
      {
        uid,
        fullName,
        mobile,
        email,
        role: AppRoleConstants.ROLE_OWNER_SINGLE,
        portalType: AppRoleConstants.PORTAL_RESTAURANT,
        isSetupComplete: false,
        restaurantId: "",
        phoneVerified: true,
        isVerified: true,
        status: "Active",
        createdAt: firestoreSDK.serverTimestamp(),
        updatedAt: firestoreSDK.serverTimestamp(),
      },
      { merge: true },
    );
  }

  static async completeRestaurantOnboarding(uid, rid, data) {
    const restaurantRef = rid
      ? firestoreSDK.doc(db, "restaurants", rid)
      : firestoreSDK.doc(firestoreSDK.collection(db, "restaurants"));
    const newRestaurantId = rid || restaurantRef.id;

    const restaurantPayload = {
      // 1. Root Level Searchable Identifiers & System Flags
      restaurantId: newRestaurantId,
      ownerUid: uid,
      restaurantName: data.restaurantName || "",
      ownerName: data.ownerName || "",
      status: "OPEN",
      isOpen: true,
      isSetupComplete: true,
      updatedAt: firestoreSDK.serverTimestamp(),
      ...(rid ? {} : { createdAt: firestoreSDK.serverTimestamp() }),

      // 2. Structured Domain Maps (Single Source of Truth)
      ownerProfile: {
        ownerFullName: data.ownerName || "",
        ownerEmail: data.ownerEmail || "",
        ownerMobile: data.phone || "",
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
        contactNumber: data.contactNumber || data.phone || "",
        contactEmail: data.ownerEmail || "",
        whatsappNumber: data.whatsappNumber || "",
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
    };

    await firestoreSDK.setDoc(restaurantRef, restaurantPayload, rid ? { merge: true } : undefined);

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
    return newRestaurantId;
  }

  static sendPasswordReset(email) {
    return authSDK.sendPasswordResetEmail(auth, email);
  }

  static signOut() {
    if (!FirebaseFlags.enabled) return Promise.resolve();
    return authSDK.signOut(auth);
  }
}
