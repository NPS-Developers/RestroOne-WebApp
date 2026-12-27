/**
 * Manager & Owner Workspace Controller (`/pages/admin/dashboard.html`)
 * Coordinates real-time Firestore Repositories, Workspace state, and DashboardView.
 */
import { appUrl, MULTIRESTRO_DOMAIN } from "../config/appPaths.js";
import { OrderModel } from "../models/OrderModel.js";
import { ROLE_VIEWS } from "../models/UserModel.js";
import { AuthRepository } from "../repo/AuthRepository.js";
import { InventoryRepository } from "../repo/InventoryRepository.js";
import { MenuRepository } from "../repo/MenuRepository.js";
import { OrderRepository, settingsFromSource } from "../repo/OrderRepository.js";
import { StaffRepository } from "../repo/StaffRepository.js";
import { TableRepository } from "../repo/TableRepository.js";
import { StorageService } from "../services/StorageService.js";
import { DashboardMetricsService } from "../services/DashboardMetricsService.js";
import { startSubscriptionCheckout } from "../services/SubscriptionCheckout.js";
import { WorkspaceCoordinator } from "../services/WorkspaceService.js";
import { ErrorHandler } from "../utils/ErrorHandler.js";
import { CacheStore } from "../utils/CacheStore.js";
import { Logger } from "../utils/Logger.js";
import { PhoneFormatter } from "../utils/PhoneFormatter.js";
import { ReportExportHelper } from "../utils/ReportExportHelper.js";
import { SessionCache } from "../utils/SessionCache.js";
import { ThermalPrinter } from "../utils/ThermalPrinter.js";
import { isSubscriptionExpiredError } from "../services/SubscriptionGuard.js";
import { CustomerView } from "../views/CustomerView.js";
import { DashboardView } from "../views/DashboardView.js";
import { InventoryView } from "../views/InventoryView.js";
import { MenuView } from "../views/MenuView.js";
import { StaffView } from "../views/StaffView.js";
import {
  bindSharedShellEvents,
  closeModal,
  confirmAction,
  dateStr,
  downloadCSV,
  esc,
  getInitialSearchQuery,
  mountWorkspaceShell,
  notify,
  playAlertChime,
  renderWithSearchFocus,
  showSubscriptionLockoutModal,
  showOrderDetailModal,
  showReceiptModal,
} from "../views/UIHelper.js";

const page = document.body?.dataset.page || "";
const root = document.querySelector("#root");

let session = null;

let view = "dashboard";
let query = getInitialSearchQuery();
let filter = "All";
let typeFilter = "All";
let floor = "All";
let category = "All";
let settingsTab = "All";
let logType = "All";
let logDate = "All";

function parseOptions(text) {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, amount, ...rest] = line.split("|");
      const price = Number(amount);
      if (!name?.trim() || amount === undefined || rest.length || !Number.isFinite(price) || price < 0) {
        throw new Error("Use name | price for each variant/add-on");
      }
      return { name: name.trim(), price };
    });
}

function reportOrders(w) {
  return DashboardMetricsService.filterReportOrders(w, filter);
}

function computeOverviewData(w) {
  return DashboardMetricsService.computeOverviewData(w);
}

function renderDashboardPage() {
  if (!root || !session) return;
  if (!ROLE_VIEWS[session.role].includes(view)) view = ROLE_VIEWS[session.role][0];

  renderWithSearchFocus(() => {
    const w = WorkspaceCoordinator.getWorkspace();
    const s = WorkspaceCoordinator.getSnapshot();
    if (!s.activeRestaurantId && session.role !== "Admin") {
      Logger.warn("Dashboard", "Skipping render: missing activeRestaurantId");
      return;
    }
    let content = "";
    if (view === "dashboard") {
      content = DashboardView.renderOverview({ session, snapshot: s, workspace: w, ...computeOverviewData(w) });
    } else if (view === "tables") {
      content = DashboardView.renderTables({ workspace: w, session, floor, filter, query });
    } else if (view === "orders") {
      content = DashboardView.renderOrders({ workspace: w, session, filter, typeFilter, query });
    } else if (view === "menu") {
      content = MenuView.render({ workspace: w, category, query });
    } else if (view === "staff") {
      content = StaffView.render({ workspace: w, query });
    } else if (view === "inventory") {
      content = InventoryView.render({ workspace: w, query });
    } else if (view === "customers") {
      content = CustomerView.render({ workspace: w, query });
    } else if (view === "reports") {
      content = DashboardView.renderReports({ workspace: w, paidOrders: reportOrders(w), filter });
    } else if (view === "logs") {
      content = DashboardView.renderLogs({ snapshot: s, session, query, logType, logDate });
    } else if (view === "settings") {
      content = DashboardView.renderSettings({ workspace: w, snapshot: s, session, settingsTab });
    } else if (view === "profile") {
      content = DashboardView.renderProfile({ session, workspace: w });
    } else if (view === "offers") {
      content = DashboardView.renderOffersAndRewards({ workspace: w, restaurantId: s.activeRestaurantId });
    } else if (view === "subscription") {
      content = DashboardView.renderSubscription({ workspace: w, session });
    } else {
      content = DashboardView.renderHelp();
    }
    Logger.debug("Dashboard", "Rendering dashboard view", {
      view,
      role: session.role,
      activeRestaurantId: s.activeRestaurantId,
      orders: w.orders.length,
      tables: w.tables.length,
      menu: w.menu.length,
    });
    mountWorkspaceShell(session, s, w, view, ROLE_VIEWS[session.role], content);
  });
}

