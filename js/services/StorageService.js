/**
 * Firebase Storage Service (`restaurants/{restaurantId}/menu_images/{fileName}`)
 * Uploads menu item photos and returns their public download URLs.
 */
import { app } from "../config/firebase.js";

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
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import(
      "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js"
    );
    const storage = getStorage(app);
    const storageRef = ref(storage, objectPath);
    const snapshot = await uploadBytes(storageRef, file, {
      contentType: file.type,
    });
    return await getDownloadURL(snapshot.ref);
  }

  /**
   * Applies a 1:1 center-crop (WhatsApp DP style) to an image File and returns a JPEG Blob.
   * @param {File} file
   * @param {number} [size=512]
   * @returns {Promise<Blob>}
   */
  static cropImageSquare(file, size = 512) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type?.startsWith("image/")) {
        reject(new Error("Only image files (PNG, JPG, WebP) are supported"));
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
          const sx = Math.floor(((img.naturalWidth || img.width) - side) / 2);
          const sy = Math.floor(((img.naturalHeight || img.height) - side) / 2);
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(url);
              if (!blob) reject(new Error("Failed to crop image"));
              else resolve(blob);
            },
            "image/jpeg",
            0.9,
          );
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Could not read selected image"));
      };
      img.src = url;
    });
  }

  static async uploadRestaurantLogo(restaurantId, file) {
    if (!restaurantId) throw new Error("Restaurant ID is required to upload logo");
    if (!file || !(file instanceof File) || file.size === 0) {
      throw new Error("Select a valid logo image file");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("Logo image size must be 5 MB or smaller");
    }
    const croppedBlob = await StorageService.cropImageSquare(file, 512);
    const objectPath = `restaurants/${restaurantId}/branding/logo_${Date.now()}.jpg`;
    const storageRef = storageSDK.ref(storage, objectPath);
    const snapshot = await storageSDK.uploadBytes(storageRef, croppedBlob, {
      contentType: "image/jpeg",
    });
    return await storageSDK.getDownloadURL(snapshot.ref);
  }
}
