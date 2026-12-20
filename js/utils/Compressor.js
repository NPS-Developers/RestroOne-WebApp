/**
 * Client-side Image & Data Compression Utilities
 * - `ImageCompressor`: Canvas resize + WebP/JPEG adaptive quality compression before upload.
 * - `DataCompressor`: Recursive Firestore payload compaction, FNV-1a fingerprinting, and native gzip streams.
 */

const isPlainObject = (value) =>
  Boolean(value) &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

let cachedWebpSupport = null;
function supportsWebpEncode() {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  try {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 2;
    cachedWebpSupport = c.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || null), type, quality);
  });
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read selected image"));
    };
    img.src = url;
  });
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function runStreamTransform(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const out = await new Response(stream.readable).arrayBuffer();
  return new Uint8Array(out);
}

export function formatBytes(bytes = 0) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export class ImageCompressor {
  /**
   * Resizes and adaptively compresses an image File/Blob using WebP (or JPEG fallback).
   */
  static async compress(
    file,
    {
      maxWidth = 720,
      maxHeight = 720,
      square = false,
      size = 384,
      targetBytes = 75 * 1024,
      initialQuality = 0.76,
      minQuality = 0.44,
      preferWebp = true,
    } = {},
  ) {
    if (!file || !String(file.type || "").startsWith("image/")) {
      throw new Error("Only image files (PNG, JPG, WebP) are supported");
    }

    const originalBytes = Number(file.size) || 0;
    if (file.type === "image/svg+xml" && originalBytes > 0 && originalBytes <= targetBytes) {
      return {
        blob: file,
        originalBytes,
        compressedBytes: originalBytes,
        savedBytes: 0,
        ratioPercent: 0,
        width: 0,
        height: 0,
        contentType: file.type,
        ext: "svg",
        summary: `${formatBytes(originalBytes)} → ${formatBytes(originalBytes)}`,
      };
    }

    const img = await loadImageElement(file);
    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;

    let sx = 0;
    let sy = 0;
    let sw = natW;
    let sh = natH;
    let outW = natW;
    let outH = natH;

    if (square) {
      const side = Math.min(natW, natH);
      sx = Math.floor((natW - side) / 2);
      sy = Math.floor((natH - side) / 2);
      sw = side;
      sh = side;
      outW = Math.min(size, side);
      outH = outW;
    } else {
      const scale = Math.min(1, maxWidth / natW, maxHeight / natH);
      outW = Math.max(1, Math.round(natW * scale));
      outH = Math.max(1, Math.round(natH * scale));
    }

    const mime = preferWebp && supportsWebpEncode() ? "image/webp" : "image/jpeg";
    const ext = mime === "image/webp" ? "webp" : "jpg";

    const renderAt = async (w, h, quality) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      if (mime === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      return canvasToBlob(canvas, mime, quality);
    };

    let bestBlob = null;
    let bestW = outW;
    let bestH = outH;
    let quality = initialQuality;
    let curW = outW;
    let curH = outH;

    for (let step = 0; step < 5; step += 1) {
      const candidate = await renderAt(curW, curH, quality);
      if (candidate && (!bestBlob || candidate.size < bestBlob.size)) {
        bestBlob = candidate;
        bestW = curW;
        bestH = curH;
      }
      if (bestBlob && bestBlob.size <= targetBytes) break;
      quality = Math.max(minQuality, Number((quality - 0.1).toFixed(2)));
      if (step >= 2 && bestBlob && bestBlob.size > targetBytes * 1.15 && (curW > 240 || curH > 240)) {
        curW = Math.max(160, Math.round(curW * 0.75));
        curH = Math.max(160, Math.round(curH * 0.75));
      }
    }

    if (!bestBlob) throw new Error("Failed to compress image");

    // Preserve already tiny uploads if canvas re-encoding wasn't smaller and dimensions fit.
    const useOriginal =
      !square &&
      outW === natW &&
      outH === natH &&
      originalBytes > 0 &&
      originalBytes <= targetBytes &&
      originalBytes <= bestBlob.size;

    const finalBlob = useOriginal ? file : bestBlob;
    const finalMime = useOriginal ? file.type || mime : mime;
    const compressedBytes = finalBlob.size || originalBytes;
    const savedBytes = Math.max(0, originalBytes - compressedBytes);
    const ratioPercent = originalBytes ? Math.round((savedBytes / originalBytes) * 100) : 0;

    return {
      blob: finalBlob,
      originalBytes,
      compressedBytes,
      savedBytes,
      ratioPercent,
      width: useOriginal ? natW : bestW,
      height: useOriginal ? natH : bestH,
      contentType: finalMime,
      ext: useOriginal ? String(file.name || "img").split(".").pop() || ext : ext,
      summary: `${formatBytes(originalBytes)} → ${formatBytes(compressedBytes)}${ratioPercent > 0 ? ` (${ratioPercent}% saved)` : ""}`,
    };
  }
}

