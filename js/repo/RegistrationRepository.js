/**
 * Restaurant Registration Repository
 * Mirrors Android `RegistrationRepository.kt` for persisting onboarding setup to Firestore & Storage.
 */
import { auth, callFunction, db, firestoreSDK } from "../config/firebase.js";
import { StorageService } from "../services/StorageService.js";
import { Logger } from "../utils/Logger.js";
import { SessionCache } from "../utils/SessionCache.js";

export class RegistrationRepository {
  static async completeRestaurantRegistration(registrationModel) {
    const activeUid = auth.currentUser?.uid || registrationModel.ownerUid;
    if (!activeUid) {
      throw new Error("Owner UID is required to complete registration.");
    }
    registrationModel.ownerUid = activeUid;

    Logger.info("RegistrationRepo", "Saving restaurant registration payload...", {
      ownerUid: activeUid,
      restaurantName: registrationModel.restaurantName,
    });

    // 1. Generate new restaurant document ID if not present
    const isExistingRestaurant = Boolean(String(registrationModel.restaurantId || "").trim());
    const resCollectionRef = firestoreSDK.collection(db, "restaurants");
    const restaurantRef = isExistingRestaurant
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

    // 3. Save Restaurant Document (ownerUid must match auth.currentUser.uid; never send subscription keys from client)
    const rawMap = registrationModel.toFirestoreMap();
    delete rawMap.subscription;
    delete rawMap.subscriptionId;
    delete rawMap.subscriptionStatus;
    delete rawMap.subscriptionExpiry;

    const restaurantPayload = {
      ...rawMap,
      ownerUid: activeUid,
      updatedAtServer: firestoreSDK.serverTimestamp(),
    };

    await firestoreSDK.setDoc(
      restaurantRef,
      restaurantPayload,
      isExistingRestaurant ? { merge: true } : undefined,
    );
    Logger.success("RegistrationRepo", "Restaurant document saved!", restaurantRef.id);

    // 4. Finalize setup server-side (initializes 30-day trial, links users/{uid}, marks isSetupComplete: true)
    Logger.info("RegistrationRepo", "Calling completeRestaurantSetup Cloud Function...", {
      restaurantId: restaurantRef.id,
      restaurantName: registrationModel.restaurantName,
    });
    await callFunction("completeRestaurantSetup", {
      restaurantId: restaurantRef.id,
      restaurantName: registrationModel.restaurantName || "",
    });
    SessionCache.invalidateRestaurant(restaurantRef.id);
    Logger.success("RegistrationRepo", "completeRestaurantSetup succeeded!", restaurantRef.id);

    return restaurantRef.id;
  }
}
