/**
 * Shared UI Helpers Facade
 * Re-exports modular view helpers so existing controller & view imports stay intact.
 *
 * Modules:
 * - UIPrimitives.js          (Formatting, icons, badges, form controls, tables, CSV)
 * - ModalManager.js          (showModal, closeModal, confirmAction, requireManagerPin)
 * - NotificationCenterView.js(Notification drawer, bell badge, alert chime, push)
 * - ReceiptModalView.js      (Order ticket cards, detail modal, thermal receipt modal)
 * - AuthUIHelper.js          (Auth loading, OTP modals, onboarding wizard, route guard)
 * - WorkspaceShellView.js    (Sidebar, topbar, universal search, subscription lockout, shell events)
 */
import { PwaManager } from "../utils/PwaManager.js";

if (typeof window !== "undefined") {
  PwaManager.init();
}

export * from "./UIPrimitives.js";
export * from "./ModalManager.js";
export * from "./NotificationCenterView.js";
export * from "./ReceiptModalView.js";
export * from "./AuthUIHelper.js";
export * from "./WorkspaceShellView.js";
