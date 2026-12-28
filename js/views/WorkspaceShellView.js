/**
 * Workspace Shell, Universal Search, Subscription Lockout & Shared Shell Event Bindings
 */
import { appUrl } from "../config/appPaths.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { evaluateSubscription, isSetupBonusClaimed } from "../services/SubscriptionGuard.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { Logger } from "../utils/Logger.js";
import { PwaManager } from "../utils/PwaManager.js";
import { openQRScannerModal } from "../utils/QRScannerHelper.js";
import { ThermalPrinter } from "../utils/ThermalPrinter.js";
import { loginRedirectUrl } from "./AuthUIHelper.js";
import { closeModal, modalEl, showModal } from "./ModalManager.js";
import {
  getLiveNotificationKeys,
  handleNotificationAction,
  processNotificationUpdates,
  setNotificationSearchQuery,
  refreshOpenNotificationsModal,
} from "./NotificationCenterView.js";
import { getLastRenderedReceipt } from "./ReceiptModalView.js";
import { esc, formatOrderId, icon, navIcon, notify, tableName, topbarIcon, VIEW_META } from "./UIPrimitives.js";

const PAGE_ROUTES = {
  pos: appUrl("pages/operations/pos.html"),
  kitchen: appUrl("pages/operations/kds.html"),
  billing: appUrl("pages/operations/billing.html"),
  menu: appUrl("pages/admin/menu.html"),
  staff: appUrl("pages/admin/staff.html"),
  inventory: appUrl("pages/admin/inventory.html"),
  customers: appUrl("pages/admin/customers.html"),
};

export const SUBSCRIPTION_LOCKED_VIEWS = new Set([
  "tables",
  "pos",
  "orders",
  "kitchen",
  "billing",
  "menu",
  "staff",
  "inventory",
]);

function renderUniversalSearchResults(query, activeSession, _snapshot, workspace) {
  const normalizedQuery = String(query || "").trim().toLowerCase();
  const allowedViews = ROLE_VIEWS[activeSession.role] || [];
  const sections = allowedViews
    .filter((view) => !normalizedQuery || VIEW_META[view]?.[0].toLowerCase().includes(normalizedQuery))
    .map((view) => ({ view, label: VIEW_META[view][0], detail: "Workspace page", icon: VIEW_META[view][1], query: "" }));
  const records = [];
  const addRecords = (items, view, type, getLabel, getDetail, getTerms) => {
    if (!normalizedQuery || !allowedViews.includes(view)) return;
    for (const item of items || []) {
      if (!getTerms(item).toLowerCase().includes(normalizedQuery)) continue;
      records.push({ view, label: getLabel(item), detail: type + (getDetail(item) ? ` · ${getDetail(item)}` : ""), icon: VIEW_META[view][1], query: getLabel(item) });
      if (records.length >= 10) return;
    }
  };

  addRecords(workspace.tables, "tables", "Table", (item) => item.name, (item) => item.floor, (item) => `${item.name} ${item.floor} ${item.type} ${item.status}`);
  addRecords(workspace.orders, "orders", "Order", (item) => formatOrderId(item), (item) => `${item.status} · ${tableName(item, workspace)}`, (item) => `${formatOrderId(item)} ${item.customerName} ${item.status} ${tableName(item, workspace)}`);
  addRecords(workspace.menu, "menu", "Menu item", (item) => item.name, (item) => item.category, (item) => `${item.name} ${item.category}`);
  addRecords(workspace.staff, "staff", "Staff member", (item) => item.name, (item) => item.role, (item) => `${item.name} ${item.role} ${item.staffId} ${item.mobile}`);
  addRecords(workspace.inventory, "inventory", "Inventory item", (item) => item.name, (item) => item.unit, (item) => `${item.name} ${item.unit}`);
  addRecords(workspace.customers, "customers", "Customer", (item) => item.name || item.phone, (item) => item.phone, (item) => `${item.name} ${item.phone}`);

  const results = [...sections.slice(0, normalizedQuery ? 4 : 8), ...records].slice(0, 12);
  if (!results.length) return `<div class="universal-search-empty">No matching pages or loaded records.</div>`;
  return results.map((result) =>
    `<button type="button" class="universal-search-result" role="option" data-search-view="${esc(result.view)}" data-search-query="${esc(result.query)}"><span class="universal-search-result-icon">${topbarIcon(result.icon)}</span><span class="universal-search-result-copy"><strong>${esc(result.label)}</strong><small>${esc(result.detail)}</small></span></button>`,
  ).join("");
}

