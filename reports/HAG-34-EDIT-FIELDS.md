# HAG-34 — Edit-Booking Form Loses Address / Owner / Payment Status / Payment Mode

**Assignee:** hermione-mwvxv5co
**Date:** 2026-12-14
**Scratch DB:** `hotel_management_hag34` @ 127.0.0.1:5052 (fresh, app auto-created; god's live @5015 and the port-5002 tenant backend untouched; prod DBs READ-ONLY, untouched)

## Root causes (god live-confirmed on hag31 @5015, `tmp/probe-editfields.js`)

| Id | Field | Root cause |
|---|---|---|
| E1 | address | `GET /full-booking/:id` already **returns** `address` (guest_profiles.address_line1), but `openEditBooking` in BookingFlow.jsx never mapped it into the form state → every edit reopened blank even though the value was saved |
| E2 | payment mode | API read it via `COALESCE(NULLIF(pm.name,''),'Pending')` → a no-payment booking returned the literal string `'Pending'`, which matches no `<option>` (Cash/Card/UPI/Bank Transfer) → blank select. Worse, the FE pre-filled `data.paymentMode \|\| "Cash"` — a **fabrication** (a booking with no payment reopened as "Cash") |
| E3 | payment status | The endpoint never carried a `paymentStatus` at all (verified by key dump) → the form's Paid/Partial/Pending dropdown always pre-filled `''` |
| E4 | owner name | **Not stored anywhere** — the "it is in the database" part of the user report is false for this one. The form sent `owner` on the new-booking path (`/hotel/pax` payload) but `updatePax` silently dropped it: there is **no owner column** in guest_profiles / rooms / booking_rooms / booking_sources. The edit PUT didn't send it at all, and the API didn't return it |

## The fixes (additive-only)

### E1 — address pre-fill (frontend)
`BookingFlow.jsx openEditBooking`: added `address: data.address || ""` to the pre-fill object. The API carries `address` (address_line1) only — city/state/pincode/country are present on the guest profile but the full-booking SELECT does not surface them as form fields, so only `address` is mapped (no new read surface needed; sub-fields remain available on the profile for any future screen).

### E2 — payment mode, no fabrication (backend + frontend)
- **Backend** `getFullBooking`: the read column is now `NULLIF(pm.name, '') AS paymentMode` — a booking with no payment method yet reads back **null** (was the literal `'Pending'`). Existing Cash/UPI/… values are byte-identical.
- **Frontend** `openEditBooking`: `paymentMode: PAYMENT_MODE_OPTIONS.includes(data.paymentMode) ? data.paymentMode : ""` — a stored value pre-fills only if it is one of the form's four options; anything else (including the new null) opens the **"Select Mode"** option. No fabricated default.

**Consumer check (grep, per card):** no frontend consumer branches on the full-booking literal `'Pending'`. The Banquet/Reports `|| "Pending"` fallbacks read their **own** endpoints (banquet booking rows, invoice rows), and `null` still satisfies `null || "Pending"`. `Communication.jsx` reads `payment_mode` off a different endpoint. Safe to flip.

### E3 — computed paymentStatus (backend + frontend)
`getFullBooking` now computes, using the **same dedup'd paid basis the summary already reports** (non-refund completed `paidAmount` minus `refundAmount`) against the **emitted** total (the recalculated multi-night total when room lines exist, else the stored one):

- `netPaid >= total − 0.005` → `"Paid"`
- `0 < netPaid < total` → `"Partial"`
- `netPaid <= 0` or `total == 0` → `"Pending"`

The card's note is honored: the status is computed from **real totals**, so the suite creates the booking fully first (guest + room-tariff line, then the advance) — a no-line booking would read total 0 and must stay `'Pending'`, not `'Paid'`. Frontend pre-fills `paymentStatus` from it (only when it is one of the form's three options, else `''`).

### E4 — owner name, end to end (backend + frontend)
- **(a) column:** `guest_profiles.owner_name VARCHAR(120) NULL` added via the repo's existing bootstrap ensure-column pattern — `BootstrapModule.ensureMigratedColumns` (`ensureColumnSafe`, the same mechanism that adds the other migrated columns, pre-checked so running installs are no-ops) **and** into the `guest_profiles` DDL in `schema-v4.sql` (fresh installs).
- **(b) new-booking path:** `updatePax` now persists `data.owner` (or `owner_name`) onto the booking's primary guest profile — `COALESCE`-guarded, runs only when a non-empty string arrives, so an empty/absent owner never clears a stored one; upsert-safe (update only, never creates a profile row).
- **(c) edit path:** `updateFullBooking` (PUT /full-booking/:id) now accepts `owner` and persists it the same way; the frontend edit PUT payload now sends `owner: formData.owner || ""`.
- **(d) read:** `getFullBooking` returns `owner` — the primary profile's `owner_name`, `''` when absent (never `undefined`).
- **(e) frontend:** pre-fill `owner: data.owner || ""` and send it in the edit PUT.

