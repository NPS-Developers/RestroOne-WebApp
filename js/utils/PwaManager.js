/**
 * MultiRestro PWA Lifecycle, Topbar Windows App Trigger & Main-Screen Install Popup
 */
import { ErrorHandler } from "./ErrorHandler.js";

const WIN_INSTALLED_KEY = "restroone_win_app_installed";

let initialized = false;
let deferredPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

function isMarkedInstalled() {
  try {
    return localStorage.getItem(WIN_INSTALLED_KEY) === "1";
  } catch {
    return false;
  }
}

function markInstalled(flag = true) {
  try {
    if (flag) localStorage.setItem(WIN_INSTALLED_KEY, "1");
    else localStorage.removeItem(WIN_INSTALLED_KEY);
  } catch {
    /* ignore storage limits */
  }
  updateInstallButtons();
}

function updateInstallButtons() {
  const standalone = isStandaloneMode();
  const showInstall = Boolean(deferredPrompt) && !standalone;
  document.querySelectorAll("[data-pwa-install]").forEach((btn) => {
    btn.hidden = !showInstall;
  });

  const showWinTopbar = !standalone && !isMarkedInstalled();
  document.querySelectorAll("[data-windows-topbar]").forEach((btn) => {
    btn.hidden = !showWinTopbar;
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

function ensureWindowsPopupDialog() {
  let dialog = document.getElementById("windows-install-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "windows-install-dialog";
    dialog.setAttribute("aria-labelledby", "windows-modal-title");
    document.body.appendChild(dialog);
  }

  dialog.classList.add("win-install-dialog");
  dialog.innerHTML = `
    <div class="modal-header">
      <div class="win-modal-title-row">
        <span class="win-modal-badge" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" focusable="false">
            <path fill="#1d74d8" d="M2 3.5 11 2.2v8.9H2V3.5zm10.2-1.5L22 .6v10.5h-9.8V2zM2 12.2h9v8.9L2 19.8v-7.6zm10.2 0H22v10.6l-9.8-1.4v-9.2z"/>
          </svg>
        </span>
        <div>
          <h2 id="windows-modal-title">Download MultiRestro for Windows</h2>
          <small class="muted">Fast Standalone Desktop App · Offline Cache · Thermal Receipts</small>
        </div>
      </div>
      <button type="button" class="icon-button" data-win-close aria-label="Close dialog">×</button>
    </div>
    <div class="modal-body win-modal-body">
      <div class="win-highlights-grid">
        <div class="win-highlight-card">
          <strong>Desktop App Window</strong>
          <span>Opens directly from Windows Start Menu &amp; Taskbar with clean app framing.</span>
        </div>
        <div class="win-highlight-card">
          <strong>High-Speed Offline Cache</strong>
          <span>Compressed menu, POS, KDS &amp; shell assets load quickly even on slow Wi-Fi.</span>
        </div>
        <div class="win-highlight-card">
          <strong>1:1 Firebase Sync</strong>
          <span>Orders, tables, staff &amp; 80mm/58mm bills stay synced with Mobile &amp; Web.</span>
        </div>
      </div>
      <div class="win-install-steps">
        <div class="win-step-card">
          <span class="win-step-title">1. Google Chrome (Windows 10 / 11)</span>
          <p>Address bar ke right side me <strong>Install MultiRestro</strong> icon par click karein aur <strong>Install</strong> dabayein (ya menu <strong>⋮ → Cast, save, and share → Install page as app…</strong>).</p>
        </div>
        <div class="win-step-card">
          <span class="win-step-title">2. Microsoft Edge (Windows 10 / 11)</span>
          <p>Address bar me <strong>App available</strong> icon par click karein aur <strong>Install</strong> dabayein (ya menu <strong>⋯ → Apps → Install this site as an app</strong>).</p>
        </div>
      </div>
      <p class="win-install-hint" data-win-hint hidden></p>
      <div class="form-actions win-modal-actions">
        <button type="button" class="inline-link win-already-btn" data-win-mark-installed>Already Installed (Hide Top Icon)</button>
        <div class="row-start" style="gap:8px;margin-left:auto">
          <button type="button" class="button secondary" data-win-close>Close</button>
          <button type="button" class="button" data-win-install-now>${deferredPrompt ? "Install Windows App Now" : "Check & Install Now"}</button>
        </div>
      </div>
    </div>`;

  if (dialog.dataset.winBound !== "1") {
    dialog.dataset.winBound = "1";
    dialog.addEventListener("click", async (event) => {
      if (event.target === dialog || event.target.closest("[data-win-close]")) {
        if (dialog.open) dialog.close();
        return;
      }
      if (event.target.closest("[data-win-mark-installed]")) {
        markInstalled(true);
        if (dialog.open) dialog.close();
        ErrorHandler.showToast("Windows app icon hidden from top bar");
        return;
      }
      if (event.target.closest("[data-win-install-now]")) {
        if (PwaManager.canInstall()) {
          const accepted = await PwaManager.triggerInstall();
          if (accepted && dialog.open) dialog.close();
          return;
        }
        const hint = dialog.querySelector("[data-win-hint]");
        if (hint) {
          hint.hidden = false;
          hint.textContent = "Address bar ke right side me Install (⊞) icon click karke 1 click me Windows par install kar sakte hain.";
        }
      }
    });
  }

  return dialog;
}

export const PwaManager = {
  canInstall: () => Boolean(deferredPrompt) && !isStandaloneMode(),
  isStandalone: isStandaloneMode,

  async triggerInstall() {
    if (!deferredPrompt) return false;
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    updateInstallButtons();
    await promptEvent.prompt();
    const result = await promptEvent.userChoice.catch(() => ({ outcome: "dismissed" }));
    if (result?.outcome === "accepted") {
      markInstalled(true);
      ErrorHandler.showToast("MultiRestro Windows app installed!");
      return true;
    }
    return false;
  },

  openWindowsDownloadModal() {
    const dialog = ensureWindowsPopupDialog();
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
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
      markInstalled(true);
      ErrorHandler.showToast("MultiRestro installed on your device");
    });

    window.addEventListener("online", () => syncOnlineStatusBadge(true));
    window.addEventListener("offline", () => syncOnlineStatusBadge(true));

    document.addEventListener("click", async (event) => {
      const winTrigger = event.target.closest("[data-action='windows-download-modal'], [data-windows-install]");
      if (winTrigger) {
        event.preventDefault();
        if (winTrigger.hasAttribute("data-windows-install") && PwaManager.canInstall()) {
          const accepted = await PwaManager.triggerInstall();
          if (accepted) return;
        }
        PwaManager.openWindowsDownloadModal();
        return;
      }

      const pwaBtn = event.target.closest("[data-action='pwa-install'], [data-pwa-install]");
      if (pwaBtn) {
        event.preventDefault();
        const accepted = await PwaManager.triggerInstall();
        if (!accepted) PwaManager.openWindowsDownloadModal();
      }
    });

    if ("serviceWorker" in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let refreshing = false;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!hadController || refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      const registerSw = async () => {
        try {
          const reg = await navigator.serviceWorker.register("/sw.js", {
            scope: "/",
            updateViaCache: "none",
          });
          if (reg.waiting) reg.waiting.postMessage("SKIP_WAITING");
          reg.addEventListener("updatefound", () => {
            const sw = reg.installing;
            if (!sw) return;
            sw.addEventListener("statechange", () => {
              if (sw.state === "installed" && navigator.serviceWorker.controller) {
                sw.postMessage("SKIP_WAITING");
              }
            });
          });
          reg.update().catch(() => {});
          document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") reg.update().catch(() => {});
          });
          window.setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);
        } catch {
          /* ignore registration errors in unsupported contexts */
        }
      };
      if (document.readyState === "complete") registerSw();
      else window.addEventListener("load", registerSw, { once: true });
    }

    syncOnlineStatusBadge(false);
    updateInstallButtons();
  },
};