export class DataCompressor {
  static supportsGzip() {
    return typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";
  }

  /**
   * Compacts plain payloads for Firestore writes while keeping Android-compatible field names
   * and leaving Firestore sentinels (serverTimestamp / increment) untouched.
   */
  static compactDocument(value) {
    if (value === undefined) return undefined;
    if (value === null || typeof value !== "object") {
      return typeof value === "string" ? value.replace(/[ \t]+\n/g, "\n").trimEnd() : value;
    }
    if (Array.isArray(value)) {
      return value
        .map((item) => DataCompressor.compactDocument(item))
        .filter((item) => item !== undefined);
    }
    if (!isPlainObject(value)) {
      return value;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const compacted = DataCompressor.compactDocument(v);
      if (compacted !== undefined) out[k] = compacted;
    }
    return out;
  }

  static fingerprint(value) {
    const str = JSON.stringify(DataCompressor.compactDocument(value) ?? null);
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(36);
  }

  static async compressJsonToBytes(obj) {
    const json = JSON.stringify(DataCompressor.compactDocument(obj) ?? null);
    const rawBytes = new TextEncoder().encode(json);
    if (!DataCompressor.supportsGzip() || rawBytes.length < 128) {
      return {
        bytes: rawBytes,
        encoding: "json",
        rawBytes: rawBytes.length,
        compressedBytes: rawBytes.length,
      };
    }
    try {
      const gz = await runStreamTransform(rawBytes, new CompressionStream("gzip"));
      if (gz.length < rawBytes.length) {
        return {
          bytes: gz,
          encoding: "gzip",
          rawBytes: rawBytes.length,
          compressedBytes: gz.length,
        };
      }
    } catch {
      /* fallback cleanly to compact JSON */
    }
    return {
      bytes: rawBytes,
      encoding: "json",
      rawBytes: rawBytes.length,
      compressedBytes: rawBytes.length,
    };
  }

  static async decompressBytesToJson(bytes, encoding = "gzip") {
    const uint = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (encoding === "gzip" && DataCompressor.supportsGzip()) {
      const raw = await runStreamTransform(uint, new DecompressionStream("gzip"));
      return JSON.parse(new TextDecoder().decode(raw));
    }
    return JSON.parse(new TextDecoder().decode(uint));
  }

  static async compressJsonToToken(obj) {
    const packed = await DataCompressor.compressJsonToBytes(obj);
    if (packed.encoding === "gzip") {
      return `gz1:${bytesToBase64(packed.bytes)}`;
    }
    return new TextDecoder().decode(packed.bytes);
  }

  static async decompressTokenToJson(token) {
    if (!token || typeof token !== "string") return null;
    try {
      if (token.startsWith("gz1:")) {
        if (!DataCompressor.supportsGzip()) return null;
        const bytes = base64ToBytes(token.slice(4));
        return await DataCompressor.decompressBytesToJson(bytes, "gzip");
      }
      return JSON.parse(token);
    } catch {
      return null;
    }
  }
}