function isViewBlockedBySubscription(targetView, activeSession, snapshot, workspace) {
  if (!activeSession || activeSession.role === "Admin") return false;
  if (!SUBSCRIPTION_LOCKED_VIEWS.has(targetView)) return false;
  const activeRestRaw = snapshot?.restaurants?.find((r) => r.id === snapshot.activeRestaurantId)?.raw || {};
  return evaluateSubscription({
    ...activeRestRaw,
    plan: workspace?.plan,
    subscription: workspace?.subscription || activeRestRaw.subscription,
  }).isExpired;
}

export function renderSubscriptionBanner(activeSession, snapshot, workspace) {
  if (!activeSession || activeSession.role === "Admin") return "";
  const activeRestRaw = snapshot?.restaurants?.find((r) => r.id === snapshot.activeRestaurantId)?.raw || {};
  const sub = evaluateSubscription({
    ...activeRestRaw,
    plan: workspace?.plan,
    subscription: workspace?.subscription || activeRestRaw.subscription,
  });
  if (!sub.isExpired && (!sub.bannerLevel || sub.bannerLevel === "none" || sub.bannerLevel === "active")) {
    return "";
  }

  const isOwner = activeSession.role === "Owner";
  const isOwnerOrManager = ["Owner", "Manager"].includes(activeSession.role);
  const days = Math.max(0, Number(sub.daysRemaining ?? 0));
  let text = "";
  let ctaLabel = "";

  if (sub.bannerLevel === "expired") {
    text = isOwner
      ? "⛔ Subscription Has Expired — POS, KDS, and Billing mutations are paused."
      : "⛔ Restaurant Subscription Expired — Subscription managed by Restaurant Owner. Operations are paused.";
    ctaLabel = "Upgrade Subscription";
  } else if (sub.bannerLevel === "urgent") {
    text = "Urgent: Your MultiRestro subscription expires in 1 day. Renew to avoid POS interruption.";
    ctaLabel = "Renew Now";
  } else {
    text = `Reminder: ${days} days left on your MultiRestro subscription. Renew early to keep operations uninterrupted.`;
    ctaLabel = "Renew Subscription";
  }

  return `<div class="sub-expiry-banner is-${sub.bannerLevel}" role="alert">
    <div class="sub-expiry-copy"><strong>${esc(text)}</strong></div>
    ${isOwner ? `<button type="button" class="button small sub-expiry-btn" data-action="open-subscription-plans">${esc(ctaLabel)}</button>` : isOwnerOrManager ? `<span class="badge orange">Subscription managed by Restaurant Owner</span>` : ""}
  </div>`;
}

export function showSubscriptionLockoutModal(activeSession) {
  const dlg = document.querySelector("#modal");
  if (dlg?.open && dlg.querySelector("[data-subscription-lockout-modal]")) return;

  const isOwner = activeSession?.role === "Owner";
  if (isOwner) {
    showModal(
      "⛔ Restaurant Pass Expired",
      `<div class="stack" data-subscription-lockout-modal="owner" style="gap:16px">
        <p style="margin:0;line-height:1.6">Your restaurant's POS &amp; Billing pass has ended.</p>
        <p style="margin:0;line-height:1.6">Upgrade your subscription pass to restore live order taking, kitchen KDS workstation, and cashier settlement center access.</p>
        <div class="form-actions">
          <button type="button" class="button secondary" data-action="close">Cancel</button>
          <button type="button" class="button" data-action="open-subscription-plans">Upgrade Subscription</button>
        </div>
      </div>`,
    );
    return;
  }

  showModal(
    "⛔ Restaurant Subscription Expired",
    `<div class="stack" data-subscription-lockout-modal="staff" style="gap:16px">
      <p style="margin:0;line-height:1.6">Your restaurant's subscription pass has ended. All live order taking, kitchen KDS workstation, and cashier settlement features are temporarily paused.</p>
      <p style="margin:0;line-height:1.6">Please inform your restaurant owner or manager to renew the subscription pass to resume service.</p>
      <div class="form-actions">
        <button type="button" class="button" data-action="logout">Logout Account</button>
      </div>
    </div>`,
  );
}

