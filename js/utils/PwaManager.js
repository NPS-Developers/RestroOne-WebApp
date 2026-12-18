/**
 * RestroOne PWA Lifecycle, Install Prompt & Offline Status Manager
 */
import { ErrorHandler } from "./ErrorHandler.js";

let initialized = false;
let deferredPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function updateInstallButtons() {
  const buttons = document.querySelectorAll("[data-pwa-install]");
  const show = Boolean(deferredPrompt) && !isStandaloneMode();
  buttons.forEach((btn) => {
    btn.hidden = !show;
  });
}

function syncOnlineStatusBadge(announce = false) {
  const online = navigator.onLine !== false;
  document.documentElement.classList.toggle("is-offline", !online);
  document.querySelectorAll("[data-offline-badge]").forEach((el) => {
    el.hidden = online;
  });
  if (announce) {
    ErrorHandler.showToast(
      online
        ? "Back online — cloud sync active"
        : "Offline mode — working from compressed local cache",
    );
  }
}

export const PwaManager = {
  canInstall: () => Boolean(deferredPrompt) && !isStandaloneMode(),
  isStandalone: isStandaloneMode,

  async triggerInstall() {
    if (!deferredPrompt) {
      ErrorHandler.showToast("Open browser menu and tap 'Install App' or 'Add to Home Screen'");
      return false;
    }
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    updateInstallButtons();
    await promptEvent.prompt();
    const result = await promptEvent.userChoice.catch(() => ({ outcome: "dismissed" }));
    if (result?.outcome === "accepted") {
      ErrorHandler.showToast("RestroOne app installed!");
      return true;
    }
    return false;
  },

  refreshUI() {
    updateInstallButtons();
    syncOnlineStatusBadge(false);
  },

  init() {
    if (initialized || typeof window === "undefined") return;
    initialized = true;

    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferredPrompt = event;
      updateInstallButtons();
    });

    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      updateInstallButtons();
      ErrorHandler.showToast("RestroOne installed on your device");
    });

    window.addEventListener("online", () => syncOnlineStatusBadge(true));
    window.addEventListener("offline", () => syncOnlineStatusBadge(true));

    document.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-action='pwa-install'], [data-pwa-install]");
      if (!btn) return;
      event.preventDefault();
      PwaManager.triggerInstall();
    });

    if ("serviceWorker" in navigator) {
      const registerSw = () => {
        navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
      };
      if (document.readyState === "complete") registerSw();
      else window.addEventListener("load", registerSw, { once: true });
    }

    syncOnlineStatusBadge(false);
    updateInstallButtons();
  },
};
