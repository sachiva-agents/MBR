import { jest } from "@jest/globals";
import {
  isInsideHeaderMenu,
  shouldCloseHeaderMenus,
} from "../src/components/Header/portalMenuContainment.js";

/*
 * HAG-36 — "the header user menu buttons don't work."
 *
 * Root cause (god, live): the profile menu + the blue dashboard-notifications
 * menu render through createPortal(document.body), so they land OUTSIDE the
 * header. The document-level mousedown "outside click" detector closed BOTH
 * menus whenever the target was not inside headerActionsRef. But a mousedown
 * ON a menu item (View Profile / Settings / Logout) is precisely such a target
 * — the item lives on document.body, not in the header — so the menu unmounted
 * before mouseup/click completed and the item's onClick never fired.
 *
 * The fix adds two more safe zones (the two portal containers). This suite
 * proves the containment decision itself: a mousedown whose target is inside
 * any safe zone must NOT close the menus (so the subsequent click lands).
 *
 * The repo has NO jsdom / @testing-library/react installed, so we cannot mount
 * the real Header under jest. Instead we model the DOM tree with a minimal
 * node that implements `contains` with real DOM-tree semantics, and assert
 * the predicate over it. No new node_modules packages.
 */

// Minimal DOM node with real `contains` semantics (self or descendant).
class FakeNode {
  constructor(name) {
    this.name = name;
    this.children = [];
  }
  append(...nodes) {
    this.children.push(...nodes);
    return this;
  }
  descendants() {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  contains(target) {
    if (!target || typeof target.contains !== "function" && !("name" in target)) {
      return false;
    }
    if (target === this) return true;
    // A target that is not one of our fake nodes (e.g. a real DOM node we did
    // not create) is "outside" by construction.
    if (!("children" in target)) return false;
    return this.descendants().includes(target);
  }
}

const buildTree = () => {
  const document_ = new FakeNode("document");
  const body = new FakeNode("body");
  const headerActions = new FakeNode("headerActions");
  const bell = new FakeNode("bellButton");
  headerActions.append(bell);
  document_.append(headerActions);

  // The two portal menus land on document.body, NOT inside headerActions —
  // exactly the DOM fact that produced the bug.
  const profileMenu = new FakeNode("profileMenuPortal");
  const viewProfile = new FakeNode("viewProfileItem");
  const settings = new FakeNode("settingsItem");
  const logout = new FakeNode("logoutItem");
  profileMenu.append(viewProfile, settings, logout);
  body.append(profileMenu);

  const notificationMenu = new FakeNode("notificationMenuPortal");
  const notifItem = new FakeNode("notificationItem");
  const markAll = new FakeNode("markAllItem");
  notificationMenu.append(notifItem, markAll);
  body.append(notificationMenu);

  document_.append(body);

  // A totally unrelated element the user could click (e.g. page content).
  const pageContent = new FakeNode("pageContent");
  body.append(pageContent);

  return { document_, headerActions, bell, profileMenu, viewProfile, settings, logout, notificationMenu, notifItem, markAll, pageContent };
};

const containersOf = (t) => [t.headerActions, t.profileMenu, t.notificationMenu];

describe("HAG-36 header portal-menu outside-click containment", () => {
  test("a mousedown on a profile-menu item keeps the menus open (click can land)", () => {
    const t = buildTree();
    for (const item of [t.viewProfile, t.settings, t.logout]) {
      expect(shouldCloseHeaderMenus(item, containersOf(t))).toBe(false);
    }
  });

  test("a mousedown on a notifications-menu item keeps the menus open", () => {
    const t = buildTree();
    for (const item of [t.notifItem, t.markAll]) {
      expect(shouldCloseHeaderMenus(item, containersOf(t))).toBe(false);
    }
  });

  test("a mousedown inside the header actions bar keeps the menus open", () => {
    const t = buildTree();
    expect(shouldCloseHeaderMenus(t.bell, containersOf(t))).toBe(false);
  });

  test("a mousedown outside every safe zone closes the menus", () => {
    const t = buildTree();
    expect(shouldCloseHeaderMenus(t.pageContent, containersOf(t))).toBe(true);
  });

  test("the menu container itself counts as inside (pressing the panel edge)", () => {
    const t = buildTree();
    expect(shouldCloseHeaderMenus(t.profileMenu, containersOf(t))).toBe(false);
    expect(shouldCloseHeaderMenus(t.notificationMenu, containersOf(t))).toBe(false);
  });

  test("null portal refs (menus not mounted) are skipped, not a crash", () => {
    const t = buildTree();
    // Only the header actions ref is live; both portals closed (null).
    const containers = [t.headerActions, null, null];
    expect(shouldCloseHeaderMenus(t.bell, containers)).toBe(false);
    // With portals null, an item that lives on body is genuinely outside.
    expect(shouldCloseHeaderMenus(t.viewProfile, [t.headerActions, null, null])).toBe(true);
    // Fully null list → only close when the target is present-but-outside;
    // here pageContent is outside all (zero) containers → close.
    expect(shouldCloseHeaderMenus(t.pageContent, [null, null, null])).toBe(true);
  });

  test("an unknown (non-fake) target is treated as inside → never closes on it", () => {
    // Defensive: if event.target is something we do not recognise we must NOT
    // close (matches isInsideHeaderMenu returning true for a falsy/foreign
    // target so a stray event cannot force-close the open menu).
    expect(isInsideHeaderMenu(null, [new FakeNode("x")])).toBe(true);
    expect(shouldCloseHeaderMenus(null, [new FakeNode("x")])).toBe(false);
  });
});