export function renderShell(activeSession, snapshot, workspace, activeView, allowedViews, content) {
  const previousShell = document.querySelector(".shell");
  const savedCollapsed = typeof localStorage !== "undefined" ? localStorage.getItem("restroone_sidebar_collapsed") : null;
  const page = typeof document !== "undefined" ? document.body?.dataset.page || "" : "";
  const defaultCollapsed = page === "pos" && window.innerWidth <= 1360 ? true : savedCollapsed === "1";
  const sidebarStartsHidden =
    window.innerWidth > 850
      ? previousShell
        ? previousShell.classList.contains("sidebar-collapsed")
        : defaultCollapsed
      : false;
  const desktopOpen = window.innerWidth > 850 && !sidebarStartsHidden;
  const notificationCount = getLiveNotificationKeys(workspace).size;
  const activeRestRaw = snapshot?.restaurants?.find((r) => r.id === snapshot.activeRestaurantId)?.raw || {};
  const sub = evaluateSubscription({
    ...activeRestRaw,
    plan: workspace?.plan,
    subscription: workspace?.subscription || activeRestRaw.subscription,
  });
  const daysLeft =
    sub.expiryMs > 0
      ? Math.max(0, Math.ceil((sub.expiryMs - Date.now()) / (1000 * 60 * 60 * 24)))
      : Math.max(0, Number(sub.daysRemaining || 0));
  const trialBadgeTitle = sub.isExpired
    ? "⛔ Subscription Expired"
    : sub.status === "TRIAL"
      ? `👑 ${daysLeft} Days Trial Left`
      : sub.status === "ACTIVE_YEARLY"
        ? `⭐ 12 Months Owner Pass · ${daysLeft}d left`
        : sub.status === "ACTIVE_SIX_MONTHS"
          ? `⭐ 6 Months Owner Pass · ${daysLeft}d left`
          : `⭐ ${sub.planLabel} · ${daysLeft}d left`;
  const accountMgmtViews = new Set(["settings", "offers"]);
  const primaryViews = allowedViews.filter(
    (v) => !["profile", "subscription", "help"].includes(v) && !accountMgmtViews.has(v),
  );
  const mgmtViews = allowedViews.filter((v) => accountMgmtViews.has(v));
  return `<div class="shell${sidebarStartsHidden ? " sidebar-collapsed" : ""}">
    <button type="button" class="nav-backdrop" data-action="close-nav" aria-label="Close navigation" tabindex="-1"></button>
    <aside class="sidebar" id="workspace-sidebar">
      <div class="brand">
        <img src="${esc(workspace.settings?.logoUrl || appUrl("assets/images/logo-256.png"))}" alt="MultiRestro">
        <div><strong>MultiRestro</strong><small>RESTAURANT WORKSPACE</small></div>
      </div>
      <div class="sidebar-scroll">
        <div class="nav-caption">WORKSPACE</div>
        <nav class="nav-list" aria-label="Main navigation">
          ${primaryViews
            .map(
              (v) =>
                `<button type="button" class="nav-item ${v === activeView ? "active" : ""}" data-view="${v}" ${v === activeView ? 'aria-current="page"' : ""}>${navIcon(VIEW_META[v][1])}${VIEW_META[v][0]}</button>`,
            )
            .join("")}
        </nav>
        ${
          mgmtViews.length
            ? `<div class="nav-caption" style="margin-top:14px">ACCOUNT &amp; MANAGEMENT</div>
               <nav class="nav-list" aria-label="Account and management">
                 ${mgmtViews
                   .map(
                     (v) =>
                       `<button type="button" class="nav-item ${v === activeView ? "active" : ""}" data-view="${v}" ${v === activeView ? 'aria-current="page"' : ""}>${navIcon(VIEW_META[v][1])}${VIEW_META[v][0]}</button>`,
                   )
                   .join("")}
               </nav>`
            : ""
        }
        <div class="sidebar-bottom">
          ${
            allowedViews.includes("subscription")
              ? `<div class="trial-card ${activeView === "subscription" ? "active" : ""}"><strong>${esc(trialBadgeTitle)}</strong><p>${sub.status === "TRIAL" && !sub.isExpired ? (isSetupBonusClaimed(workspace, sub) ? "Free Trial · +15d bonus claimed" : "Free Trial · Upgrade or claim +15d") : "Restaurant subscription"}</p><button class="inline-link" data-view="subscription">View subscription plans →</button></div>`
              : ""
          }
          <button class="nav-item ${activeView === "help" ? "active" : ""}" data-view="help" ${activeView === "help" ? 'aria-current="page"' : ""}>${navIcon("lock")}Help &amp; Support</button>
          <button class="nav-item" data-action="logout">${navIcon("logout")}Sign Out</button>
          <button class="nav-item profile-row ${activeView === "profile" ? "active" : ""}" data-view="profile" ${activeView === "profile" ? 'aria-current="page"' : ""}>
            <span class="avatar">${esc(activeSession.role.slice(0, 2).toUpperCase())}</span>
            <span><strong>${esc(activeSession.name)}</strong><small>${esc(activeSession.role)} · Connected</small></span>
          </button>
        </div>
      </div>
    </aside>
    <main class="main">
      <header class="topbar">
        <div class="topbar-left">
          <button type="button" class="icon-button mobile-menu" data-action="toggle-nav" aria-label="${desktopOpen ? "Hide sidebar" : "Open navigation"}" aria-controls="workspace-sidebar" aria-expanded="${desktopOpen ? "true" : "false"}"><span class="hamburger-icon" aria-hidden="true"><span></span><span></span><span></span></span></button>
          <div class="topbar-title"><span class="topbar-title-badge">${topbarIcon(VIEW_META[activeView][1], "topbar-title-icon")}</span><div class="topbar-title-copy"><span class="topbar-title-text">${VIEW_META[activeView][0]}</span><small>Restaurant operations</small></div></div>
        </div>
        <div class="topbar-right">
          <span class="badge orange" data-offline-badge hidden title="Working from offline cache">Offline</span>
          <button type="button" class="icon-button topbar-windows-button" data-action="windows-download-modal" data-windows-topbar hidden title="Download MultiRestro for Windows (PC App)" aria-label="Download MultiRestro for Windows"><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#1d74d8" d="M2 3.5 11 2.2v8.9H2V3.5zm10.2-1.5L22 .6v10.5h-9.8V2zM2 12.2h9v8.9L2 19.8v-7.6zm10.2 0H22v10.6l-9.8-1.4v-9.2z"/></svg></button>
          ${["Owner", "Manager", "Waiter", "Cashier"].includes(activeSession.role) ? '<button type="button" class="button small secondary scan-qr-button" data-action="scan-qr" title="Scan Table QR" aria-label="Scan Table QR"><svg class="scan-qr-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4" rx="0.5"/><rect x="13" y="7" width="4" height="4" rx="0.5"/><rect x="7" y="13" width="4" height="4" rx="0.5"/><path d="M13 13h4v4h-4z"/></svg><span class="scan-qr-label">Scan QR</span></button>' : ""}
          <button type="button" class="button small topbar-new-order-button" data-action="new-order" title="New Order" aria-label="New Order">${icon("add")}<span>New Order</span></button>
          <span class="date-label muted"><img class="topbar-svg" src="${appUrl("assets/svg/calendar.svg")}" alt="" aria-hidden="true"><small>${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</small></span>
          ${
            ["Owner", "Admin"].includes(activeSession.role)
              ? `<label class="workspace-picker" title="Switch Restaurant"><img class="topbar-svg" src="${appUrl("assets/svg/restaurant.svg")}" alt="" aria-hidden="true"><select class="workspace-select" id="workspace-select" aria-label="Restaurant workspace">
                  ${snapshot.restaurants
                    .filter((r) => !["DISABLED", "DELETED", "SUSPENDED"].includes(r.status))
                    .map(
                      (r) =>
                        `<option value="${esc(r.id)}" ${snapshot.activeRestaurantId === r.id ? "selected" : ""}>${esc(r.name)}</option>`,
                    )
                    .join("")}
                </select></label>`
              : `<span class="workspace-picker" title="Assigned Restaurant"><img class="topbar-svg" src="${appUrl("assets/svg/restaurant.svg")}" alt="" aria-hidden="true"><span style="font-size:13px;font-weight:600;padding-right:6px">${esc(workspace.settings?.restaurantName || snapshot.restaurants.find((r) => r.id === snapshot.activeRestaurantId)?.name || "Outlet")}</span></span>`
          }
          <button class="icon-button notification-dot${notificationCount ? " has-unread" : ""}" data-action="notifications" aria-label="Notifications" title="Notifications">${topbarIcon("bell")}${notificationCount ? `<span class="notification-count">${notificationCount > 99 ? "99+" : notificationCount}</span>` : ""}</button>
          <div class="global-search">
            <button class="icon-button" data-action="toggle-search" aria-label="Open universal search" aria-expanded="false" aria-controls="universal-search-panel" title="Search (Ctrl+K)">${topbarIcon("search")}</button>
            <div class="global-search-panel" id="universal-search-panel" hidden>
              <label class="global-search-field"><span class="sr-only">Search workspace</span><img class="topbar-svg" src="${appUrl("assets/svg/search.svg")}" alt="" aria-hidden="true"><input id="universal-search" type="text" autocomplete="off" placeholder="Search pages and workspace records…"><button type="button" class="global-search-close" data-action="close-search" aria-label="Close search">${topbarIcon("close")}</button></label>
              <div class="global-search-results" id="universal-search-results" role="listbox" aria-label="Search results"></div>
              <small class="global-search-hint">Search pages and records available in this workspace view</small>
            </div>
          </div>
        </div>
      </header>
      <section class="content">
        ${renderSubscriptionBanner(activeSession, snapshot, workspace)}
        ${content}
      </section>
    </main>
  </div>`;
}