function initDashboardPage() {
  if (page !== "dashboard") return;
  Logger.info("Dashboard", "Dashboard page initialized", { page, hash: location.hash || "(default)" });

  const navigate = (v) => {
    if (!session || !ROLE_VIEWS[session.role].includes(v)) return;
    Logger.debug("Dashboard", "Navigating view", { from: view, to: v });
    if (["pos", "kitchen", "billing", "menu", "staff", "inventory", "customers"].includes(v)) {
      const routes = { pos: appUrl("pages/operations/pos.html"), kitchen: appUrl("pages/operations/kds.html"), billing: appUrl("pages/operations/billing.html"), menu: appUrl("pages/admin/menu.html"), staff: appUrl("pages/admin/staff.html"), inventory: appUrl("pages/admin/inventory.html"), customers: appUrl("pages/admin/customers.html") };
      window.location.href = routes[v];
      return;
    }
    WorkspaceCoordinator.setDashboardView(v);
    view = v;
    query = "";
    filter = v === "orders" ? "Active" : "All";
    typeFilter = "All";
    category = "All";
    location.hash = v;
    renderDashboardPage();
    document.querySelector(".content")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  bindSharedShellEvents({
    page,
    getSession: () => session,
    getSnapshot: () => WorkspaceCoordinator.getSnapshot(),
    getWorkspace: () => WorkspaceCoordinator.getWorkspace(),
    onSignOut: async () => {
      WorkspaceCoordinator.disconnect();
      SessionCache.clearAll();
      if (typeof sessionStorage !== "undefined") sessionStorage.clear();
      localStorage.removeItem("restroone_staff_permissions");
      await AuthRepository.signOut();
    },
    onSwitchRestaurant: async (id) => {
      await WorkspaceCoordinator.switchRestaurant(id);
      query = "";
      filter = "All";
      floor = "All";
      renderDashboardPage();
    },
    onNavigateLocal: navigate,
    onShowReceipt: (id) => showReceiptModal(WorkspaceCoordinator.findOrder(id), WorkspaceCoordinator.getWorkspace()),
  });

  let busy = false;
  document.addEventListener("click", async (event) => {
    const el = event.target.closest("[data-action]");
    if (!el || !session) return;
    const a = el.dataset.action;
    const id = el.dataset.id || "";
    const guarded = ["item-progress", "transition", "request-bill", "handover", "toggle-open-status", "select-plan", "pay-subscription"].includes(a);
    if (guarded && busy) return;
    if (guarded) {
      busy = true;
      el.disabled = true;
    }

    try {
      const w = WorkspaceCoordinator.getWorkspace();
      const s = WorkspaceCoordinator.getSnapshot();
      const rid = s.activeRestaurantId;
      if (["close", "logout", "toggle-nav", "print", "notifications", "receipt"].includes(a)) return;
      if (a === "filter" || a === "type-filter" || a === "floor" || a === "category" || a === "settings-tab" || a === "log-type-filter" || a === "log-date-filter") {
        if (a === "filter") filter = id;
        if (a === "type-filter") typeFilter = id;
        if (a === "floor") floor = id;
        if (a === "category") category = id;
        if (a === "settings-tab") settingsTab = id;
        if (a === "log-type-filter") logType = id;
        if (a === "log-date-filter") logDate = id;
        renderDashboardPage();
        return;
      }
      if ([
        "new-order", "table-order", "append-order", "settle", "request-bill", "handover",
        "transition", "item-progress", "reject-order", "item-reject", "toggle-open-status",
        "edit-table", "add-floor", "delete-table", "confirm-delete-table", "force-free-table",
        "reserve-table", "release-reservation", "edit-menu", "toggle-menu", "delete-menu", "confirm-delete-menu",
        "add-category", "edit-staff", "toggle-staff-status", "delete-staff", "confirm-delete-staff",
        "inv-adjust", "edit-inventory", "delete-inventory", "confirm-delete-inventory",
        "cancel-order", "confirm-cancel-order",
      ].includes(a)) {
        WorkspaceCoordinator.assertActiveSubscription();
      }
      if (a === "new-order") { window.location.href = appUrl("pages/operations/pos.html"); return; }
      if (a === "table-order") { window.location.href = appUrl(`pages/operations/pos.html#table=${encodeURIComponent(id)}`); return; }
      if (a === "table-more") {
        const table = w.tables.find((item) => item.id === id);
        if (!table) throw new Error("Table not found");
        const activeOrder = w.orders.find(
          (order) =>
            order.tableId === id &&
            !order.paid &&
            !["PAID", "COMPLETED", "CANCELLED", "REJECTED"].includes(order.sourceStatus),
        );
        DashboardView.openTableActionsModal(table, session, activeOrder?.id || "");
        return;
      }
      if (a === "table-qr") {
        const table = w.tables.find((t) => t.id === id);
        if (!table) throw new Error("Table not found");
        DashboardView.openTableQRModal(table, rid);
        return;
      }
      if (a === "preview-table-qr") {
        Logger.info("TableMgmt", "Opening Customer View preview...", el.getAttribute("href"));
        return;
      }
      if (a === "download-table-qr") {
        const table = w.tables.find((t) => t.id === id);
        const img = document.querySelector("#table-qr-img");
        if (!table || !img) return;
        try {
          const canvas = document.createElement("canvas");
          canvas.width = 280;
          canvas.height = 320;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 20, 16, 240, 240);
          ctx.fillStyle = "#1c1917";
          ctx.font = "bold 18px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(`Table ${table.name}`, 140, 282);
          ctx.fillStyle = "#5b5553";
          ctx.font = "13px sans-serif";
          ctx.fillText(table.floor || "Scan to Order", 140, 304);
          const link = document.createElement("a");
          link.download = `MultiRestro-${table.name}-QR.png`;
          link.href = canvas.toDataURL("image/png");
          link.click();
          notify("Table QR downloaded");
        } catch {
          window.open(img.src, "_blank", "noopener");
        }
        return;
      }
      if (a === "toggle-open-status") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const nextStatus = w.settings.isOpen === false ? "OPEN" : "CLOSED";
        await OrderRepository.updateOpenStatus(rid, nextStatus);
        w.settings.isOpen = nextStatus === "OPEN";
        w.settings.operationalStatus = nextStatus;
        renderDashboardPage();
        notify(`Restaurant marked ${nextStatus}`);
        return;
      }
      if (a === "order-detail") { showOrderDetailModal(WorkspaceCoordinator.findOrder(id), w, session); return; }
      if (a === "append-order") { window.location.href = appUrl(`pages/operations/pos.html#append=${encodeURIComponent(id)}`); return; }
      if (a === "settle") { window.location.href = appUrl(`pages/operations/billing.html#${encodeURIComponent(id)}`); return; }
      if (a === "transition") {
        const [orderId, status] = id.split(":");
        await WorkspaceCoordinator.transitionOrder(orderId, status);
        closeModal();
        notify("Order updated: " + status);
        return;
      }
      if (a === "cancel-order") { confirmAction("Cancel Order", "This cancels the unpaid new order and releases its table.", "cancel-order", id); return; }
      if (a === "confirm-cancel-order") { await WorkspaceCoordinator.transitionOrder(id, "CANCELLED"); closeModal(); notify("Order cancelled"); return; }
      if (a === "request-bill") { await WorkspaceCoordinator.transitionOrder(id, "BILLING"); closeModal(); notify("Bill requested for cashier"); return; }
      if (a === "handover") { await WorkspaceCoordinator.markPickup(id); notify("Order handed over"); return; }
      if (a === "item-progress") {
        const [orderId, lineId, status, itemIdx] = JSON.parse(id);
        await WorkspaceCoordinator.updateKitchenStatus(orderId, lineId, itemIdx, status);
        showOrderDetailModal(WorkspaceCoordinator.findOrder(orderId), WorkspaceCoordinator.getWorkspace(), session);
        return;
      }
      if (a.startsWith("edit-")) {
        const kind = a.slice(5);
        const roles = kind === "inventory" ? ["Owner", "Manager", "Kitchen"] : ["Owner", "Manager"];
        WorkspaceCoordinator.roleGuard(roles);
        if (kind === "menu") {
          const item = w.menu.find((r) => r.id === id) || {};
          if (item.cloudPath) item.addons = await WorkspaceCoordinator.loadAddons(item.id).catch(() => item.addons || []);
          MenuView.openModal(item, w);
        }
        else if (kind === "staff") StaffView.openModal(w.staff.find((r) => r.id === id) || {});
        else if (kind === "inventory") InventoryView.openModal(w.inventory.find((r) => r.id === id) || {});
        else if (kind === "table") DashboardView.openTableModal(w.tables.find((r) => r.id === id) || {}, w);
        return;
      }
      if (a.startsWith("delete-")) { confirmAction("Delete Record", "Delete this record?", a, id); return; }
      if (a.startsWith("confirm-delete-")) {
        const kind = a.slice(15);
        WorkspaceCoordinator.roleGuard(kind === "inventory" ? ["Owner", "Manager", "Kitchen"] : ["Owner", "Manager"]);
        if (kind === "staff") {
          await StaffRepository.deleteStaff(rid, id);
        } else if (kind === "table") {
          const table = w.tables.find((t) => t.id === id);
          if (!table) throw new Error("Table not found");
          await TableRepository.deleteTable(rid, table);
        } else if (kind === "menu") {
          const item = w.menu.find((m) => m.id === id);
          if (!item) throw new Error("Menu item not found");
          await MenuRepository.deleteMenuItem(rid, item);
        } else if (kind === "inventory") {
          const inv = w.inventory.find((x) => x.id === id);
          if (!inv) throw new Error("Inventory item not found");
          await InventoryRepository.deleteInventoryItem(inv.cloudPath);
        }
        closeModal();
        notify("Record deleted");
        return;
      }
      if (a === "toggle-menu") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const item = w.menu.find((i) => i.id === id);
        if (!item) throw new Error("Menu item not found");
        const cat = w.categoryRecords.find((c) => c.id === item.categoryId || c.name === item.category);
        await MenuRepository.saveMenuItem(rid, cat, { ...item, available: !item.available }, item);
        notify("Availability updated");
        return;
      }
      if (a === "staff-detail") {
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff not found");
        StaffView.openDetailModal(p);
        return;
      }
      if (a === "customer-detail") {
        const c = w.customers.find((x) => x.id === id || x.phone === id);
        if (!c) throw new Error("Customer not found");
        CustomerView.openDetailModal(c, w);
        return;
      }
      if (a === "toggle-staff-status") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const p = w.staff.find((x) => x.id === id);
        if (!p) throw new Error("Staff not found");
        await StaffRepository.updateStaff(rid, id, { active: !p.active }, p);
        notify(`Staff marked ${!p.active ? "Active" : "Disabled"}`);
        return;
      }
      if (a === "add-floor" || a === "add-category") { DashboardView.openAddNameModal(a); return; }
      if (a === "reserve") { DashboardView.openReserveModal(id); return; }
      if (a === "release-table") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter"]);
        const t = w.tables.find((x) => x.id === id);
        if (!t) throw new Error("Table not found");
        await TableRepository.releaseReservation(t.cloudPath);
        closeModal();
        notify("Reservation released");
        return;
      }
      if (a === "force-free-table") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const t = w.tables.find((x) => x.id === id);
        if (!t) throw new Error("Table not found");
        await TableRepository.forceFreeTable(t.cloudPath);
        closeModal();
        notify("Table marked free");
        return;
      }
      if (a === "select-plan" || a === "pay-subscription") {
        WorkspaceCoordinator.roleGuard(["Owner"]);
        notify("Opening Razorpay checkout...");
        await startSubscriptionCheckout({ planKey: id, restaurantId: rid, session });
        return;
      }
      if (a === "claim-setup-bonus") {
        WorkspaceCoordinator.roleGuard(["Owner"]);
        el.disabled = true;
        try {
          await OrderRepository.callGrantSetupBonusDays(rid);
          await CacheStore.remove(`restaurant_${rid}`);
          await CacheStore.remove(`snapshot_${rid}`);
          await WorkspaceCoordinator.refreshRestaurantSettings();
          renderDashboardPage();
          showModal(
            "🎉 Bonus Unlocked!",
            `<div class="stack" style="gap:12px">
              <p style="margin:0;line-height:1.6">🎉 Congratulations! You unlocked <strong>+15 Bonus Days</strong> on your MultiRestro free trial!</p>
              <div class="form-actions"><button type="button" class="button" data-action="close">Awesome!</button></div>
            </div>`,
          );
          notify("🎉 Congratulations! You unlocked +15 Bonus Days!");
        } finally {
          el.disabled = false;
        }
        return;
      }
      if (a === "copy-referral-code") {
        const suffix = String(rid || "000000").replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "000000";
        const code = id || `MULTIRESTRO-${suffix}`;
        await navigator.clipboard?.writeText(code).catch(() => {});
        notify(`Referral code ${code} copied!`);
        return;
      }
      if (a === "share-referral-whatsapp") {
        const suffix = String(rid || "000000").replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "000000";
        const code = id || `MULTIRESTRO-${suffix}`;
        const msg = `Hello 👋 I use MultiRestro to manage our restaurant POS, Orders & Kitchen KDS! Sign up with my referral code ${code} and complete your restaurant setup: ${MULTIRESTRO_DOMAIN}/`;
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
        return;
      }
      if (a === "settings") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        DashboardView.openSettingsModal(id, w.settings);
        return;
      }
      if (a === "copy-rid") {
        try {
          await navigator.clipboard.writeText(id);
          notify("Outlet ID copied to clipboard");
        } catch {
          notify(`Outlet ID: ${id}`);
        }
        return;
      }
      if (a === "test-sound") {
        localStorage.setItem("restroone_sound_alerts", "1");
        playAlertChime();
        notify("Alert chime played");
        return;
      }
      if (a === "pair-serial-printer") {
        try {
          notify(await ThermalPrinter.connectSerial());
        } catch (err) {
          ErrorHandler.showToast(err.message || "Could not pair USB / Serial printer", "error");
        }
        return;
      }
      if (a === "pair-ble-printer") {
        try {
          notify(await ThermalPrinter.connectBluetooth());
        } catch (err) {
          ErrorHandler.showToast(err.message || "Could not pair Bluetooth printer", "error");
        }
        return;
      }
      if (a === "test-print") {
        const sampleOrder = {
          id: "TEST-1024",
          orderId: "ORD-1024",
          tableNumber: "T-04",
          orderType: "Dine In",
          waiterName: session?.name || "Staff",
          customerName: "Sample Guest",
          customerPhone: "9876543210",
          paid: true,
          paidAt: Date.now(),
          createdAt: Date.now(),
          paymentMethod: "UPI",
          items: [
            { name: "Paneer Tikka", quantity: 2, unitPrice: 160, total: 320 },
            { name: "Butter Naan", quantity: 3, unitPrice: 40, total: 120 },
          ],
          subtotal: 440,
          discount: 0,
          discountType: "flat",
        };
        showReceiptModal(sampleOrder, w);
        notify(`Test receipt ready (${w.settings?.paperSize || "80mm"} · ${w.settings?.printerConnection || "Browser Print"})`);
        return;
      }
      if (a === "export-settings") {
        const blob = new Blob([JSON.stringify(w.settings, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `multirestro-settings-${rid || "outlet"}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify("Settings exported");
        return;
      }
      if (a === "export-reports") {
        downloadCSV("multirestro-reports.csv", [
          ["Order ID", "Date", "Customer", "Payment", "Subtotal", "Discount", "Tax", "Service Charge", "Grand Total"],
          ...reportOrders(w).map((o) => {
            const t = OrderModel.calculateTotals(o, w.settings);
            return [o.id, dateStr(o.paidAt), o.customerName, o.paymentMethod, t.subtotal, t.discount, t.tax, t.serviceCharge, t.grandTotal];
          }),
        ]);
        return;
      }
      if (a === "export-reports-pdf") {
        await ReportExportHelper.exportToPdf({
          restaurantName: w.settings?.restaurantName || "MultiRestro",
          filter,
          paidOrders: reportOrders(w),
          settings: w.settings,
          calculateTotals: OrderModel.calculateTotals,
        });
        notify("PDF report downloaded");
        return;
      }
      if (a === "export-reports-xlsx") {
        await ReportExportHelper.exportToExcel({
          restaurantName: w.settings?.restaurantName || "MultiRestro",
          filter,
          paidOrders: reportOrders(w),
          settings: w.settings,
          calculateTotals: OrderModel.calculateTotals,
        });
        notify("Excel report downloaded");
        return;
      }
      if (a === "export-logs") {
        downloadCSV("multirestro-logs.csv", [
          ["Action", "User", "Date"],
          ...s.logs.filter((l) => session.role === "Admin" || l.restaurantId === rid).map((l) => [l.message, l.actor, dateStr(l.createdAt)]),
        ]);
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        showSubscriptionLockoutModal(session);
        return;
      }
      Logger.error("Dashboard", `Action "${a}" failed`, err);
      notify(ErrorHandler.format(err));
    } finally {
      if (guarded) {
        busy = false;
        el.disabled = false;
      }
    }
  });

  document.addEventListener("submit", async (event) => {
    const form = event.target;
    const action = form.dataset?.form;
    if (!action) return;
    event.preventDefault();
    ErrorHandler.clearFormError(form);
    const submit = form.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;

    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || "").trim();
    const numVal = (k) => Number(val(k));
    const checked = (k) => fd.has(k);
    const id = form.dataset.id;

    try {
      if (action !== "settings") {
        WorkspaceCoordinator.assertActiveSubscription();
      }
      const w = WorkspaceCoordinator.getWorkspace();
      const rid = WorkspaceCoordinator.getSnapshot().activeRestaurantId;

      if (action === "entity") {
        const kind = form.dataset.kind;
        WorkspaceCoordinator.roleGuard(kind === "inventory" ? ["Owner", "Manager", "Kitchen"] : ["Owner", "Manager"]);
        if (kind === "menu") {
          const cat = w.categoryRecords.find((c) => c.name === val("category"));
          if (!cat) throw new Error("Create a menu category first");
          const existing = w.menu.find((r) => r.id === id);
          if (existing && existing.categoryId !== cat.id) throw new Error("Cannot change live item category");
          if (!Number.isFinite(numVal("price")) || numVal("price") < 0) throw new Error("Enter a valid price");
          const imageFile = fd.get("imageFile");
          let imageUrl = val("imageUrl");
          if (imageFile instanceof File && imageFile.size > 0) {
            imageUrl = await StorageService.uploadMenuImage(rid, imageFile);
          }
          await MenuRepository.saveMenuItem(
            rid,
            cat,
            {
              ...existing,
              id: id || undefined,
              name: val("name"),
              category: cat.name,
              price: numVal("price"),
              emoji: val("emoji"),
              imageUrl,
              veg: checked("veg"),
              available: checked("available"),
              variants: parseOptions(val("variants")),
              addons: parseOptions(val("addons")),
              replaceAddons: true,
            },
            existing,
          );
        } else if (kind === "table") {
          const fl = w.floorRecords.find((x) => x.name === val("floor"));
          if (!fl) throw new Error("Create a floor first");
          const existing = w.tables.find((r) => r.id === id);
          if (existing && existing.floorId !== fl.id) throw new Error("Recreate table to change floors");
          if (!Number.isInteger(numVal("seats")) || numVal("seats") < 1) throw new Error("Valid table capacity required");
          await TableRepository.saveTable(
            rid,
            fl,
            { ...existing, id: id || undefined, name: val("name"), floor: fl.name, seats: numVal("seats"), type: val("type") },
            existing,
          );
        } else if (kind === "inventory") {
          if (numVal("quantity") < 0 || numVal("threshold") < 0) throw new Error("Stock values cannot be negative");
          await InventoryRepository.saveInventoryItem(rid, {
            id: id || undefined,
            name: val("name"),
            quantity: numVal("quantity"),
            unit: val("unit"),
            threshold: numVal("threshold"),
          });
        } else if (kind === "staff") {
          if (numVal("salary") < 0) throw new Error("Salary cannot be negative");
          const existing = w.staff.find((r) => r.id === id);
          const password = val("password");
          const staffData = {
            ...existing,
            id: id || undefined,
            staffId: val("staffId") || existing?.staffId || undefined,
            name: val("name"),
            role: val("role"),
            department: val("department") || existing?.department || "Floor",
            mobile: val("mobile"),
            email: val("email"),
            ...(password ? { password } : {}),
            shift: val("shift"),
            salary: numVal("salary"),
            joiningDate: val("joiningDate"),
            active: checked("active"),
            permissions: fd.getAll("permissions"),
          };
          if (id) await StaffRepository.updateStaff(rid, id, staffData, existing);
          else await StaffRepository.createStaff(rid, staffData);
        }
        closeModal();
        notify("Record saved");
      } else if (action === "reserve") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager", "Waiter"]);
        const t = w.tables.find((x) => x.id === id);
        if (!t) throw new Error("Table not found");
        await TableRepository.reserveTable(t.cloudPath, val("customerName"), val("phone"), {
          guests: val("guests"),
          time: val("reservationTime"),
          notes: val("notes"),
        });
        closeModal();
        notify("Table reserved");
      } else if (action === "add-floor") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const name = val("name");
        if (!name || w.floors.some((n) => n.toLowerCase() === name.toLowerCase())) {
          throw new Error("Floor name is empty or already exists");
        }
        await TableRepository.addFloor(rid, name, w.floors.length);
        closeModal();
        notify("Floor added");
      } else if (action === "add-category") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const name = val("name");
        if (!name || w.categories.some((n) => n.toLowerCase() === name.toLowerCase())) {
          throw new Error("Category name is empty or already exists");
        }
        await MenuRepository.addCategory(rid, name);
        closeModal();
        notify("Category added");
      } else if (action === "settings") {
        WorkspaceCoordinator.roleGuard(["Owner", "Manager"]);
        const kind = form.dataset.kind;
        const s = { ...w.settings };
        for (const k of (
          {
            business: ["restaurantName", "businessType", "ownerName", "phone", "address", "gstin", "fssai"],
            hours: ["openingTime", "closingTime", "openDays", "whatsappNumber"],
            licenses: ["fssai", "gstin"],
            tax: ["taxLabel", "gstin"],
            service: ["serviceLabel"],
            managerPin: ["managerPin"],
            billingRules: ["defaultOrderType"],
            receipt: ["receiptPrefix", "kotPrefix", "receiptHeader", "receiptFooter", "paperSize", "printerName", "printerConnection", "printerIp", "printerFontSize"],
            billDesign: ["billTemplate", "billFontFamily", "billHeaderAlign", "billDividerStyle", "billLogoSize", "billTitle", "receiptHeader", "billSubHeader", "receiptFooter", "billSocialHandle", "billTerms", "billAccentColor"],
            upi: ["upiId", "upiPayeeName"],
            qrOrdering: ["qrWelcomeNote"],
          }[kind] || []
        )) {
          s[k] = val(k);
        }
        for (const k of (
          {
            tax: ["taxEnabled", "inclusiveTax"],
            service: ["serviceEnabled", "dineInOnly", "serviceTax"],
            billingRules: ["roundOffTotal"],
            receipt: ["showLogo", "showGstinOnReceipt", "showFssaiOnReceipt", "showCustomer", "showWaiterName", "showUpiQrOnReceipt", "showItemNotesOnKot", "autoPrintBill", "autoPrintKot", "autoCutPaper", "openCashDrawer"],
            billDesign: ["showLogo", "showGstinOnReceipt", "showTaxBreakup", "showRateColumn", "showCustomer", "showWaiterName", "showBillItemNotes", "showUpiQrOnReceipt", "showPoweredBy"],
            qrOrdering: ["qrOrderingEnabled", "qrRequireGuestInfo"],
          }[kind] || []
        )) {
          s[k] = checked(k);
        }
        if (kind === "receipt") {
          s.startingInvoiceNumber = Math.max(1, numVal("startingInvoiceNumber") || 1);
          s.printerPort = numVal("printerPort") || 9100;
          s.billCopies = Math.min(5, Math.max(1, numVal("billCopies") || 1));
          s.kotCopies = Math.min(5, Math.max(1, numVal("kotCopies") || 1));
        }
        if (kind === "tax") s.taxRate = numVal("taxRate");
        if (kind === "service") {
          s.serviceRate = numVal("serviceRate");
          s.serviceLabel = (s.serviceLabel || "").trim() || "Service Charge";
        }
        if (kind === "managerPin") {
          const pin = String(val("managerPin") || "").trim();
          const pinConfirm = String(val("managerPinConfirm") || "").trim();
          if (pin && !/^\d{4}$/.test(pin)) {
            throw new Error("Manager PIN must be exactly 4 digits");
          }
          if (pin !== pinConfirm) {
            throw new Error("Manager PIN and confirmation do not match");
          }
          s.managerPin = pin;
        }
        if (kind === "billingRules") s.maxDiscountPercent = numVal("maxDiscountPercent");
        if (kind === "qrOrdering") s.qrPrepMinutes = numVal("qrPrepMinutes");
        if (kind === "alerts") {
          s.kotAlertMinutes = numVal("kotAlertMinutes");
          localStorage.setItem("restroone_sound_alerts", checked("soundAlerts") ? "1" : "0");
        }
        if (kind === "upi") {
          const picked = fd.getAll("acceptedMethods").filter(Boolean);
          if (!picked.length) throw new Error("Select at least one accepted payment mode");
          s.acceptedMethods = picked;
        }
        if (!s.restaurantName?.trim()) throw new Error("Restaurant name is required");
        if (
          s.taxRate < 0 || s.taxRate > 100 ||
          s.serviceRate < 0 || s.serviceRate > 100 ||
          s.maxDiscountPercent < 0 || s.maxDiscountPercent > 100
        ) {
          throw new Error("Percentages must be 0–100");
        }
        if (s.qrPrepMinutes < 1 || s.kotAlertMinutes < 1) {
          throw new Error("Minutes must be at least 1");
        }
        let logoUrl = s.logoUrl || "";
        const logoFile = fd.get("logoFile");
        if (kind === "business" && logoFile instanceof File && logoFile.size > 0) {
          logoUrl = await StorageService.uploadRestaurantLogo(rid, logoFile);
        }
        let upiQrUrl = s.upiQrUrl || "";
        const upiQrFile = fd.get("upiQrFile");
        if (kind === "upi" && upiQrFile instanceof File && upiQrFile.size > 0) {
          upiQrUrl = await StorageService.uploadUpiQr(rid, upiQrFile);
        }
        let fssaiDocUrl = s.fssaiDocUrl || "";
        let gstDocUrl = s.gstDocUrl || "";
        if (kind === "licenses") {
          const fssaiDocFile = fd.get("fssaiDocFile");
          if (fssaiDocFile instanceof File && fssaiDocFile.size > 0) {
            fssaiDocUrl = await StorageService.uploadLegalDocument(rid, "fssai", fssaiDocFile);
          }
          const gstDocFile = fd.get("gstDocFile");
          if (gstDocFile instanceof File && gstDocFile.size > 0) {
            gstDocUrl = await StorageService.uploadLegalDocument(rid, "gst", gstDocFile);
          }
        }
        const normalizedPhone = s.phone ? PhoneFormatter.format(s.phone) : "";
        const normalizedOwnerMobile = s.ownerMobile ? PhoneFormatter.format(s.ownerMobile) : normalizedPhone;
        const normalizedWhatsapp = s.whatsappNumber ? PhoneFormatter.format(s.whatsappNumber) : "";
        const settingsPayload = {
          restaurantId: rid,
          restaurantName: s.restaurantName,
          ownerName: s.ownerName,
          ownerMobile: normalizedOwnerMobile,
          mobile: normalizedOwnerMobile,
          phone: normalizedPhone,
          ownerProfile: {
            ownerFullName: s.ownerName || "",
            ownerEmail: s.ownerEmail || "",
            ownerMobile: normalizedOwnerMobile,
          },
          restaurantProfile: {
            restaurantName: s.restaurantName,
            businessType: s.businessType || "Restaurant",
            ...(logoUrl ? { restaurantLogoUri: logoUrl } : {}),
          },
          operatingDetails: {
            openingTime: s.openingTime || "09:00",
            closingTime: s.closingTime || "23:00",
            openDays: s.openDays || "7 / 7",
          },
          addressInfo: {
            address: s.address || "",
            contactNumber: normalizedPhone,
            whatsappNumber: normalizedWhatsapp,
          },
          taxSettings: {
            chargeTaxOnBills: Boolean(s.taxEnabled),
            defaultTaxRate: Number(s.taxRate) || 0,
            gstNumber: s.gstin || "",
            panNumber: s.panNumber || "",
            fssaiNumber: s.fssai || "",
            fssaiExpiryDate: s.fssaiExpiryDate || "",
            taxLabel: s.taxLabel || "GST",
            priceIncludesTax: Boolean(s.inclusiveTax),
            ...(fssaiDocUrl ? { fssaiDocUrl } : {}),
            ...(gstDocUrl ? { gstDocUrl } : {}),
          },
          billingPrinterSettings: {
            invoicePrefix: s.receiptPrefix,
            startingInvoiceNumber: Number(s.startingInvoiceNumber) || 1,
            kotPrefix: s.kotPrefix || "KOT-",
            receiptHeader: s.receiptHeader || "",
            customFooterMessage: s.receiptFooter,
            paperSize: s.paperSize || "80mm",
            printerName: s.printerName || "Main Counter Printer",
            printerConnection: s.printerConnection || "Browser Print",
            printerIp: s.printerIp || "",
            printerPort: Number(s.printerPort) || 9100,
            printerFontSize: s.printerFontSize || "Normal",
            billCopies: Number(s.billCopies) || 1,
            kotCopies: Number(s.kotCopies) || 1,
            autoPrintBill: Boolean(s.autoPrintBill),
            autoPrintKot: Boolean(s.autoPrintKot),
            autoCutPaper: s.autoCutPaper !== false,
            openCashDrawer: Boolean(s.openCashDrawer),
            ...(logoUrl ? { restaurantLogoUri: logoUrl } : {}),
            showLogoOnReceipts: s.showLogo,
            showGstinOnReceipt: s.showGstinOnReceipt !== false,
            showFssaiOnReceipt: s.showFssaiOnReceipt !== false,
            showCustomerInfo: s.showCustomer,
            showWaiterName: s.showWaiterName !== false,
            showUpiQrOnReceipt: s.showUpiQrOnReceipt !== false,
            showItemNotesOnKot: s.showItemNotesOnKot !== false,
            billTemplate: s.billTemplate || "Classic Thermal",
            billFontFamily: s.billFontFamily || "Monospace (Thermal)",
            billHeaderAlign: s.billHeaderAlign || "Center",
            billDividerStyle: s.billDividerStyle || "Dashed",
            billLogoSize: s.billLogoSize || "Medium",
            billTitle: s.billTitle || "TAX INVOICE",
            billSubHeader: s.billSubHeader || "",
            billSocialHandle: s.billSocialHandle || "",
            billTerms: s.billTerms || "",
            billAccentColor: s.billAccentColor || "#ad5c2e",
            showTaxBreakup: s.showTaxBreakup !== false,
            showRateColumn: s.showRateColumn !== false,
            showBillItemNotes: Boolean(s.showBillItemNotes),
            showPoweredBy: s.showPoweredBy !== false,
          },
          billingRules: {
            roundOffTotal: Boolean(s.roundOffTotal),
            maxDiscountPercent: Number(s.maxDiscountPercent ?? 100),
            defaultOrderType: s.defaultOrderType || "Dine In",
            managerPin: s.managerPin || "",
          },
          serviceChargeSettings: {
            enabled: Boolean(s.serviceEnabled),
            percent: Number(s.serviceRate) || 0,
            label: s.serviceLabel || "Service Charge",
            dineInOnly: Boolean(s.dineInOnly),
            applyTax: Boolean(s.serviceTax),
          },
          upiSettings: {
            upiId: s.upiId || "",
            upiQrUrl: upiQrUrl || "",
            payeeName: s.upiPayeeName || s.restaurantName || "",
            acceptedMethods: s.acceptedMethods || ["Cash", "UPI", "Card", "Wallet"],
          },
          qrSettings: {
            enabled: s.qrOrderingEnabled !== false,
            requireGuestInfo: s.qrRequireGuestInfo !== false,
            prepMinutes: Number(s.qrPrepMinutes) || 20,
            welcomeNote: s.qrWelcomeNote || "",
          },
          kitchenSettings: {
            kotAlertMinutes: Number(s.kotAlertMinutes) || 15,
          },
        };
        await OrderRepository.saveSettings(rid, settingsPayload);
        w.settings = {
          ...w.settings,
          ...s,
          phone: normalizedPhone,
          ownerMobile: normalizedOwnerMobile,
          whatsappNumber: normalizedWhatsapp,
          logoUrl,
          upiQrUrl,
          fssaiDocUrl,
          gstDocUrl,
        };
        closeModal();
        renderDashboardPage();
        notify("Settings saved");
      }
    } catch (err) {
      if (isSubscriptionExpiredError(err)) {
        closeModal();
        showSubscriptionLockoutModal(session);
        return;
      }
      ErrorHandler.setFormError(form, err);
    } finally {
      if (submit) submit.disabled = false;
    }
  });

  let searchTimer;
  const updateBillDesignPreview = (form) => {
    const preview = form?.querySelector("#bill-design-live-preview");
    if (!preview) return;
    const fd = new FormData(form);
    const get = (k, d = "") => String(fd.get(k) || d).trim();
    const tpl = get("billTemplate", "Classic Thermal");
    const fontFam = get("billFontFamily", "Monospace (Thermal)");
    const align = get("billHeaderAlign", "Center");
    const divStyle = get("billDividerStyle", "Dashed");
    const accent = get("billAccentColor", "#ad5c2e");
    const title = get("billTitle", "TAX INVOICE");
    const header = get("receiptHeader", "");
    const subHeader = get("billSubHeader", "");
    const footer = get("receiptFooter", "Thank You Visit Again");
    const social = get("billSocialHandle", "");
    const terms = get("billTerms", "");
    const divLine = divStyle === "Dotted" ? "................................" : divStyle === "Solid" ? "________________________________" : divStyle === "Double" ? "================================" : "--------------------------------";
    const badgeEl = form.querySelector(".bill-design-preview-wrap .badge");
    if (badgeEl) badgeEl.textContent = tpl;
    preview.style.textAlign = align === "Left" ? "left" : "center";
    preview.style.borderTop = `3px solid ${accent}`;
    preview.style.fontFamily = fontFam.includes("Sans") ? "Poppins, sans-serif" : fontFam.includes("Serif") ? "Georgia, serif" : "'Courier New', monospace";
    const outletName = WorkspaceCoordinator.getSnapshot().workspace?.settings?.restaurantName || "MultiRestro";
    preview.innerHTML = `<strong style="display:block;font-size:14px">${esc(outletName)}</strong>
      <small style="display:block;font-weight:700;color:${esc(accent)}">${esc(title)}</small>
      ${header ? `<small style="display:block">${esc(header)}</small>` : ""}
      ${subHeader ? `<small style="display:block;color:var(--muted)">${esc(subHeader)}</small>` : ""}
      <div style="margin:6px 0;color:#999;font-size:11px">${divLine}</div>
      <div style="display:flex;justify-content:space-between;font-size:12px"><span>2× Paneer Tikka</span><span>₹320.00</span></div>
      <div style="display:flex;justify-content:space-between;font-size:12px"><span>1× Butter Naan</span><span>₹55.00</span></div>
      <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:3px"><span>CGST + SGST (5%)</span><span>₹18.75</span></div>
      <div style="margin:6px 0;color:#999;font-size:11px">${divLine}</div>
      <div style="display:flex;justify-content:space-between;font-weight:700;font-size:13px"><span>GRAND TOTAL</span><span>₹393.75</span></div>
      <small class="muted" style="display:block;margin-top:6px">${esc(footer)}</small>
      ${social ? `<small style="display:block;font-size:10.5px;color:${esc(accent)}">${esc(social)}</small>` : ""}
      ${terms ? `<small class="muted" style="display:block;font-size:10px">${esc(terms)}</small>` : ""}`;
  };
  const updateTaxLivePreview = (form) => {
    const preview = form?.querySelector("#tax-live-preview");
    if (!preview) return;
    const fd = new FormData(form);
    const enabled = Boolean(form.elements.namedItem("taxEnabled")?.checked);
    const taxType = String(fd.get("taxLabel") || "GST");
    const rate = Number(fd.get("taxRate") || 0);
    const inclusive = Boolean(form.elements.namedItem("inclusiveTax")?.checked);
    if (!enabled) {
      preview.textContent = "Tax is currently disabled on customer bills.";
      return;
    }
    if (taxType === "GST") {
      const half = (rate / 2).toFixed(1);
      preview.textContent = `${rate.toFixed(1)}% GST will be applied as ${half}% CGST + ${half}% SGST${inclusive ? " (included in item prices)" : ""}.`;
    } else {
      preview.textContent = `${rate.toFixed(1)}% ${taxType} will be applied${inclusive ? " (included in item prices)" : " on subtotal"}.`;
    }
  };
  document.addEventListener("click", (event) => {
    const taxPresetBtn = event.target.closest?.("[data-tax-preset]");
    if (taxPresetBtn) {
      const taxForm = taxPresetBtn.closest('form[data-form="settings"][data-kind="tax"]');
      if (taxForm) {
        const rateInput = taxForm.elements.namedItem("taxRate");
        if (rateInput) rateInput.value = taxPresetBtn.dataset.taxPreset;
        taxForm.querySelectorAll("[data-tax-preset]").forEach((b) => b.classList.toggle("active", b === taxPresetBtn));
        updateTaxLivePreview(taxForm);
      }
      return;
    }
    const svcPresetBtn = event.target.closest?.("[data-service-preset]");
    if (svcPresetBtn) {
      const svcForm = svcPresetBtn.closest('form[data-form="settings"][data-kind="service"]');
      if (svcForm) {
        const rateInput = svcForm.elements.namedItem("serviceRate");
        if (rateInput) rateInput.value = svcPresetBtn.dataset.servicePreset;
        svcForm.querySelectorAll("[data-service-preset]").forEach((b) => b.classList.toggle("active", b === svcPresetBtn));
      }
      return;
    }
    const presetBtn = event.target.closest?.("[data-bill-preset]");
    if (!presetBtn) return;
    const billForm = presetBtn.closest('form[data-form="settings"][data-kind="billDesign"]');
    if (!billForm) return;
    const presets = {
      qsr: { billTemplate: "Compact Express", billFontFamily: "Monospace (Thermal)", billHeaderAlign: "Left", billDividerStyle: "Dashed", billTitle: "CASH MEMO", showLogo: false, showRateColumn: false, showPoweredBy: true },
      fine: { billTemplate: "Royal Cafe", billFontFamily: "Modern Sans (Poppins)", billHeaderAlign: "Center", billDividerStyle: "Double", billTitle: "TAX INVOICE", showLogo: true, showRateColumn: true, showPoweredBy: true },
      gst: { billTemplate: "GST Tax Invoice", billFontFamily: "Monospace (Thermal)", billHeaderAlign: "Center", billDividerStyle: "Solid", billTitle: "TAX INVOICE", showLogo: true, showGstinOnReceipt: true, showTaxBreakup: true, showRateColumn: true },
      eco: { billTemplate: "Compact Express", billFontFamily: "Monospace (Thermal)", billHeaderAlign: "Left", billDividerStyle: "Dotted", billTitle: "BILL", showLogo: false, showRateColumn: false, showPoweredBy: false },
    };
    const p = presets[presetBtn.dataset.billPreset];
    if (!p) return;
    for (const [k, v] of Object.entries(p)) {
      const el = billForm.elements.namedItem(k);
      if (!el) continue;
      if (el.type === "checkbox") el.checked = Boolean(v);
      else el.value = v;
    }
    updateBillDesignPreview(billForm);
  });
  document.addEventListener("input", (event) => {
    if (event.target.id === "view-search") {
      query = event.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderDashboardPage(), 120);
      return;
    }
    const billForm = event.target.closest?.('form[data-form="settings"][data-kind="billDesign"]');
    if (billForm) updateBillDesignPreview(billForm);
    const taxForm = event.target.closest?.('form[data-form="settings"][data-kind="tax"]');
    if (taxForm) updateTaxLivePreview(taxForm);
  });
  document.addEventListener("change", (event) => {
    const billForm = event.target.closest?.('form[data-form="settings"][data-kind="billDesign"]');
    if (billForm) updateBillDesignPreview(billForm);
    const taxForm = event.target.closest?.('form[data-form="settings"][data-kind="tax"]');
    if (taxForm) updateTaxLivePreview(taxForm);
    if (event.target.name === "upiQrFile" && event.target.files?.[0]) {
      const img = document.getElementById("upi-qr-live-preview");
      if (img) {
        img.src = URL.createObjectURL(event.target.files[0]);
        img.style.opacity = "1";
      }
    }
    if ((event.target.name === "fssaiDocFile" || event.target.name === "gstDocFile") && event.target.files?.[0]) {
      const previewId = event.target.name === "fssaiDocFile" ? "fssai-doc-preview" : "gst-doc-preview";
      const box = document.getElementById(previewId);
      if (box) {
        const url = URL.createObjectURL(event.target.files[0]);
        box.innerHTML = `<img src="${url}" alt="Selected Document" style="width:56px;height:56px;object-fit:cover;border-radius:8px;border:1px solid var(--line)"><small class="muted">Ready to upload</small>`;
      }
    }
  });

  const resolveHashView = (raw) => {
    const aliases = { overview: "dashboard", plans: "subscription", support: "help" };
    return aliases[raw] || raw;
  };

  window.addEventListener("hashchange", () => {
    const target = resolveHashView(location.hash.slice(1));
    if (session && ROLE_VIEWS[session.role].includes(target) && view !== target) {
      WorkspaceCoordinator.setDashboardView(target);
      view = target;
      query = "";
      filter = target === "orders" ? "Active" : "All";
      typeFilter = "All";
      renderDashboardPage();
    }
  });

  WorkspaceCoordinator.bootstrap(
    (activeSession) => {
      session = activeSession;
      const requested = resolveHashView(location.hash.slice(1));
      view = ROLE_VIEWS[session.role].includes(requested) ? requested : ROLE_VIEWS[session.role][0];
      if (view === "orders") filter = "Active";
      Logger.success("Dashboard", "Entered dashboard screen", {
        uid: activeSession.uid,
        name: activeSession.name,
        role: activeSession.role,
        sourceRole: activeSession.sourceRole,
        restaurantId: WorkspaceCoordinator.getSnapshot().activeRestaurantId,
        initialView: view,
        allowedViews: ROLE_VIEWS[activeSession.role],
      });
      if (view === "subscription") {
        void WorkspaceCoordinator.setDashboardView("subscription");
      }
      renderDashboardPage();
    },
    () => {
      if (session) renderDashboardPage();
    },
  );
}

initDashboardPage();
