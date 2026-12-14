// HAG-36 — the header's profile menu and the blue dashboard-notifications menu
// are rendered through createPortal(document.body), so they land OUTSIDE the
// header DOM. The document-level mousedown "outside click" detector used to
// close both menus whenever the target was not inside headerActionsRef — but a
// mousedown ON a menu item is exactly such a target (the item lives on
// document.body, not in the header). So the menu unmounted before the
// mouseup/click completed and the item's onClick (View Profile / Settings /
// Logout) never fired: "the buttons don't work."
//
// The fix keeps the menu open when the mousedown target falls inside ANY of the
// safe containers: the header actions bar, the profile portal, or the
// notifications portal. This is the whole decision, so it lives here as a
// dependency-free predicate the jest suite can assert without a DOM.
//
// `containers` are the refs' `.current` values (DOM nodes or null). A null
// entry simply means "that portal isn't mounted right now" and is skipped.

// Returns true when `target` is inside at least one of the safe containers.
export const isInsideHeaderMenu = (target, containers) => {
  if (!target) return true; // no target — never close on an unknown target.
  for (const c of containers || []) {
    if (c && typeof c.contains === "function" && c.contains(target)) return true;
  }
  return false;
};

// The outside-click decision: when a mousedown target is NOT inside any safe
// container, both menus should close. Returns true = "close them".
export const shouldCloseHeaderMenus = (target, containers) =>
  !isInsideHeaderMenu(target, containers);
