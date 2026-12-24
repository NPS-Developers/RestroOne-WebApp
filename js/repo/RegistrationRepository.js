/**
 * Restaurant Registration Repository
 * Mirrors Android `RegistrationRepository.kt` for persisting onboarding setup to Firestore & Storage.
 */
import { db, firestoreSDK } from "../config/firebase.js";
import { AppRoleConstants } from "../constants/AppRoleConstants.js";
import { StorageService } from "../services/StorageService.js";
import { Logger } from "../utils/Logger.js";
import { PhoneFormatter } from "../utils/PhoneFormatter.js";

export class RegistrationRepository {
  static async completeRestaurantRegistration(registrationModel) {
    Logger.info("RegistrationRepo", "Saving restaurant registration payload...", {
      ownerUid: registrationModel.ownerUid,
      restaurantName: registrationModel.restaurantName,
    });

    if (!registrationModel.ownerUid) {
      throw new Error("Owner UID is required to complete registration.");
    }

    // 1. Generate new restaurant document ID if not present
    const resCollectionRef = firestoreSDK.collection(db, "restaurants");
    const restaurantRef = registrationModel.restaurantId
      ? firestoreSDK.doc(db, "restaurants", registrationModel.restaurantId)
      : firestoreSDK.doc(resCollectionRef);

    registrationModel.restaurantId = restaurantRef.id;

    // 2. Upload 1:1 cropped restaurant logo if a new image file was selected
    if (registrationModel.logoFile instanceof File) {
      Logger.info("RegistrationRepo", "Cropping & uploading 1:1 restaurant logo...", {
        restaurantId: restaurantRef.id,
      });
      registrationModel.restaurantLogoUri = await StorageService.uploadRestaurantLogo(
        restaurantRef.id,
        registrationModel.logoFile,
      );
      Logger.success("RegistrationRepo", "Restaurant logo uploaded!", registrationModel.restaurantLogoUri);
    }

    // 3. Save Restaurant Document (includes explicit ownerUid for Security Rules)
    await firestoreSDK.setDoc(
      restaurantRef,
      { ...registrationModel.toFirestoreMap(), updatedAtServer: firestoreSDK.serverTimestamp() },
      { merge: true },
    );
    Logger.success("RegistrationRepo", "Restaurant document created!", restaurantRef.id);

    // 4. Update User Profile in users/{ownerUid}
    const normalizedMobile = PhoneFormatter.format(registrationModel.ownerMobile);
    const userRef = firestoreSDK.doc(db, "users", registrationModel.ownerUid);
    await firestoreSDK.setDoc(
      userRef,
      {
        uid: registrationModel.ownerUid,
        fullName: registrationModel.ownerFullName,
        mobile: normalizedMobile,
        phone: normalizedMobile,
        email: registrationModel.ownerEmail,
        role: AppRoleConstants.ROLE_OWNER_SINGLE,
        portalType: AppRoleConstants.PORTAL_RESTAURANT,
        restaurantId: restaurantRef.id,
        restaurantIds: [restaurantRef.id],
        restaurantName: registrationModel.restaurantName,
        isSetupComplete: true,
        isRestaurantSetup: true,
        updatedAt: firestoreSDK.serverTimestamp(),
      },
      { merge: true },
    );

    Logger.success("RegistrationRepo", "User profile updated with setup status!", registrationModel.ownerUid);

    return restaurantRef.id;
  }
}
