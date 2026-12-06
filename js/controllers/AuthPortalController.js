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
  document.title = "Staff Login - RestroOne";
} else if (document.body.dataset.page === "owner-login") {
  document.title = `${isMulti ? "Multi-Restaurant" : "Single Restaurant"} Login - RestroOne`;
}

const signupLink = document.querySelector('.auth-switch a[href="./signup.html"]');
if (signupLink && portal !== "staff") signupLink.href = `./signup.html?portal=${portal}`;
document.querySelectorAll('a[href="./signup.html"]').forEach((link) => {
  if (portal !== "staff") link.href = `./signup.html?portal=${portal}`;
});
document.querySelectorAll('a[href="./owner-login.html"]').forEach((link) => {
  link.href = `./owner-login.html?portal=${portal === "multi" ? "multi" : "single"}`;
});

const switchText = document.querySelector(".auth-switch");
if (switchText && portal === "multi") switchText.firstChild.textContent = "Don't have an account? ";
