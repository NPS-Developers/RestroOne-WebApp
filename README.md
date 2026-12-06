# RestroOne Web

Pure HTML5, CSS3, and Vanilla JavaScript (ES6+ Modules) restaurant workspace using a clean Layered Architecture (Models, Repositories, Services, Views, Controllers) connected 1:1 with the RestroOne Android Mobile App Firebase backend (`masterdashboard-836dd`).

## Project Structure

### HTML Pages (`*.html`)
- `index.html` — Role-based Login Portal Selector
- `owner-login.html` — Owner & Manager Login Portal
- `staff-login.html` — Staff (Waiter / Kitchen / Cashier) Login Portal
- `signup.html` — Owner Sign Up & Phone OTP Verification
- `onboarding.html` — 5-Step Restaurant Setup Wizard
- `dashboard.html` — Manager Workspace & Live Floor Table Grid
- `pos.html` — Waiter Table POS Order Taking Screen
- `kds.html` — Kitchen Display System (Chef Screen)
- `billing.html` — Cashier Settlement & Thermal Receipt Printing
- `menu.html` — Standalone Menu Categories & Items Management
- `staff.html` — Standalone Staff Roster Management
- `inventory.html` — Standalone Inventory Stock Management
- `customers.html` — Standalone Customer Directory

### Modular CSS (`css/`)
- `css/base/` — `variables.css`, `global.css`
- `css/components/` — `buttons.css`, `cards.css`, `modals.css`, `tables.css`, `toasts.css`
- `css/pages/` — `auth.css`, `dashboard.css`, `pos.css`, `kds.css`, `billing.css`

### Layered JavaScript (`js/`)
- `js/config/` — `firebase.js` (Firebase v10.8.0 Auth, Firestore, Functions & Storage SDK initialization)
- `js/constants/` — `AppRoleConstants.js` (centralized roles, portals, table/order statuses, and order types)
- `js/models/` — `UserModel.js`, `StaffModel.js`, `OrderModel.js`, `TableModel.js`, `MenuItemModel.js`, `InventoryModel.js`
- `js/repo/` — `AuthRepository.js`, `OrderRepository.js`, `TableRepository.js`, `MenuRepository.js`, `InventoryRepository.js`, `StaffRepository.js`, `CustomerRepository.js`
- `js/services/` — `StorageService.js` (Firebase Storage menu photo uploads)
- `js/views/` — `UIHelper.js`, `DashboardView.js`, `POSView.js`, `KDSView.js`, `BillingView.js`, `MenuView.js`, `StaffView.js`, `InventoryView.js`, `CustomerView.js`
- `js/controllers/` — `LoginController.js`, `StaffController.js`, `DashboardController.js`, `POSController.js`, `KDSController.js`, `BillingController.js`, `MenuController.js`, `StaffMgmtController.js`, `InventoryController.js`, `CustomerController.js`
- `js/utils/` — `PhoneFormatter.js`, `ErrorHandler.js`, `Logger.js`

## Running Locally

Serve the folder with any static HTTP server (for example, VS Code Live Server, `npx serve`, or `python -m http.server`) and visit `index.html`. ES6 modules require HTTP/HTTPS serving (not `file://`).

## Firebase & Access Architecture

- Cloud Firestore (`restaurants/{restaurantId}`) is the single authoritative database shared 1:1 with the Android app.
- User profiles live in `users/{uid}`, while workspace roles and outlet access come strictly from verified custom claims and protected `restaurants/{restaurantId}/members/{uid}` records.
- See `source_mapping.md` for Android schema mappings.
