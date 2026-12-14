# HAG-36 — Header user menu (View Profile / Settings / Logout) dead

User report: "right side above admin some buttons are not working like view
profile and settings and logout."

## Root cause (god, deterministic at the code level)

In `Maa-Baglamkhi-Resort-frontend/src/components/Header/Header.jsx` the **user
menu** and the **blue dashboard-notifications menu** are both rendered through
`renderPortal` → `createPortal(children, document.body)`. They therefore land on
`document.body`, **outside** the header DOM.

The outside-click detector was a document-level `mousedown` listener that closed
BOTH menus whenever the target was not contained in `headerActionsRef` (the
header-actions `<div>`). But a `mousedown` **on a menu item** (View Profile /
Settings / Logout / a notification item / Mark-all) is *not* inside
`headerActionsRef` — the item lives on `document.body`. So the sequence was:

1. user presses down on "View Profile"
2. `mousedown` bubbles to `document` → `handleOutsideClick` fires
3. target is outside `headerActionsRef` → `setProfileMenuOpen(false)`
4. the menu unmounts **before** `mouseup`/`click` completes
5. the item's `onClick` (`handleMenuAction('/profile')`, the Settings
   `focusSection` nav, or `handleLogout`) **never fires**

The menu just closes — "the buttons don't work." The menu div's own
`onClick`/`stopPropagation` does not help: the killer is the `mousedown`
listener, a *different* event.

The routes themselves are fine (god verified): `/profile` exists (all roles);
`Profile.jsx` honours `location.state.focusSection === "security"` so Settings
scrolls correctly once the click lands; `handleLogout` clears the 6 localStorage
keys and navigates `/login`. This is purely the click-does-not-land bug.

## Fix (FE-only, Header.jsx)

- Attached refs to the two portal menu containers: `profileMenuRef` and
  `notificationMenuRef` on the portal `<div>`s.
- Extracted the whole outside-click decision into a dependency-free, testable
  helper `src/components/Header/portalMenuContainment.js`:
  - `isInsideHeaderMenu(target, containers)` — true when the target is inside
    ANY safe container (skips null refs = "portal not mounted").
  - `shouldCloseHeaderMenus(target, containers)` — the close decision: true only
    when the target is outside **all** of them.
- The detector now closes both menus only when the target is outside **all three**
  safe zones: `headerActionsRef`, `profileMenuRef`, `notificationMenuRef`
  (null-guarded).

### Sibling dropdown audit (same pattern, per the card)

| Surface | Pattern | Verdict |
|---|---|---|
| Header.jsx blue notifications menu (~252) | `createPortal(body)` + headerActionsRef detector | **BUG** — fixed via `notificationMenuRef` |
| Header.jsx user menu (~347) | `createPortal(body)` + headerActionsRef detector | **BUG** — fixed via `profileMenuRef` |
| `NotificationBell.jsx` (violet, HAG-12) | inline dropdown, **own** `wrapRef` + own detector | **correct, no bug** (its detector already contains its own panel) |
| Header.jsx desktop search-results dropdown (~192) | inline `absolute`, its own `searchFocused` state + `onMouseDown preventDefault` | **correct** (not portal, not driven by the headerActionsRef detector) |
| Header.jsx mobile search-results dropdown (~449) | inline `absolute`, own `searchFocused` + `onMouseDown preventDefault` | **correct** |

Only the two portal menus shared the flawed detector; the rest are inline and
already self-contained.

## Verification

**(a) Diff read** — detector now checks all three containers (`Header.jsx`
`handleOutsideClick` → `shouldCloseHeaderMenus(event.target, [headerActionsRef,
profileMenuRef, notificationMenuRef])`); refs attached to both portal divs.

**(b) Automated test** — the repo's jest setup is `testEnvironment: "node"` and
**jsdom / @testing-library/react are NOT installed**, so the real `<Header/>`
cannot be mounted under jest, and the repo's Playwright config hardcodes a
macOS chromium path + god's 5002 backend (out of my READ-ONLY boundary). No new
`node_modules` packages were added. Instead I added a deterministic,
dependency-free jest test
`tests/header-menu-containment.test.js` that proves the exact invariant that lets
the click land: it models the DOM tree (header actions bar, and the two portal
menus on `document.body`, not inside the header) with a minimal node carrying real
`contains` semantics, and asserts that a `mousedown` on any menu item / inside the
actions bar keeps the menus open, while a `mousedown` outside every safe zone
closes them (including the null-portal and unknown-target defensive cases).

```
$ npx jest tests/header-menu-containment.test.js
Test Suites: 1 passed
Tests:       7 passed, 7 total
```

**(c) Browser smoke** — not runnable in this environment without standing up the
dev server against a live backend; the containment invariant is covered by (b).
The routes are confirmed sound by god, so once the click lands the existing
`handleMenuAction`/`handleLogout` work as before.

## Notes / out of scope

- FE-only; no API or backend change; no migration; PDF pipeline untouched; prod
  DBs READ-ONLY.
- One **pre-existing** jest failure in the repo (`tests/frontend-services.test.js`
  dynamically imports `src/components/Hotel/bookingWizardApi.js`, which was
  **deleted on main in commit `594b66b` (HAG-122)** but the test was never
  updated). This is unrelated to HAG-36 and was already red before my change —
  not introduced here; flagged for the owner of HAG-122. My HAG-36 test suite
  passes 7/7; the other 7 jest suites pass (54 tests).
- Frontend production build clean (rolldown-vite, ~2700 modules, 2.6 s).

## Files changed
- `Maa-Baglamkhi-Resort-frontend/src/components/Header/Header.jsx` (refs + detector)
- `Maa-Baglamkhi-Resort-frontend/src/components/Header/portalMenuContainment.js` (new helper)
- `Maa-Baglamkhi-Resort-frontend/tests/header-menu-containment.test.js` (new jest test)
- `reports/HAG-36-HEADER-MENU.md`
