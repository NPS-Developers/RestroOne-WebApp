/**
 * 5-Minute SessionStorage Cache for Static Restaurant, Settings & Subscription Data
 * Reduces redundant Firestore reads across page navigations and modal mounts.
 */
import { Logger } from "./Logger.js";

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes
const KEY_PREFIX = "restroone_sc_";

function safeStorage() {
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage : null;
  } catch {
    return null;
  }
}

export class SessionCache {
  static get TTL_MS() {
    return DEFAULT_TTL_MS;
  }

  static get(key, ttlMs = DEFAULT_TTL_MS) {
    const store = safeStorage();
    if (!store || !key) return null;
    try {
      const raw = store.getItem(`${KEY_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.cachedAt !== "number") {
        store.removeItem(`${KEY_PREFIX}${key}`);
        return null;
      }
      if (Date.now() - parsed.cachedAt >= ttlMs) {
        store.removeItem(`${KEY_PREFIX}${key}`);
        Logger.debug("SessionCache", "Cache expired; removed entry", { key });
        return null;
      }
      console.log("⚡ [WEB-DEBUG] Fast-Load: Serving details from 5-min session cache (0 Firestore reads)", key);
      Logger.debug("SessionCache", "Cache hit", {
        key,
        ageSec: Math.round((Date.now() - parsed.cachedAt) / 1000),
      });
      return parsed.data;
    } catch {
      return null;
    }
  }

  static set(key, data) {
    const store = safeStorage();
    if (!store || !key) return false;
    try {
      store.setItem(
        `${KEY_PREFIX}${key}`,
        JSON.stringify({ cachedAt: Date.now(), data }),
      );
      Logger.debug("SessionCache", "Cache stored", { key });
      return true;
    } catch {
      return false;
    }
  }

  static remove(key) {
    const store = safeStorage();
    if (!store || !key) return;
    try {
      store.removeItem(`${KEY_PREFIX}${key}`);
    } catch {
      /* ignore */
    }
  }

  static getRestaurant(rid, ttlMs = DEFAULT_TTL_MS) {
    if (!rid) return null;
    return SessionCache.get(`restaurant_${rid}`, ttlMs);
  }

  static setRestaurant(rid, rawData) {
    if (!rid || !rawData) return false;
    return SessionCache.set(`restaurant_${rid}`, rawData);
  }

  static invalidateRestaurant(rid) {
    if (!rid) return;
    SessionCache.remove(`restaurant_${rid}`);
    Logger.debug("SessionCache", "Invalidated restaurant cache", { rid });
    // Also clear any cached authorized-restaurants list so stale raw snapshots are not reused.
    const store = safeStorage();
    if (!store) return;
    try {
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k && k.startsWith(`${KEY_PREFIX}auth_restaurants_`)) {
          store.removeItem(k);
        }
      }
    } catch {
      /* ignore */
    }
  }

  static getAuthorizedRestaurants(uid, ttlMs = DEFAULT_TTL_MS) {
    if (!uid) return null;
    return SessionCache.get(`auth_restaurants_${uid}`, ttlMs);
  }

  static setAuthorizedRestaurants(uid, list) {
    if (!uid || !Array.isArray(list)) return false;
    return SessionCache.set(`auth_restaurants_${uid}`, list);
  }

  static clearAll() {
    const store = safeStorage();
    if (!store) return;
    try {
      let cleared = 0;
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k && k.startsWith(KEY_PREFIX)) {
          store.removeItem(k);
          cleared++;
        }
      }
      if (cleared) Logger.debug("SessionCache", "Cleared sessionStorage cache entries", { cleared });
    } catch {
      /* ignore */
    }
  }
}