### S-34-1 (secondary finding the suite surfaced) — booking-code collision flake
The first full `npm test` chain **500'd S1.6 transiently** with `ER_DUP_ENTRY 'BK-20261214-1E6A' for key 'booking_code'`: the code suffix is `crypto.randomBytes(2)` — **4 hex chars, a 65,536 same-day space**. A heavy create run (the chain makes hundreds of same-day bookings) hits a birthday collision and the insert 500s; re-run with a different random suffix passes. This is the exact class of flake that makes "0-fail on every push" a lie. **Fix (additive, in-commit):** widened to `randomBytes(4)` (8 hex chars, 2^32 same-day space → collision probability per pair ~1e-9) at both generator sites (`bookingController.createGuest`, `guestModel.generateBookingCode`). No consumer parses the suffix (grep-verified).

## Before / after (probe `tmp/probe-editfields-hag34.js` = god's probe extended, run on the committed tree @5052)

### Probe booking (1000 tariff line set **first**, address via /other-booking, mid-advance 400 UPI, owner set by edit PUT)
| Field | BEFORE (god @5015, c227509-…pre-HAG-34 tree) | AFTER (this commit's tree) |
|---|---|---|
| address | `"12 Lake Road, Bhopal"` returned by API but **form re-opened blank** (E1) | `"12 Lake Road, Bhopal"` returned **and** form pre-fills it |
| paymentMode | `"UPI"` (a method exists) — unchanged for paid bookings | `"UPI"` (a form option — matches: YES) |
| paymentStatus | **ABSENT from API** — dropdown pre-filled `''` | `"Partial"` (400 paid of 1050, 5% legacy tail) |
| owner | **ABSENT** — never stored; "it is in the database" false | `"HAG34 Probe Owner"` (persisted by the edit PUT, read back) |

### No-payment booking (tariff line set so total is real, no advances)
| Field | BEFORE | AFTER |
|---|---|---|
| paymentMode | `'Pending'` — matches no `<option>` → **blank select**, and the FE fabricated `"Cash"` on pre-fill | **`null`** — pre-fills the "Select Mode" option, no fabrication |
| paymentStatus | ABSENT → `''` | `"Pending"` (0 of 1050) |
| owner | ABSENT | `""` (empty string, never undefined) |

## Suite S6 (in-repo regression, `test/scenarios.test.js`)

New journey **S6 — open-edit prefill contract** (17 assertions, stamp-suffixed fixtures, idempotent on a shared DB, wired into `npm test` as before):
- S6.0–6.2 probe booking: created → **tariff line set before any advance** (the card's real-totals requirement) → address stored via /other-booking
- S6.3 API returns the stored address
- S6.4–6.6 no-payment state: paymentMode **never 'Pending'** (and null specifically, S6.5), paymentStatus `'Pending'`
- S6.7–6.9 mid-advance: accepted, paymentStatus `'Partial'`, paymentMode `'UPI'` (a form option)
- S6.10–6.12 owner: edit PUT carrying owner accepted, **read back by GET**, and the /pax new-booking path also persists it
- S6.13 settle the balance → paymentStatus `'Paid'`
- S6.14–6.16 second no-payment booking: paymentMode **null** AND paymentStatus `'Pending'`; owner present as `''`

**Result on the clean committed tree (fresh `hotel_management_hag34`):** full `npm test` chain — **api-routes 513/0/14-skip, lifecycle 120/0, write-probe 55/0, scenarios 61/0, exit 0** (S6 = 17 passed / 0 failed; S1–S5 unchanged at 8+14+5+9+8).

## Boundaries held
- Additive-only: 1 new column, 2 widened read fields (`paymentMode` null-instead-of-`'Pending'`, `+paymentStatus`, `+owner`), 2 guarded writes, 1 FE pre-fill block, 1 FE payload key. No API-contract break; `'Pending'` flip grep-cleared of consumers.
- No test data weakened; S-34-1 fixed the generator, not the assertion.
- PDF pipeline frozen: 0 invoice/print files in the commit (`src/uploads/invoices/*.pdf` remain untracked run artifacts).
- Prod DBs `resort_management` / `resort_management1` untouched; all work on `hotel_management_hag34`.

## Files touched
- `Maa-Baglamkhi-Resort-Backend/src/models/BootstrapModule.js` (E4a — `guest_profiles.owner_name` ensure-column)
- `Maa-Baglamkhi-Resort-Backend/schema-v4.sql` (E4a — DDL column for fresh installs)
- `Maa-Baglamkhi-Resort-Backend/src/controller/bookingController.js` (E1 read already present; E2a paymentMode null; E3 paymentStatus compute; E4b updatePax owner; E4c updateFullBooking owner; E4d getFullBooking `owner` + join; S-34-1 booking-code widening)
- `Maa-Baglamkhi-Resort-Backend/src/models/guestModel.js` (S-34-1 booking-code widening)
- `Maa-Baglamkhi-Resort-frontend/src/components/Hotel/BookingFlow.jsx` (E1/E2b/E3/E4e pre-fill + edit PUT owner; PAYMENT_MODE/STATUS_OPTIONS helpers)
- `Maa-Baglamkhi-Resort-Backend/test/scenarios.test.js` (S6 journey + wiring)
- `reports/HAG-34-EDIT-FIELDS.md` (this file)
