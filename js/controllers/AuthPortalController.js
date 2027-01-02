import { appUrl } from "../config/appPaths.js";
import { Logger } from "../utils/Logger.js";
import { PwaManager } from "../utils/PwaManager.js";

PwaManager.init();

const page = document.body?.dataset.page || "";

if (page === "portal-select") {
  Logger.info("Portal", "Choose Your Portal screen initialized");
  document.addEventListener("click", (event) => {
    const option = event.target.closest(".portal-option");
    if (!option) return;
    const href = option.getAttribute("href") || "";
    const portalType = href.includes("multi") ? "multi" : href.includes("staff") ? "staff" : "single";
    Logger.info("Portal", "Selected login portal", { portal: portalType });
  });
} else {
  const params = new URLSearchParams(window.location.search);
  const allowedPortals = new Set(["multi", "single", "staff"]);
  const portal = allowedPortals.has(params.get("portal"))
    ? params.get("portal")
    : document.body.dataset.portal || "single";

  document.body.dataset.portal = portal;

  const isMulti = portal === "multi";
  const portalName = isMulti ? "Multi-Restaurant Portal" : portal === "staff" ? "Staff Portal" : "Single Restaurant Portal";
  const badge = document.querySelector(".portal-badge");
  if (badge) badge.textContent = portalName;

  if (portal === "staff") {
    document.title = "Staff Login - MultiRestro";
  } else if (page === "owner-login") {
    document.title = `${isMulti ? "Multi-Restaurant" : "Single Restaurant"} Login - MultiRestro`;
  }

  Logger.info("Portal", "Portal screen ready", { page, portal, portalName });

  const signupLink = document.querySelector('a[href*="signup.html"]');
  if (signupLink && portal !== "staff") signupLink.href = appUrl(`pages/auth/signup.html?portal=${portal}`);
  document.querySelectorAll('a[href*="signup.html"]').forEach((link) => {
    if (portal !== "staff") link.href = appUrl(`pages/auth/signup.html?portal=${portal}`);
  });
  document.querySelectorAll('a[href*="owner-login.html"]').forEach((link) => {
    link.href = appUrl(`pages/auth/owner-login.html?portal=${portal === "multi" ? "multi" : "single"}`);
  });

  const switchText = document.querySelector(".auth-switch");
  if (switchText && portal === "multi") switchText.firstChild.textContent = "Don't have an account? ";

  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const link = event.target.closest('.portal-nav a, .auth-switch a, a[href*="portals.html"]');
    if (!link || !link.href) return;
    event.preventDefault();
    if (link.classList.contains("active")) return;
    Logger.debug("Portal", "Replacing auth history", { to: link.href });
    window.location.replace(link.href);
  });
}
