/**
 * Firebase Storage Service (`restaurants/{restaurantId}/menu_images/{fileName}`)
 * Uploads menu item photos and returns their public download URLs.
 */
import { storage, storageSDK } from "../config/firebase.js";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export class StorageService {
  static async uploadMenuImage(restaurantId, file) {
    if (!restaurantId) throw new Error("Restaurant ID is required to upload an image");
    if (!file || !(file instanceof File) || file.size === 0) {
      throw new Error("Select a valid image file");
    }
    if (!file.type.startsWith("image/")) {
      throw new Error("Only image files (PNG, JPG, WebP) are supported");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("Image size must be 5 MB or smaller");
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const objectPath = `restaurants/${restaurantId}/menu_images/${Date.now()}_${safeName}`;
    const storageRef = storageSDK.ref(storage, objectPath);
    const snapshot = await storageSDK.uploadBytes(storageRef, file, {
      contentType: file.type,
    });
    return await storageSDK.getDownloadURL(snapshot.ref);
  }
}
