/**
 * Lightweight Structured Browser Console Logger (Android Logcat-style tagging)
 */
export const Logger = {
  debug: (tag, message, data = "") => {
    console.debug(`%c🔍 [${tag}] ${message}`, "color: #6b7280; font-weight: bold;", data);
  },
  info: (tag, message, data = "") => {
    console.log(`%c🚀 [${tag}] ${message}`, "color: #3b82f6; font-weight: bold;", data);
  },
  success: (tag, message, data = "") => {
    console.log(`%c🟢 [${tag}] ${message}`, "color: #10b981; font-weight: bold;", data);
  },
  warn: (tag, message, data = "") => {
    console.warn(`%c⚠️ [${tag}] ${message}`, "color: #f59e0b; font-weight: bold;", data);
  },
  error: (tag, message, error = "") => {
    console.error(`%c❌ [${tag}] ${message}`, "color: #ef4444; font-weight: bold;", error);
  },
};
