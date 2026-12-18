/**
 * High-Speed Gzipped IndexedDB Workspace Cache
 * Persists gzip-compressed restaurant snapshots locally so repeat page loads & navigation
 * hydrate instant UI in <15ms while live Firestore listeners catch up cleanly.
 */
import { DataCompressor } from "./Compressor.js";

const DB_NAME = "restroone_perf_cache_v1";
const STORE_NAME = "snapshots";
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

let dbPromise = null;

function openCacheDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

const lastSaveTimers = new Map();
const lastStats = new Map();

export class CacheStore {
  static getStats(rid = "") {
    if (rid) return lastStats.get(rid) || null;
    const all = [...lastStats.values()];
    return all[all.length - 1] || null;
  }

  static scheduleWorkspaceSave(rid, workspace, delayMs = 350) {
    if (!rid || !workspace) return;
    clearTimeout(lastSaveTimers.get(rid));
    lastSaveTimers.set(
      rid,
      setTimeout(() => {
        CacheStore.saveWorkspaceSnapshot(rid, workspace).catch(() => {});
      }, delayMs),
    );
  }

  static async saveWorkspaceSnapshot(rid, workspace) {
    const db = await openCacheDb();
    if (!db || !rid || !workspace) return null;

    // Keep cached snapshot lean while preserving everything needed for instant cold/warm paint.
    const slimPayload = {
      settings: workspace.settings || {},
      categories: workspace.categories || [],
      categoryRecords: workspace.categoryRecords || [],
      menu: workspace.menu || [],
      floors: workspace.floors || [],
      floorRecords: workspace.floorRecords || [],
      tables: workspace.tables || [],
      orders: (workspace.orders || []).slice(0, 80),
      inventory: workspace.inventory || [],
      staff: workspace.staff || [],
      customers: (workspace.customers || []).slice(0, 120),
      plan: workspace.plan || "Account Plan",
    };

    const packed = await DataCompressor.compressJsonToBytes(slimPayload);
    const ratioPercent = packed.rawBytes
      ? Math.max(0, Math.round(((packed.rawBytes - packed.compressedBytes) / packed.rawBytes) * 100))
      : 0;

    const record = {
      key: `ws:${rid}`,
      restaurantId: rid,
      encoding: packed.encoding,
      rawBytes: packed.rawBytes,
      compressedBytes: packed.compressedBytes,
      ratioPercent,
      updatedAt: Date.now(),
      buffer: packed.bytes.buffer.slice(packed.bytes.byteOffset, packed.bytes.byteOffset + packed.bytes.byteLength),
    };

    await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });

    const stats = {
      restaurantId: rid,
      encoding: packed.encoding,
      rawBytes: packed.rawBytes,
      compressedBytes: packed.compressedBytes,
      ratioPercent,
      updatedAt: record.updatedAt,
    };
    lastStats.set(rid, stats);
    return stats;
  }

  static async loadWorkspaceSnapshot(rid) {
    const db = await openCacheDb();
    if (!db || !rid) return null;

    const record = await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(`ws:${rid}`);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    if (!record || !record.buffer) return null;
    if (Date.now() - Number(record.updatedAt || 0) > CACHE_TTL_MS) return null;

    try {
      const data = await DataCompressor.decompressBytesToJson(record.buffer, record.encoding || "gzip");
      lastStats.set(rid, {
        restaurantId: rid,
        encoding: record.encoding || "gzip",
        rawBytes: record.rawBytes || 0,
        compressedBytes: record.compressedBytes || 0,
        ratioPercent: record.ratioPercent || 0,
        updatedAt: record.updatedAt || 0,
      });
      return {
        data,
        stats: lastStats.get(rid),
      };
    } catch {
      return null;
    }
  }
}
