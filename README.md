# MultiRestro Web (`multirestro.com`)

Live at **[https://multirestro.com](https://multirestro.com)** (Firebase Hosting · `masterdashboard-836dd`).

Modern **Restaurant Management, POS, KDS & Billing** Progressive Web App (PWA) built with clean **Vanilla ES6+ Modules, HTML5 & CSS3**, sharing a single real-time **Cloud Firestore (`restaurants/{restaurantId}`)** dataset 1:1 with the MultiRestro Android app.

---

## Folder & File Organization

```text
RestroOne-WebApp/
├── index.html                  # Home landing page (Hero, Features, Workflow, Android & Windows Download, Support)
├── manifest.webmanifest        # PWA install manifest (start_url: ./index.html, standalone app & shortcuts)
├── sw.js                       # Service Worker (restroone-pwa-v3 relative pre-cache, Stale-While-Revalidate CSS/JS, offline fallback)
├── AGENTS.md                   # Core database & authentication invariants (Firestore schema + RBAC)
├── source_mapping.md           # Android-to-Web Firestore collections, field mappings & workflows
│
├── pages/                      # Grouped application HTML entrypoints
│   ├── auth/                   # Entry portals & onboarding
│   │   ├── portals.html        # Role portal selector (Multi-Restaurant, Single Restaurant, Staff)
│   │   ├── owner-login.html    # Owner / Manager login (password & mobile OTP)
│   │   ├── staff-login.html    # Waiter / Kitchen / Cashier login
│   │   ├── signup.html         # Owner registration & phone OTP verification
│   │   └── onboarding.html     # 5-step guided outlet setup wizard
│   ├── operations/             # Floor, kitchen & billing screens
│   │   ├── pos.html            # Table POS order taking (Header Table Picker popup + 2x2 Checkout Dock)
│   │   ├── kds.html            # Kitchen Display System (live KOT tickets & SLA alerts)
│   │   ├── billing.html        # Cashier bill settlement & 80mm/58mm thermal receipts
│   │   └── customer-order.html # Public Table QR guest self-ordering & Request Bill notifications
│   ├── admin/                  # Restaurant management workspace
│   │   ├── dashboard.html      # Overview, Tables, Orders, Reports, Logs, Profile & Settings Studio
│   │   ├── menu.html           # Menu categories, items, Live Photo Preview & Web Photo Search
│   │   ├── staff.html          # Role-grouped staff cards, permissions & payroll overview
│   │   ├── inventory.html      # Stock tracking, low-stock badges & quick adjust
│   │   └── customers.html      # Guest history, tiers & spend analytics
│   └── legal/                  # Pricing & compliance pages
│       ├── pricing.html        # Plans & FAQ
│       ├── support.html        # Contact & outlet support guides
│       ├── privacy-policy.html
│       ├── terms-and-conditions.html
│       ├── refund-policy.html  # Refund & Cancellation Policy
│       └── delete-account.html
│
├── css/                        # Modular stylesheet architecture
│   ├── base/                   # variables.css (brand tokens), global.css (resets, typography, links)
│   ├── components/             # buttons.css, cards.css, loader.css, modals.css, tables.css, toasts.css
│   └── pages/                  # auth.css, dashboard.css, pos.css, kds.css, billing.css
│
├── js/                         # Layered MVC / Repository application code
│   ├── config/                 # firebase.js (Firebase v10.8.0 SDK, persistentLocalCache, writeBatch) & appPaths.js (appUrl subpath resolver)
│   ├── constants/              # AppRoleConstants.js (roles, portal types, statuses)
│   ├── models/                 # Domain models (OrderModel, TableModel, MenuItemModel, InventoryModel, StaffModel, UserModel, RegistrationModel)
│   ├── repo/                   # Firestore CRUD & transactions (Auth, Order, Menu, Table, Inventory, Staff, Customer, Registration)
│   ├── services/               # WorkspaceService.js (real-time listeners + warm cache hydration), StorageService.js, AuthService.js
│   ├── utils/                  # Compressor.js (ImageCompressor WebP + DataCompressor gzip), CacheStore.js (IndexedDB), FoodImagePicker.js, PwaManager.js, QR tools, Logger, ErrorHandler
│   ├── views/                  # Pure DOM renderers (UIHelper, POSView, KDSView, BillingView, DashboardView, MenuView, StaffView, InventoryView, CustomerView, RegistrationView)
│   └── controllers/            # Event wiring & page lifecycle controllers (one per workspace/auth view)
│
├── customer-order/             # Standalone Customer QR Ordering controller, view, repo & styles
├── legal/                      # Legal/Support controller, repository & styles
└── assets/
    ├── images/                 # App logos (192/256/512 + maskable PWA icons) & optimized JPG background
    └── svg/                    # Inline & topbar UI vector icons
```

---

## Key Architecture Highlights

1. **Firestore 1:1 Android Sync (`AGENTS.md`)**
   - Uses `restaurants/{restaurantId}` hierarchy (`menu_categories/.../menu_food_items`, `res_floors/.../floor_tables`, `active_orders`, `completed_orders`, `inventory`, `staff`, `customers`, `notifications`, `logs`) with standardized domain-mapped onboarding payloads (`ownerProfile`, `restaurantProfile`, `addressInfo`, `taxSettings`, `billingPrinterSettings`, `serviceChargeSettings`, `upiSettings`).
   - Authentication stores user profiles in `users/{uid}`, while access privileges come strictly from verified claims and protected `restaurants/{restaurantId}/members/{uid}` records.
   - `loginOwnerByMobile` reuses `data.user` returned by `authenticateUser` to skip extra `users/{uid}` reads, `AuthRepository` resolves staff via direct `restaurants/{rid}/staff` paths, and 5-step onboarding locks the verified `ownerMobile` while preserving a separate `contactNumber`.

2. **Spark Free-Tier Read/Write Optimizations**
   - Bounded `orderBy` + `limit` queries on real-time listeners (`notifications`: 50, `logs`: 100, `completed_orders`: 100) and lazy on-demand loading for `customers` (`limit(100)`).
   - Removed redundant `refreshOrders()` calls after real-time mutations (relying on live `onSnapshot` listeners), optimized `fetchAllOrders()` with `collectionGroup("active_orders")`, and added `writeBatch` (450-chunked) `"Mark all read"` for notifications.
   - Graceful `permission-denied` fallbacks on optional listeners/fetches and `enforceRoleRouteGuard` support for permitted `dashboard.html#<subview>` routes (`#profile`, `#help`, `#tables`, `#orders`).

3. **UI, Speed, Compression & Offline Caching**
   - **Status-Colored Cards & Structured Logging:** Order and billing cards display status-tinted backgrounds/borders (`NEW` yellow, `PREPARING` orange, `READY`/`PAID` green, `BILLING` blue, `REJECTED`/`CANCELLED`/`DELAYED` red), and `Logger.js` provides structured `debug`/`info`/`success`/`warn`/`error` logs across auth, workspace, POS, KDS, and Billing.
   - **DataCompressor & CacheStore (`js/utils/`):** Compacts Firestore write payloads, skips duplicate settings writes via FNV-1a fingerprinting, and stores gzip-compressed workspace snapshots in IndexedDB (`restroone_perf_cache_v1`) for instant warm page hydration.
   - **ImageCompressor (`js/utils/Compressor.js` & `StorageService.js`):** Resizes and adaptively compresses food photos (`<= 140 KB`, WebP/JPEG) and square restaurant logos (`<= 65 KB`) before uploading with immutable cache headers.
   - **PWA & GitHub Pages Subpath Routing (`manifest.webmanifest`, `sw.js`, `appPaths.js`, `PwaManager.js`):** Uses relative HTML links and `appUrl()` (`import.meta.url`) so navigation, QR URLs, and PWA assets work on both GitHub Pages subpaths (`/RestroOne-WebApp/`) and root domains.

---

## Subscription Plans & Referral Rules

- **30-Day Free Trial** (`single_res_trial`): `₹0` (30 Days), with `+15` Setup Bonus & Refer-and-Earn (`MULTIRESTRO-XXXXXX`) available **only during an active free trial**.
- **6 Months Owner Pass** (`single_res_six_months`): `₹3,999` / 180 Days (`ACTIVE_SIX_MONTHS`).
- **12 Months Owner Pass** (`single_res_yearly`): `₹6,999` (was `₹7,998`, `SAVE 12%`) / 365 Days (`ACTIVE_YEARLY`).
- Paid passes are created via `createSubscriptionPaymentOrder` and verified via `verifyAndActivateSubscription` (Razorpay).

---

## Running Locally & Deploying

Serve the project root over HTTP/HTTPS (ES6 modules & Service Workers require HTTP serving, not `file://`):

```bash
npx serve . -l 5501
# or Live Server in VS Code -> http://localhost:5501/index.html
```

Deploy `main` to `https://multirestro.com`:

```powershell
firebase.cmd deploy --only hosting
```
