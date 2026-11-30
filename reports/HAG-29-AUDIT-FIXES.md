# HAG-29 — RBAC Round 2: Role Guards on 5 Unguarded Route Files

**Assignee:** hermione-mwvxv5co
**Date:** 2026-11-30
**Scratch DB:** `hotel_management_hag29`
**Gate:** 513 pass / 0 fail / 14 skip (527 total) — **0-fail confirmed**

---

## Per-File Guard Map

| # | File | Change | Guard Set |
|---|------|--------|-----------|
| 1 | `banquetRoutes.js` | Split guards by op | READ=`[admin,manager,reception,accounts]`; WRITE=`[admin,manager]` |
| 2 | `tokenRoutes.js` | Service set + tightened close | SERVICE=`[admin,manager,reception,waiter,kitchen]`; CLOSE=`[admin,manager,reception,waiter]` |
| 3 | `waiterRoutes.js` | Whole-mount guard | `[admin,manager,reception,waiter,kitchen]` |
| 4 | `roomServiceDeliveryRoutes.js` | Service set + cancel tightened | SERVICE=`[admin,manager,reception,waiter,kitchen]`; CANCEL=`[admin,manager]` |
| 5 | `notificationRoutes.js` | Read stays open (self-scoped); create/delete gated | Create/Delete=`[admin,manager]` |

### FIX-1 banquetRoutes.js
- **READ** (`GET /`, `GET /config`, `GET /halls`, `GET /bookings`) → `roleMiddleware(READ_ROLES)`
- **WRITE** (`PUT /config`, `POST /`, `PUT /:id`, cancel/refund/delete/complete/bill, hall CRUD, WhatsApp) → `roleMiddleware(WRITE_ROLES)`
- Rationale: `banquetController` handlers operate on the named id/row and self-scope nothing, so the route guard is the authorization boundary. Writes that move money or mutate bookings are restricted to management.

### FIX-2 tokenRoutes.js
- Whole mount → `roleMiddleware(SERVICE_ROLES)` after `authMiddleware` + `tokenRateLimiter`.
- `PUT /close/:table` additionally gated to `CLOSE_ROLES`.
- Controller inspection: `closeTokenByTable` self-scopes **waiter** actors to their own token (`denyIfNotOwnedByWaiter`) but not **kitchen** (kitchen is not a waiter actor, so it could close any table's token — a financial settlement). So kitchen is excluded from CLOSE.

### FIX-3 waiterRoutes.js
- Whole mount → `roleMiddleware([admin,manager,reception,waiter,kitchen])`.
- `getReadyOrders` filters by waiter name; `pickupOrder`/`markServed` respect the actor (ownership check). Role set is the outer gate; controllers self-scope the rest.

### FIX-4 roomServiceDeliveryRoutes.js
- Whole mount → `roleMiddleware(SERVICE_ROLES)`.
- `POST /cancel` additionally gated to `CANCEL_ROLES` (admin/manager) — the inline handlers cannot self-scope, and cancelling a possibly-paid order is a management action.

### FIX-5 notificationRoutes.js
- `GET /` (list) + `POST /:id/read` + `POST /mark-all-read` stay **authMiddleware-only, intentional**: `listNotifications`/`markAsRead`/`markAllAsRead` self-filter to the requesting user unless `isAdmin` (NotificationModel pattern), so a user only ever touches their own/their-role rows.
- `POST /` (create) + `DELETE /:id` → `roleMiddleware([admin,manager])` — broadcast operations.

---

## Live Probe Evidence — BEFORE (god, `hotel_management_audit`:5013) vs AFTER (hermione, `hotel_management_hag29`:5002)

| Probe | BEFORE | AFTER |
|-------|--------|-------|
| waiter `GET /api/banquet` | **200** | **403** |
| housekeeping `GET /api/banquet` | **200** | **403** |
| waiter `POST /api/token/create` | **400** (handler ran, no guard) | **400** (now after auth; 403 on non-service roles — see house row) |
| housekeeping `POST /api/token/create` | **200/400** (reached handler) | **403** |
| kitchen `GET /api/waiter/orders/ready` | **200** (cross-role) | **200** (kitchen is in the service set — intentional) |
| housekeeping `POST /api/room-service-delivery/assign-waiter` | **400** (handler reached) | **403** |
| waiter `POST /api/room-service-delivery/cancel` | **400** (handler reached) | **403** |
| waiter `PATCH /api/waiter/orders/1/pickup` | **404** (handler ran) | **404** (waiter is in service set; 404 = no order id 1, guard passed) |
| admin `GET /api/banquet` | 200 | **200** (control, guard passes) |
| admin `PUT /api/banquet/5/cancel` | 200/404 | **404** (admin in WRITE set; 404 = no booking 5) |
| admin `GET /api/notifications` | 200 | **200** (control) |
| waiter `GET /api/notifications` | 200 | **200** (self-scope, intentional open) |
| housekeeping `POST /api/notifications` | 200 (handler reached) | **403** |

Note on "404/400 now": these are *expected post-guard* — the guard lets the least-privileged role through where it belongs in the service set, then the handler 404s on a non-existent id (order 1, booking 5) or 400s on an empty body. The security win is that **out-of-set roles (housekeeping, and waiter on cancel) now 403 before any controller code runs.**

---

## Boundaries Respected
- Additive only: no API-contract or route-signature changes; guards added as middleware in route order.
- PDF pipeline untouched.
- Prod DBs `resort_management`/`resort_management1` read-only — all work on `hotel_management_hag29`.
- HAG-25/26/27/28 fixes intact (suite green).
