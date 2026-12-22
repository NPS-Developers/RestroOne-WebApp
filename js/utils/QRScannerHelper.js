/**
 * Web Camera QR Code Scanner Helper
 * Uses `navigator.mediaDevices.getUserMedia` + `BarcodeDetector` (with manual URL fallback)
 * to scan MultiRestro Table QR codes and route staff to `/pages/operations/pos.html#table=<tableId>`.
 */
import { appUrl } from "../config/appPaths.js";
import { ErrorHandler } from "./ErrorHandler.js";
import { Logger } from "./Logger.js";
import { closeModal, showModal } from "../views/UIHelper.js";

let activeStream = null;
let scanRafId = null;

export function stopQRScanner() {
  if (scanRafId) {
    cancelAnimationFrame(scanRafId);
    scanRafId = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((track) => track.stop());
    activeStream = null;
  }
}

export function handleScannedQRText(rawText) {
  const text = String(rawText || "").trim();
  if (!text) return false;

  try {
    const parsed = new URL(text, window.location.href);
    const tableId = parsed.searchParams.get("tableId") || "";
    const restaurantId = parsed.searchParams.get("restaurantId") || "";
    const floorId = parsed.searchParams.get("floorId") || "";
    const tableName = parsed.searchParams.get("tableName") || "";

    if (!tableId) {
      throw new Error("Scanned QR code does not contain a valid tableId.");
    }

    Logger.success("QRScanner", "Decoded table QR code", { restaurantId, floorId, tableId, tableName });
    stopQRScanner();
    closeModal();
    ErrorHandler.showToast(`Opening ${tableName || tableId} in POS...`);
    window.location.href = appUrl(`pages/operations/pos.html#table=${encodeURIComponent(tableId)}`);
    return true;
  } catch (err) {
    Logger.warn("QRScanner", "Unrecognized QR payload", { text, error: err?.message });
    ErrorHandler.showToast(ErrorHandler.format(err));
    return false;
  }
}

export async function openQRScannerModal() {
  stopQRScanner();
  showModal(
    "Scan Table QR Code",
    `<div class="stack">
       <video id="qr-scanner-video" playsinline autoplay muted style="width:100%;max-height:300px;border-radius:14px;background:#0b0d13;object-fit:cover"></video>
       <p id="qr-scanner-status" class="muted" style="margin:0;font-size:13px">Initializing camera…</p>
       <form id="qr-manual-form" class="row-start" style="gap:8px;align-items:center">
         <input name="qrUrl" type="text" placeholder="Or paste scanned table QR URL…" style="flex:1">
         <button type="submit" class="button small">Open Table</button>
       </form>
     </div>`,
  );

  const video = document.querySelector("#qr-scanner-video");
  const statusEl = document.querySelector("#qr-scanner-status");
  const manualForm = document.querySelector("#qr-manual-form");

  manualForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const val = String(new FormData(manualForm).get("qrUrl") || "").trim();
    handleScannedQRText(val);
  });

  if (!navigator.mediaDevices?.getUserMedia) {
    if (statusEl) statusEl.textContent = "Camera API not available in this browser. Paste a table QR URL below.";
    return;
  }

  try {
    activeStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    if (!video) {
      stopQRScanner();
      return;
    }
    video.srcObject = activeStream;
    await video.play();

    if (!("BarcodeDetector" in window)) {
      if (statusEl) {
        statusEl.textContent = "Camera active. Live QR auto-detect requires Chrome/Edge; paste QR URL below if needed.";
      }
      return;
    }

    const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
    if (statusEl) statusEl.textContent = "Point camera at a MultiRestro Table QR code…";

    const tick = async () => {
      if (!activeStream || !video || video.readyState < 2) {
        scanRafId = requestAnimationFrame(tick);
        return;
      }
      try {
        const codes = await detector.detect(video);
        if (codes?.length && codes[0].rawValue) {
          if (handleScannedQRText(codes[0].rawValue)) return;
        }
      } catch {
        /* ignore transient frame decode errors */
      }
      if (activeStream) {
        scanRafId = requestAnimationFrame(tick);
      }
    };
    scanRafId = requestAnimationFrame(tick);
  } catch (err) {
    Logger.warn("QRScanner", "Camera access failed", err);
    if (statusEl) statusEl.textContent = `Camera unavailable: ${ErrorHandler.format(err)}`;
  }
}
