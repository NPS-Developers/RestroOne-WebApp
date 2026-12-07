/**
 * Legal & Account Deletion Repository
 * Reuses existing Firebase Auth / Firestore / Cloud Functions configuration (`js/config/firebase.js`).
 */
import { auth, db, authSDK, firestoreSDK, callFunction } from "../js/config/firebase.js";
import { Logger } from "../js/utils/Logger.js";

function isFnMissing(err) {
  return err?.code === "functions/not-found" || String(err?.message || "").includes("not-found");
}

export class LegalRepository {
  static currentUser() {
    return auth.currentUser;
  }

  static createRecaptchaVerifier(containerId) {
    return new authSDK.RecaptchaVerifier(auth, containerId, { size: "normal" });
  }

  static sendOtp(e164Mobile, verifier) {
    return authSDK.signInWithPhoneNumber(auth, e164Mobile, verifier);
  }

  /**
   * Submits an identity-verified account deletion request.
   * Requires an active Firebase Auth user (`auth.currentUser`) verified via OTP or existing session.
   */
  static async submitDeletionRequest(payload) {
    const user = auth.currentUser;
    if (!user?.uid) {
      throw new Error("Identity verification via OTP is required before submitting a deletion request.");
    }

    const requestPayload = {
      uid: user.uid,
      verifiedPhone: user.phoneNumber || payload.mobile,
      mobile: payload.mobile,
      staffId: payload.staffId || "",
      accountType: payload.accountType,
      restaurantIdentifier: payload.restaurantIdentifier || "",
      reason: payload.reason || "",
      contactEmail: payload.contactEmail || "",
      source: "web_delete_account",
    };

    try {
      Logger.info("Legal", "Calling requestAccountDeletion Cloud Function", {
        accountType: requestPayload.accountType,
        mobile: requestPayload.mobile,
      });
      const res = await callFunction("requestAccountDeletion", requestPayload);
      Logger.success("Legal", "Account deletion request accepted via Cloud Function", res);
      return {
        referenceId: res?.referenceId || res?.requestId || res?.id || `DEL-${Date.now().toString(36).toUpperCase()}`,
        status: res?.status || "Submitted",
        submittedAt: new Date().toISOString(),
      };
    } catch (err) {
      if (!isFnMissing(err)) {
        Logger.error("Legal", "requestAccountDeletion failed", err);
        throw err;
      }
      Logger.warn("Legal", "requestAccountDeletion not deployed; recording verified deletion request in Firestore");
    }

    const reqRef = firestoreSDK.doc(firestoreSDK.collection(db, "account_deletion_requests"));
    const referenceId = `DEL-${reqRef.id.slice(0, 8).toUpperCase()}`;
    await firestoreSDK.setDoc(reqRef, {
      ...requestPayload,
      referenceId,
      status: "Submitted",
      createdAt: firestoreSDK.serverTimestamp(),
      updatedAt: firestoreSDK.serverTimestamp(),
    });
    Logger.success("Legal", "Account deletion request stored in Firestore", { referenceId });
    return {
      referenceId,
      status: "Submitted",
      submittedAt: new Date().toISOString(),
    };
  }
}
