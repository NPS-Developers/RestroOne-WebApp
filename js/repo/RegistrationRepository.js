/**
 * Restaurant Registration Repository
 * Mirrors Android `RegistrationRepository.kt` for persisting onboarding setup to Firestore.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { Logger } from "../utils/Logger.js";

export class RegistrationRepository {
  static async completeRestaurantRegistration(registrationModel) {
    Logger.info("RegistrationRepo", "Submitting registration payload...", registrationModel);

    // 1. Generate new restaurant document ID or use existing
    const resCollectionRef = firestoreSDK.collection(db, "restaurants");
    const restaurantRef = registrationModel.restaurantId
      ? firestoreSDK.doc(db, "restaurants", registrationModel.restaurantId)
      : firestoreSDK.doc(resCollectionRef);

    registrationModel.restaurantId = restaurantRef.id;

    // 2. Save Restaurant Document (with explicit ownerUid)
    await firestoreSDK.setDoc(restaurantRef, registrationModel.toFirestoreMap(), { merge: true });
    Logger.success("RegistrationRepo", "Restaurant created in Firestore!", restaurantRef.id);

    // 3. Update User Profile in users/{ownerUid}
    const userRef = firestoreSDK.doc(db, "users", registrationModel.ownerUid);
    await firestoreSDK.setDoc(
      userRef,
      {
        restaurantId: restaurantRef.id,
        restaurantIds: [restaurantRef.id],
        restaurantName: registrationModel.restaurantName,
        isSetupComplete: true,
        role: AppRoleConstants.ROLE_OWNER_SINGLE,
        portalType: AppRoleConstants.PORTAL_RESTAURANT,
        updatedAt: firestoreSDK.serverTimestamp(),
      },
      { merge: true },
    );

    Logger.success("RegistrationRepo", "User profile updated successfully!", registrationModel.ownerUid);

    return restaurantRef.id;
  }
}
