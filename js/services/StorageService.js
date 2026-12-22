/**
 * Firebase Storage Service (`restaurants/{restaurantId}/menu_images/{fileName}`)
 * Uploads menu item photos and returns their public download URLs.
 */
import { app } from "../config/firebase.js";
import { ImageCompressor } from "../utils/Compressor.js";
import { Logger } from "../utils/Logger.js";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const CACHE_CONTROL_IMMUTABLE = "public,max-age=31536000,immutable";

export class StorageService {
  static lastCompressionReport = null;

  static async uploadMenuImage(restaurantId, file) {
    if (!restaurantId) throw new Error("Restaurant ID is required to upload an image");
    if (!file || !(file instanceof File) || file.size === 0) {
      throw new Error("Select a valid image file");
    }
    if (!file.type.startsWith("image/")) {
      throw new Error("Only image files (PNG, JPG, WebP) are supported");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("Image size must be 8 MB or smaller");
    }

    const report = await ImageCompressor.compress(file, {
      maxWidth: 720,
      maxHeight: 720,
      targetBytes: 75 * 1024,
      initialQuality: 0.76,
      minQuality: 0.44,
    });
    StorageService.lastCompressionReport = report;
    Logger.info("Storage", "Menu image compressed before upload", report.summary);

    const baseName = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "_") || "item";
    const objectPath = `restaurants/${restaurantId}/menu_images/${Date.now()}_${baseName}.${report.ext}`;
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import(
      "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js"
    );
    const storage = getStorage(app);
    const storageRef = ref(storage, objectPath);
    const snapshot = await uploadBytes(storageRef, report.blob, {
      contentType: report.contentType,
      cacheControl: CACHE_CONTROL_IMMUTABLE,
    });
    return await getDownloadURL(snapshot.ref);
  }

  /**
   * Applies a compressed 1:1 center-crop to an image File and returns an optimized WebP/JPEG Blob.
   * @param {File} file
   * @param {number} [size=512]
   * @returns {Promise<Blob>}
   */
  static async cropImageSquare(file, size = 384) {
    const report = await ImageCompressor.compress(file, {
      square: true,
      size,
      targetBytes: 40 * 1024,
      initialQuality: 0.78,
      minQuality: 0.48,
    });
    StorageService.lastCompressionReport = report;
    return report.blob;
  }

  static async uploadRestaurantLogo(restaurantId, file) {
    if (!restaurantId) throw new Error("Restaurant ID is required to upload logo");
    if (!file || !(file instanceof File) || file.size === 0) {
      throw new Error("Select a valid logo image file");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("Logo image size must be 8 MB or smaller");
    }
    const report = await ImageCompressor.compress(file, {
      square: true,
      size: 384,
      targetBytes: 40 * 1024,
      initialQuality: 0.78,
      minQuality: 0.48,
    });
    StorageService.lastCompressionReport = report;
    Logger.info("Storage", "Logo compressed before upload", report.summary);

    const objectPath = `restaurants/${restaurantId}/branding/logo_${Date.now()}.${report.ext}`;
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import(
      "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js"
    );
    const storage = getStorage(app);
    const storageRef = ref(storage, objectPath);
    const snapshot = await uploadBytes(storageRef, report.blob, {
      contentType: report.contentType,
      cacheControl: CACHE_CONTROL_IMMUTABLE,
    });
    return await getDownloadURL(snapshot.ref);
  }

  static async uploadUpiQr(restaurantId, file) {
    if (!restaurantId) throw new Error("Restaurant ID is required to upload UPI QR");
    if (!file || !(file instanceof File) || file.size === 0) {
      throw new Error("Select a valid QR image file");
    }
    if (!file.type.startsWith("image/")) {
      throw new Error("Only image files (PNG, JPG, WebP) are supported");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("QR image size must be 8 MB or smaller");
    }

    const report = await ImageCompressor.compress(file, {
      maxWidth: 600,
      maxHeight: 600,
      targetBytes: 60 * 1024,
      initialQuality: 0.82,
      minQuality: 0.5,
      preferWebp: false,
    });
    StorageService.lastCompressionReport = report;
    Logger.info("Storage", "UPI QR compressed before upload", report.summary);

    const objectPath = `upi_qr/${restaurantId}.jpg`;
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import(
      "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js"
    );
    const storage = getStorage(app);
    const storageRef = ref(storage, objectPath);
    const snapshot = await uploadBytes(storageRef, report.blob, {
      contentType: "image/jpeg",
      cacheControl: "public,max-age=3600",
    });
    return await getDownloadURL(snapshot.ref);
  }

  static async uploadLegalDocument(restaurantId, docType, file) {
    if (!restaurantId) throw new Error("Restaurant ID is required to upload document");
    if (!file || !(file instanceof File) || file.size === 0) {
      throw new Error("Select a valid document image file");
    }
    if (!file.type.startsWith("image/")) {
      throw new Error("Only image files (PNG, JPG, WebP) are supported");
    }
    if (file.size > MAX_IMAGE_BYTES) {
      throw new Error("Document image size must be 8 MB or smaller");
    }

    const report = await ImageCompressor.compress(file, {
      maxWidth: 1200,
      maxHeight: 1200,
      targetBytes: 120 * 1024,
      initialQuality: 0.82,
      minQuality: 0.5,
      preferWebp: false,
    });
    StorageService.lastCompressionReport = report;
    Logger.info("Storage", `Legal document (${docType}) compressed before upload`, report.summary);

    const safeType = String(docType || "doc").replace(/[^a-zA-Z0-9_-]/g, "_");
    const objectPath = `restaurants/${restaurantId}/legal_docs/${safeType}_${Date.now()}.jpg`;
    const { getStorage, ref, uploadBytes, getDownloadURL } = await import(
      "https://www.gstatic.com/firebasejs/10.8.0/firebase-storage.js"
    );
    const storage = getStorage(app);
    const storageRef = ref(storage, objectPath);
    const snapshot = await uploadBytes(storageRef, report.blob, {
      contentType: "image/jpeg",
      cacheControl: CACHE_CONTROL_IMMUTABLE,
    });
    return await getDownloadURL(snapshot.ref);
  }
}
