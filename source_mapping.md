# Android source → website mapping

Based on the supplied `DashBoardMaster-master.zip`. The website adapts the Android operations into a sidebar, wider desktop work areas, responsive cards and mobile layouts while preserving RestroOne branding.

## HTML page categories

- `pages/auth/` — home, owner/staff login, signup and onboarding.
- `pages/operations/` — POS, billing/cashier, KDS and QR customer ordering.
- `pages/admin/` — dashboard, menu, staff, inventory and customer management.
- `pages/legal/` — privacy, terms, support and account deletion.

Root `.html` files remain as compatibility redirects for existing links and bookmarks.

## Data paths

| Source path | Website use |
| --- | --- |
| `users/{authUid}` | Account profile only; profile role, portal and restaurant fields are not authorization |
| `restaurants/{restaurantId}/members/{authUid}` | Protected active membership and restaurant role; trusted backend managed |
| `restaurants/{restaurantId}` | Restaurant profile, settings and subscription metadata |
| `menu_categories/{categoryId}/menu_food_items/{foodId}` under restaurant | Categories, foods, variants and availability |
| Food document `/addons/{addonId}` | Customization prices loaded on demand |
| `res_floors/{floorId}/floor_tables/{tableId}` under restaurant | Floor plan, table capacity/status and reservations |
| Table document `/active_orders/{docId}` | Dine-in orders |
| Restaurant `/active_orders/{docId}` | Counter/takeaway/delivery orders |
| Restaurant `/completed_orders/{orderId}` | Settled orders, receipts and reporting |
| Restaurant `/inventory`, `/staff`, `/customers` | Inventory, roster and customer history |

Active orders use a collection-group query filtered by `restaurantId`; returned paths are checked against the selected restaurant. Firestore rules must authorize this query. The live website resolves outlet roles from protected `restaurants/{restaurantId}/members/{authUid}` records; user profile fields are display/account data only. Membership provisioning must happen in trusted backend code. Global administration requires an authenticated `admin` custom claim; a client-selected preview role cannot grant it.

## Source fields and workflows

`itemName`, string/number prices, `menuCategoryName`, `variantName`, `isVeg`, `status`, `floorName`, `tableName`, `capacity`, `itemQuantity`, `itemUnit`, `minThreshold`, and staff metadata map into the website models. HTTPS menu images are shown when present.

Orders retain `orderId`, `restaurantId`, `floorId`, `tableId`, `orderType`, customer fields, notes, timestamps and item quantities/statuses. Website NEW corresponds to source PENDING. The workflow is PENDING → PREPARING → READY → SERVED → BILLING. Rejected items are excluded from recalculated totals. Browser previews and live snapshots remain separate.

Settlement archives into `completed_orders`, removes the active document, releases the table and increments customer history within a transaction. Counter pickup changes PAID to COMPLETED. Duplicate settlement is rejected. Website dine-in settlement requires a served/billing state; counter settlement requires prepared items. New orders on occupied tables must use Add Items, which avoids creating competing bills through the website. Existing multiple orders created by Android still require a backend-wide table/order invariant before enabling live writes.

Restaurant settings map nested `taxSettings`, `billingPrinterSettings`, `serviceChargeSettings`, `upiSettings`, plus the source's flat compatibility fields. Historical web receipts preserve settlement totals/settings. Older Android receipts may lack a full settings snapshot.

Source references include AuthRepository/LoginViewModel, StaffLoginRepository/StaffLoginViewModel, StaffFormRepository, RestaurantPathHelper, RegistrationRepository, RegistrationDataModel and the menu/order/kitchen/cashier repositories.

## Identity migration required

The Android owner login compares Java `hashCode()` password values from Firestore on the client. Legacy staff login compares plaintext passwords and creates auto-ID user documents. Those are not verified Firebase sessions and cannot safely authorize this website.

The website authenticates through Firebase Auth and reads the user's profile at `users/{FirebaseAuthUID}`. It resolves restaurant roles and outlet links from protected `restaurants/{restaurantId}/members/{FirebaseAuthUID}` records; global admin access needs a custom claim. A staff fallback uses a unique trusted `authUid` field on the source staff record, then requires its protected restaurant membership. Existing phone/password or staff-ID/password credentials will not automatically work until accounts are migrated/linking is completed by a trusted backend. Profile `role`, `portalType`, `restaurantId` and editable permission fields never grant access.

Legacy staff/user documents can contain plaintext passwords or weak password hashes. Mapping omits these from the UI, but Firestore reads return full documents. Remove those fields through a trusted migration or provide sanitized roster/profile documents before granting browser reads. Firestore rules cannot hide individual fields in a readable document.

Client role guards improve UX; they are not authorization. Rules must prevent cross-outlet access, role escalation, unauthorised state transitions, forged prices and changes to protected account fields. Staff roster CRUD does not create/delete Firebase identities. Do not give ordinary clients permission to assign their own roles, owner links, admin claims, subscriptions or paid entitlements.

## Remaining production integrations

- Registered Firebase Web config, authorized domains, provider setup, rules, indexes and identity migration.
- Trusted restaurant/account provisioning, staff invitations and entitlement/subscription management.
- Server-side payment gateway verification. The source contains placeholder/test payment configuration; the website does not treat it as a working gateway.
- QR customer ordering, push notifications, manager PIN overrides, uploads and native thermal/Bluetooth printer support.
- Browser visual review and real Firebase emulator/test-project integration checks, including legacy data and simultaneous Android/web users.

The current site is source-aligned and locally usable. It is not a claim that production backend security, payments or every Android integration has been deployed.

Firebase reference: [Web phone authentication](https://firebase.google.com/docs/auth/web/phone-auth), [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions).
