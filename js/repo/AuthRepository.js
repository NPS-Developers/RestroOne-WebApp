/**
 * Auth Repository (Firebase Auth logins, Cloud Function logins, Phone OTP)
 * Delegates session/RBAC resolution to `SessionResolver` and owner signup/onboarding to `OwnerOnboardingRepository`.
 */
import { auth, authSDK, callFunction, FirebaseFlags } from "../config/firebase.js";
import { SessionResolver } from "../services/SessionResolver.js";
import { CacheStore } from "../utils/CacheStore.js";
import { Logger } from "../utils/Logger.js";
import { SessionCache } from "../utils/SessionCache.js";
import { OwnerOnboardingRepository } from "./OwnerOnboardingRepository.js";

function isFnMissing(err) {
  return err?.code === "functions/not-found" || String(err?.message || "").includes("not-found");
}

function mapCredentialError(err, defaultMessage) {
  const code = String(err?.code || "");
  const msg = String(err?.message || "").replace(/^Firebase:\s*/i, "").trim();
  if (
    code === "functions/unauthenticated" ||
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found"
  ) {
    if (msg && !/^(unauthenticated|internal|unknown)$/i.test(msg)) {
      return new Error(msg);
    }
    return new Error(defaultMessage);
  }
  return err;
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

  static resolveSession(user, hints = {}) {
    return SessionResolver.resolve(user, hints);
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
    let data;
    try {
      data = await callFunction("authenticateUser", { mobile: e164Mobile, password });
    } catch (err) {
      Logger.error("AuthRepo", "authenticateUser failed", { code: err?.code, message: err?.message });
      throw mapCredentialError(err, "Invalid phone number or password. Please check and try again.");
    }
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
      const resolved = await AuthRepository.resolveSession(cred.user, {
        restaurantId: data.restaurantId || data.user?.restaurantId || "",
        restaurantIds: data.restaurantIds || data.user?.restaurantIds || [],
        role: data.role || data.user?.role || "",
        userProfile: data.user || null,
      });
      if (!["Owner", "Admin"].includes(resolved.role)) {
        Logger.warn("AuthRepo", "Rejected non-owner login on Owner portal", {
          uid: cred.user.uid,
          role: resolved.role,
          sourceRole: resolved.sourceRole,
        });
        throw new Error("Manager and Staff accounts must log in via the Staff Login Portal.");
      }
      return resolved;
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
          throw mapCredentialError(fallbackErr, "Invalid Staff ID, mobile number, or password.");
        }
      } else {
        const code = String(err?.code || "");
        if (code === "functions/internal" || code === "functions/not-found") {
          throw new Error("No staff found with this ID or mobile number.");
        }
        throw mapCredentialError(err, "Invalid Staff ID, mobile number, or password.");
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

  static isMobileRegistered(e164, digits10) {
    return OwnerOnboardingRepository.isMobileRegistered(e164, digits10);
  }

  static registerOwnerAccount(payload) {
    return OwnerOnboardingRepository.registerOwnerAccount(payload);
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

  static markPhoneVerified(uid) {
    return OwnerOnboardingRepository.markPhoneVerified(uid);
  }

  static saveNewOwnerProfile(uid, profile) {
    return OwnerOnboardingRepository.saveNewOwnerProfile(uid, profile);
  }

  static completeRestaurantOnboarding(uid, rid, data) {
    return OwnerOnboardingRepository.completeRestaurantOnboarding(uid, rid, data);
  }

  static sendPasswordReset(email) {
    return authSDK.sendPasswordResetEmail(auth, email);
  }

  static async signOut() {
    Logger.info("AuthRepo", "Clearing SessionCache & IndexedDB CacheStore and signing out of Firebase Auth");
    await CacheStore.clearAll().catch(() => {});
    if (!FirebaseFlags.enabled) return Promise.resolve();
    return authSDK.signOut(auth);
  }
}