export function mountWorkspaceShell(activeSession, snapshot, workspace, activeView, allowedViews, content) {
  const root = document.querySelector("#root");
  if (!root || !activeSession) return;
  const prevSidebarScroll = root.querySelector(".sidebar-scroll")?.scrollTop || 0;
  root.innerHTML = renderShell(activeSession, snapshot, workspace, activeView, allowedViews, content);
  const nextSidebar = root.querySelector(".sidebar-scroll");
  if (nextSidebar && prevSidebarScroll > 0) nextSidebar.scrollTop = prevSidebarScroll;
  PwaManager.refreshUI();
  processNotificationUpdates(workspace);
}

export function bindSharedShellEvents({
  page,
  getSession,
  getSnapshot,
  getWorkspace,
  onSignOut,
  onSwitchRestaurant,
  onNavigateLocal,
  onShowReceipt,
}) {
  const isMobileNav = () => window.innerWidth <= 850;
  let mobileNavigation = isMobileNav();
  const setNavOpen = (open) => {
    const shell = document.querySelector(".shell");
    if (!shell) return;
    mobileNavigation = isMobileNav();
    if (mobileNavigation) {
      shell.classList.remove("sidebar-collapsed");
      shell.classList.toggle("nav-open", open);
      document.body.classList.toggle("nav-open", open);
    } else {
      shell.classList.remove("nav-open");
      shell.classList.toggle("sidebar-collapsed", !open);
      document.body.classList.remove("nav-open");
      try {
        localStorage.setItem("restroone_sidebar_collapsed", open ? "0" : "1");
      } catch {
        /* ignore */
      }
    }
    const toggle = shell.querySelector('[data-action="toggle-nav"]');
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? (mobileNavigation ? "Close navigation" : "Hide sidebar") : "Show sidebar");
    }
  };

  const closeUniversalSearch = () => {
    const panel = document.querySelector("#universal-search-panel");
    const toggle = document.querySelector('[data-action="toggle-search"]');
    if (panel) panel.hidden = true;
    toggle?.setAttribute("aria-expanded", "false");
  };

  const renderUniversalSearch = () => {
    const results = document.querySelector("#universal-search-results");
    if (!results) return;
    results.innerHTML = renderUniversalSearchResults(
      document.querySelector("#universal-search")?.value || "",
      getSession(),
      getSnapshot?.() || { restaurants: [] },
      getWorkspace(),
    );
  };

  const openUniversalSearch = () => {
    const panel = document.querySelector("#universal-search-panel");
    const toggle = document.querySelector('[data-action="toggle-search"]');
    if (!panel) return;
    panel.hidden = false;
    toggle?.setAttribute("aria-expanded", "true");
    renderUniversalSearch();
    requestAnimationFrame(() => document.querySelector("#universal-search")?.focus());
  };

  const applyPageSearch = (value) => {
    const input = document.querySelector("#view-search");
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const navigateToSearchResult = (targetView, searchQuery) => {
    closeUniversalSearch();
    if (modalEl()?.open) closeModal();
    const route = PAGE_ROUTES[targetView];
    if (route && window.location.pathname === route) {
      if (searchQuery) applyPageSearch(searchQuery);
      return;
    }
    if (!route && page === "dashboard" && onNavigateLocal) {
      onNavigateLocal(targetView);
      if (searchQuery) requestAnimationFrame(() => applyPageSearch(searchQuery));
      return;
    }
    const query = searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : "";
    if (route) {
      window.location.href = `${route}${query}`;
      return;
    }
    window.location.href = appUrl(`pages/admin/dashboard.html${query}#${targetView}`);
  };

  const initialDesktopOpen =
    page === "pos" && window.innerWidth <= 1360
      ? false
      : localStorage.getItem("restroone_sidebar_collapsed") !== "1";
  setNavOpen(mobileNavigation ? false : initialDesktopOpen);

  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openUniversalSearch();
      return;
    }
    if (event.key === "Escape") {
      closeUniversalSearch();
      if (mobileNavigation) setNavOpen(false);
    }
  });
  window.addEventListener("resize", () => {
    const nextMobileNavigation = window.innerWidth <= 850;
    if (nextMobileNavigation === mobileNavigation) return;
    mobileNavigation = nextMobileNavigation;
    const nextDesktopOpen =
      page === "pos" && window.innerWidth <= 1360
        ? false
        : localStorage.getItem("restroone_sidebar_collapsed") !== "1";
    setNavOpen(mobileNavigation ? false : nextDesktopOpen);
  });

  document.addEventListener("click", async (event) => {
    if (!event.target.closest(".global-search")) closeUniversalSearch();
    const el = event.target.closest("[data-view],[data-action],[data-search-view]");
    if (!el) return;
    const activeSession = getSession();
    if (!activeSession) return;

    if (el.dataset.searchView) {
      if (isViewBlockedBySubscription(el.dataset.searchView, activeSession, getSnapshot(), getWorkspace())) {
        showSubscriptionLockoutModal(activeSession);
        return;
      }
      navigateToSearchResult(el.dataset.searchView, el.dataset.searchQuery || "");
      return;
    }

    if (el.dataset.view) {
      if (isMobileNav()) setNavOpen(false);
      const targetView = el.dataset.view;
      if (isViewBlockedBySubscription(targetView, activeSession, getSnapshot(), getWorkspace())) {
        showSubscriptionLockoutModal(activeSession);
        return;
      }
      if (PAGE_ROUTES[targetView]) {
        if (page !== targetView) {
          window.location.href = PAGE_ROUTES[targetView];
          return;
        }
      } else if (page !== "dashboard") {
        window.location.href = appUrl(`pages/admin/dashboard.html#${targetView}`);
        return;
      }
      if (onNavigateLocal) onNavigateLocal(targetView);
      return;
    }

    const a = el.dataset.action;
    const id = el.dataset.id || "";
    try {
      if (a === "close") {
        closeModal();
        return;
      }
      if (a === "logout") {
        Logger.info("Shell", "Logout initiated; dismantling listeners, clearing caches, signing out", {
          page,
          uid: activeSession.uid,
        });
        await onSignOut();
        try {
          if (typeof sessionStorage !== "undefined") sessionStorage.clear();
        } catch {
          /* ignore */
        }
        localStorage.removeItem("role");
        localStorage.removeItem("staffId");
        localStorage.removeItem("staffName");
        localStorage.removeItem("restaurantId");
        localStorage.removeItem("restroone_restaurant_id");
        localStorage.removeItem("restroone_staff_permissions");
        Logger.success("Shell", "Logout cleanup complete; redirecting to portal");
        window.location.href = loginRedirectUrl();
        return;
      }
      if (a === "toggle-nav") {
        const shell = document.querySelector(".shell");
        const mobile = isMobileNav();
        const isOpen = mobile
          ? shell?.classList.contains("nav-open")
          : !shell?.classList.contains("sidebar-collapsed");
        setNavOpen(!isOpen);
        return;
      }
      if (a === "open-subscription-plans") {
        closeModal();
        if (page === "dashboard" && onNavigateLocal) {
          onNavigateLocal("subscription");
          return;
        }
        window.location.href = appUrl("pages/admin/dashboard.html#subscription");
        return;
      }
      if (a === "new-order") {
        if (activeSession.role !== "Admin" && evaluateSubscription(getWorkspace()).isExpired) {
          showSubscriptionLockoutModal(activeSession);
          return;
        }
        window.location.href = appUrl("pages/operations/pos.html");
        return;
      }
      if (a === "toggle-search") {
        const panel = document.querySelector("#universal-search-panel");
        if (panel?.hidden) openUniversalSearch();
        else closeUniversalSearch();
        return;
      }
      if (a === "close-search") {
        closeUniversalSearch();
        return;
      }
      if (a === "close-nav") {
        const nextDesktopOpen =
          page === "pos" && window.innerWidth <= 1360
            ? false
            : localStorage.getItem("restroone_sidebar_collapsed") !== "1";
        setNavOpen(mobileNavigation ? false : nextDesktopOpen);
        return;
      }
      if (a === "scan-qr") {
        await openQRScannerModal();
        return;
      }
      if (a === "print" || a === "print-browser") {
        const w = getWorkspace();
        const receipt = getLastRenderedReceipt();
        const order = receipt?.order;
        if (!order) {
          ThermalPrinter.printBrowser(w?.settings?.paperSize || "80mm");
          return;
        }
        try {
          const res = await ThermalPrinter.printReceipt(order, receipt.workspace || w, {
            forceBrowser: a === "print-browser",
          });
          if (res.mode !== "Browser Print") notify(res.message);
        } catch (err) {
          ErrorHandler.showToast(`${err.message} — using Browser Print`, "error");
          ThermalPrinter.printBrowser(w?.settings?.paperSize || "80mm");
        }
        return;
      }
      if (await handleNotificationAction(a, id, getWorkspace())) {
        return;
      }
      if (a === "receipt" && onShowReceipt) {
        onShowReceipt(id);
      }
    } catch (err) {
      notify(ErrorHandler.format(err));
    }
  });

  document.addEventListener("input", (event) => {
    if (event.target.id === "universal-search") {
      renderUniversalSearch();
      return;
    }
    if (event.target.id === "notification-search") {
      setNotificationSearchQuery(event.target.value || "");
      refreshOpenNotificationsModal(getWorkspace());
    }
  });

  document.addEventListener("change", async (event) => {
    if (event.target.id !== "workspace-select") return;
    try {
      Logger.info("Shell", "Switching active restaurant workspace", { restaurantId: event.target.value });
      await onSwitchRestaurant(event.target.value);
    } catch (err) {
      notify(ErrorHandler.format(err));
    }
  });
}
