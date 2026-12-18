# RestroOne Web

Modern **Restaurant Management, POS, KDS & Billing** Progressive Web App (PWA) built with clean **Vanilla ES6+ Modules, HTML5 & CSS3**, sharing a single real-time **Cloud Firestore (`restaurants/{restaurantId}`)** dataset 1:1 with the RestroOne Android app.

---

## Folder & File Organization

```text
RestroOne-WebApp/
├── index.html                  # Home landing page (Hero, Features, Workflow, Android & Windows Download, Support)
├── manifest.webmanifest        # PWA install manifest (start_url: /index.html, standalone app & shortcuts)
├── sw.js                       # Service Worker (app shell pre-cache, Stale-While-Revalidate CSS/JS, offline fallback)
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
│   │   └── customer-order.html # Public Table QR guest self-ordering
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
│       └── delete-account.html
│
├── css/                        # Modular stylesheet architecture
│   ├── base/                   # variables.css (brand tokens), global.css (resets, typography, links)
│   ├── components/             # buttons.css, cards.css, loader.css, modals.css, tables.css, toasts.css
│   └── pages/                  # auth.css, dashboard.css, pos.css, kds.css, billing.css
│
├── js/                         # Layered MVC / Repository application code
│   ├── config/                 # firebase.js (Firebase v10.8.0 SDK, Firestore persistentLocalCache)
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
   - Uses `restaurants/{restaurantId}` hierarchy (`menu_categories/.../menu_food_items`, `res_floors/.../floor_tables`, `active_orders`, `completed_orders`, `inventory`, `staff`, `customers`, `notifications`).
   - Authentication stores user profiles in `users/{uid}`, while access privileges come strictly from verified claims and protected `restaurants/{restaurantId}/members/{uid}` records.

2. **Speed, Compression & Offline Caching**
   - **DataCompressor & CacheStore (`js/utils/`):** Compacts Firestore write payloads, skips duplicate settings writes via FNV-1a fingerprinting, and stores gzip-compressed workspace snapshots in IndexedDB (`restroone_perf_cache_v1`) for instant warm page hydration.
   - **ImageCompressor (`js/utils/Compressor.js` & `StorageService.js`):** Resizes and adaptively compresses food photos (`<= 140 KB`, WebP/JPEG) and square restaurant logos (`<= 65 KB`) before uploading with immutable cache headers.
   - **PWA (`manifest.webmanifest`, `sw.js`, `PwaManager.js`):** Opens cleanly at `/index.html` on launch, pre-caches app shell assets for offline resilience, and offers **Download for Windows (PC App)** + **Google Play Store** exclusively on the Home page.

---

## Running Locally

Serve the project root over HTTP/HTTPS (ES6 modules & Service Workers require HTTP serving, not `file://`):

```bash
npx serve . -l 5501
# or Live Server in VS Code -> http://localhost:5501/index.html
```
