/**
 * Modal Dialog, Confirmation & Manager Security PIN Manager
 */
import { stopQRScanner } from "../utils/QRScannerHelper.js";
import { btn, esc } from "./UIPrimitives.js";

export const modalEl = () => (typeof document !== "undefined" ? document.querySelector("#modal") : null);

export function showModal(title, content, printing = false, closable = true, dialogClass = "") {
  const modal = modalEl();
  if (!modal) return;
  if (modal.open) modal.close();
  if (modal.dataset.dialogClass) {
    modal.classList.remove(...modal.dataset.dialogClass.split(/\s+/).filter(Boolean));
  }
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.classList.toggle("printing", printing);
  modal.dataset.dialogClass = dialogClass || "";
  if (dialogClass) {
    modal.classList.add(...dialogClass.split(/\s+/).filter(Boolean));
  }
  modal.dataset.locked = closable ? "" : "1";
  const closeBtn = closable
    ? '<button type="button" class="icon-button" data-action="close" aria-label="Close dialog">×</button>'
    : "";
  modal.innerHTML = `<div class="modal-header"><h2 id="modal-title">${esc(title)}</h2>${closeBtn}</div><div class="modal-body">${content}</div>`;
  modal.showModal();
  document.body.classList.add("modal-open");
}

export function closeModal() {
  stopQRScanner();
  const modal = modalEl();
  if (!modal) return;
  modal.dataset.locked = "";
  if (modal.dataset.dialogClass) {
    modal.classList.remove(...modal.dataset.dialogClass.split(/\s+/).filter(Boolean));
    modal.dataset.dialogClass = "";
  }
  if (modal.open) modal.close();
  document.body.classList.remove("modal-open");
  modal.classList.remove("printing");
}

if (typeof document !== "undefined") {
  modalEl()?.addEventListener("cancel", (event) => {
    if (modalEl()?.dataset.locked === "1") event.preventDefault();
  });
  modalEl()?.addEventListener("close", () => {
    stopQRScanner();
    document.body.classList.remove("modal-open");
  });
}

export function confirmAction(title, text, action, id) {
  showModal(
    title,
    `<p class="muted">${esc(text)}</p><div class="form-actions">${btn("Cancel", "close", "", "secondary")}${btn("Confirm", "confirm-" + action, id, "danger")}</div>`,
  );
}

/**
 * Prompts for the 4-digit Manager PIN when configured in restaurant settings.
 * Resolves `true` if no PIN is configured or if the entered PIN matches `settings.managerPin`.
 */
export function requireManagerPin(settings, actionLabel = "perform this action") {
  const expected = String(settings?.managerPin || "").trim();
  if (!expected) return Promise.resolve(true);

  return new Promise((resolve) => {
    const dialog = document.querySelector("#modal");
    if (!dialog) {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      dialog.removeEventListener("close", onDialogClose);
      resolve(result);
    };

    const onDialogClose = () => finish(false);
    dialog.addEventListener("close", onDialogClose);

    showModal(
      "Manager Security PIN",
      `<form id="manager-pin-verify-form" class="pin-verify-box">
        <p class="muted">Enter the 4-digit Manager PIN to <strong>${esc(actionLabel)}</strong>.</p>
        <label>4-Digit Manager PIN
          <input name="pin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" required autocomplete="off" placeholder="••••" class="pin-verify-input">
        </label>
        <p class="form-error" hidden></p>
        <div class="form-actions">
          <button type="button" class="button secondary" data-pin-cancel>Cancel</button>
          <button type="submit" class="button">Verify &amp; Proceed</button>
        </div>
      </form>`,
    );

    const form = dialog.querySelector("#manager-pin-verify-form");
    const input = form?.querySelector('input[name="pin"]');
    const errEl = form?.querySelector(".form-error");
    const cancelBtn = form?.querySelector("[data-pin-cancel]");

    setTimeout(() => input?.focus(), 40);

    cancelBtn?.addEventListener("click", () => {
      closeModal();
      finish(false);
    });

    form?.addEventListener("submit", (e) => {
      e.preventDefault();
      const entered = String(input?.value || "").trim();
      if (entered !== expected) {
        if (errEl) {
          errEl.textContent = "Invalid 4-digit Manager PIN. Please try again.";
          errEl.hidden = false;
        }
        if (input) {
          input.value = "";
          input.focus();
        }
        return;
      }
      closeModal();
      finish(true);
    });
  });
}
