/**
 * Auth Repository (`users/{uid}`, `restaurants/{rid}/members/{uid}`, Cloud Function logins, Phone OTP)
 * Pure Firebase Auth / Firestore / Cloud Functions layer — no DOM or browser storage access.
 */
import { auth, db, authSDK, firestoreSDK, callFunction, FirebaseFlags } from "../config/firebase.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { UserModel } from "../models/UserModel.js";
import { DEFAULT_ROLE_MAP } from "../models/StaffModel.js";

function isFnMissing(err) {
  return err?.code === "functions/not-found" || String(err?.message || "").includes("not-found");
}

export class AuthRepository {
  static currentUser() {
    return auth.currentUser;
  }

  static observeAuthState() {
    if (!FirebaseFlags.enabled) return Promise.resolve(null);
    return new Promise((resolve) => {
      const stop = authSDK.onAuthStateChanged(auth, (user) => {
        queueMicrotask(() => {
          stop();
          resolve(user || null);
        });
      });
    });
  }

  static async resolveSession(user, hints = {}) {
    const f = firestoreSDK;
    const [token, userDoc] = await Promise.all([
      user.getIdTokenResult(),
      f.getDoc(f.doc(db, "users", user.uid)).catch(() => null),
    ]);
    let profile = null;
    let staffDocId = "";

    if (userDoc?.exists()) profile = userDoc.data();

    if (!profile) {
      const staffSnap = await f
        .getDocs(f.query(f.collectionGroup(db, "staff"), f.where("authUid", "==", user.uid)))
        .catch(() => ({ size: 0, docs: [] }));

      if (staffSnap.size === 1) {
        const docSnap = staffSnap.docs[0];
        const parts = docSnap.ref.path.split("/");
        if (parts[0] !== "restaurants" || parts.length !== 4) {
          throw new Error("Invalid staff account path");
        }
        profile = {
          ...docSnap.data(),
          restaurantId: parts[1],
          fullName: docSnap.data().staffName || docSnap.data().fullName,
          isVerified: true,
        };
        staffDocId = docSnap.id;
      } else if (hints.restaurantId) {
        const rid = String(hints.restaurantId).trim();
        const byUid = await f.getDoc(f.doc(db, "restaurants", rid, "staff", user.uid)).catch(() => null);
        if (byUid?.exists()) {
          profile = {
            ...byUid.data(),
            restaurantId: rid,
            fullName: byUid.data().staffName || byUid.data().fullName,
            isVerified: true,
          };
          staffDocId = byUid.id;
        } else {
          const byAuthUid = await f
            .getDocs(f.query(f.collection(db, "restaurants", rid, "staff"), f.where("authUid", "==", user.uid)))
            .catch(() => ({ size: 0, docs: [] }));
          if (byAuthUid.size === 1) {
            const docSnap = byAuthUid.docs[0];
            profile = {
              ...docSnap.data(),
              restaurantId: rid,
              fullName: docSnap.data().staffName || docSnap.data().fullName,
              isVerified: true,
            };
            staffDocId = docSnap.id;
          }
        }
      }

      if (!profile && !token.claims.appRole && !token.claims.role && token.claims.admin !== true) {
        throw new Error("Account has no unique authorized staff binding. Link its Firebase UID on the backend.");
      }
      if (!profile) {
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
      throw new Error("No restaurant is linked to this account.");
    }

    const setupComplete =
      profile.isSetupComplete === true ||
      (verifiedRestaurantIds.length > 0 && profile.isSetupComplete !== false);

    return new UserModel({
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
  }

  static async loginWithEmail(email, password) {
    const cred = await authSDK.signInWithEmailAndPassword(auth, email, password);
    try {
      return await AuthRepository.resolveSession(cred.user);
    } catch (e) {
      await authSDK.signOut(auth);
      throw e;
    }
  }

  static async loginOwnerByMobile(e164Mobile, password) {
    const data = await callFunction("authenticateUser", { mobile: e164Mobile, password });
    if (!data?.token) throw new Error("No authentication token returned");
    const cred = await authSDK.signInWithCustomToken(auth, data.token);
    try {
      return await AuthRepository.resolveSession(cred.user, {
        restaurantId: data.restaurantId || data.user?.restaurantId || "",
        restaurantIds: data.restaurantIds || data.user?.restaurantIds || [],
        role: data.role || data.user?.role || "",
      });
    } catch (e) {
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
    let resData;
    try {
      resData = await callFunction("authenticateStaff", payload);
    } catch (err) {
      if (isFnMissing(err)) {
        try {
          resData = await callFunction("staffLogin", payload);
        } catch (fallbackErr) {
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
    if (!token) throw new Error("No staff found with this ID or mobile number.");

    const resolvedRid = (typeof resData === "object" && resData?.restaurantId) || restaurantId;
    const cred = await authSDK.signInWithCustomToken(auth, token);
    try {
      const resolved = await AuthRepository.resolveSession(cred.user, {
        restaurantId: resolvedRid,
        staffProfile: typeof resData === "object" ? resData?.profile : undefined,
      });
      if (resolved.role === "Owner") {
        throw new Error("No staff found with this ID. Owners must sign in on the Owner & Manager portal.");
      }
      return {
        session: resolved,
        staffProfile: typeof resData === "object" ? resData?.profile : undefined,
        ownerUid: typeof resData === "object" ? resData?.ownerUid || "" : "",
      };
    } catch (e) {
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
    const newRestaurantId = restaurantRef.id;

    const restaurantPayload = {
      restaurantId: newRestaurantId,
      ownerUid: uid,
      ownerId: uid,
      status: "Active",
      restaurantName: data.restaurantName,
      ownerName: data.ownerName,
      ownerEmail: data.ownerEmail || "",
      contactPhone: data.phone,
      phone: data.phone,
      address: data.address,
      gstNumber: data.gstin || "",
      gstin: data.gstin || "",
      fssaiNumber: data.fssai || "",
      fssai: data.fssai || "",
      chargeTaxOnBills: Boolean(data.taxEnabled),
      taxEnabled: Boolean(data.taxEnabled),
      defaultTaxRate: String(data.taxRate ?? 0),
      taxRate: Number(data.taxRate) || 0,
      receiptPrefix: data.receiptPrefix || "RO",
      upiId: data.upiId || "",
      taxSettings: {
        chargeTaxOnBills: Boolean(data.taxEnabled),
        defaultTaxRate: Number(data.taxRate) || 0,
        gstNumber: data.gstin || "",
        fssaiNumber: data.fssai || "",
        taxLabel: "GST",
      },
      billingPrinterSettings: {
        invoicePrefix: data.receiptPrefix || "RO",
        showLogoOnReceipts: Boolean(data.showLogo),
        showCustomerInfo: Boolean(data.showCustomer),
      },
      upiSettings: { upiId: data.upiId || "" },
      setupCompleted: true,
      isSetupComplete: true,
      updatedAt: firestoreSDK.serverTimestamp(),
    };
    if (!rid) {
      restaurantPayload.createdAt = firestoreSDK.serverTimestamp();
    }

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
