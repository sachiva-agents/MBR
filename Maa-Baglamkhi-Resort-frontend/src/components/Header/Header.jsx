import { useResortName } from "../ResortNameProvider";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  FaBars,
  FaChevronDown,
  FaCog,
  FaSearch,
  FaSignOutAlt,
  FaTimes,
  FaUserCircle,
} from "react-icons/fa";

import { SessionContext } from "../ProtectedRoute";
import API, { getBackendBaseURL } from "../../api";
import { getDashboardSearchResults } from "../../utils/dashboardSearch";
import NotificationBell from "../Dashboard/NotificationBell";
import { shouldCloseHeaderMenus } from "./portalMenuContainment";

const Header = ({
  setIsAuthenticated,
  sidebarOffset = 0,
  isMobile = false,
  sidebarOpen = false,
  setSidebarOpen = () => {},
}) => {
  const navigate = useNavigate();
  const resortName = useResortName();
  const headerActionsRef = useRef(null);
  // HAG-36: refs to the two createPortal menu containers. They land on
  // document.body (outside headerActionsRef), so the outside-click detector
  // must treat them as safe zones or a press on any menu item unmounts the
  // menu before the click completes (the "dead View Profile/Settings/Logout"
  // bug).
  const profileMenuRef = useRef(null);
  const notificationMenuRef = useRef(null);
  const [profile, setProfile] = useState(null);
  const [notificationMenuOpen, setNotificationMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const session = useContext(SessionContext);
  const userName = profile?.name || session?.name || localStorage.getItem("name") || "Profile";
  const userRole = session?.role || profile?.role || localStorage.getItem("role") || "";
  const avatarUrl = profile?.avatarUrl || "";

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Safe portal render - only when body exists
  const renderPortal = (children) => {
    if (!isMounted || typeof document === 'undefined' || !document.body) return null;
    return createPortal(children, document.body);
  };

  useEffect(() => {
    const controller = new AbortController();
    API.get("/users/me", { signal: controller.signal }).then(({ data }) => {
      const avatar = data.avatarUrl || "";
      setProfile({ ...data, avatarUrl: avatar && !avatar.startsWith("http")
        ? getBackendBaseURL() + "/" + avatar.replace(/^\//, "") : avatar });
    }).catch(() => { /* Keep the signed-in identity if offline. */ });
    const updateAvatar = () => setProfile(current => ({
      ...current, avatarUrl: localStorage.getItem("avatarUrl") || ""
    }));
    window.addEventListener("avatar-updated", updateAvatar);
    return () => {
      controller.abort();
      window.removeEventListener("avatar-updated", updateAvatar);
    };
  }, []);

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  useEffect(() => {
    const handleOutsideClick = (event) => {
      // HAG-36: close only when the target is outside ALL three safe zones —
      // the header actions bar AND both portal menus. The portals live on
      // document.body, so a mousedown ON a menu item must NOT close its own
      // menu (previously it did, and the item's click never landed). Reads
      // ref.current at event time; the refs are stable objects so the empty
      // dep array is safe.
      if (
        shouldCloseHeaderMenus(
          event.target,
          [
            headerActionsRef.current,
            profileMenuRef.current,
            notificationMenuRef.current,
          ],
        )
      ) {
        setNotificationMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };

    const handleEscape = (event) => {
      if (event.key === "Escape") {
        setNotificationMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("role");
    localStorage.removeItem("name");
    localStorage.removeItem("email");
    localStorage.removeItem("isAuthenticated");
    localStorage.removeItem("avatarUrl");

    if (setIsAuthenticated) {
      setIsAuthenticated(false);
    }

    navigate("/login");
  };

  const handleMenuAction = (path, options) => {
    setNotificationMenuOpen(false);
    setProfileMenuOpen(false);
    navigate(path, options);
  };

  const searchResults = useMemo(() => getDashboardSearchResults(searchQuery), [searchQuery]);

  const openSearchTarget = (target) => {
    setSearchQuery("");
    setSearchFocused(false);
    if (!target?.route) return;
    navigate(target.route);
  };

  return (
    <header
      className="fixed top-0 z-50 flex w-full flex-col overflow-x-visible rounded-b-[26px] border-b border-slate-200/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.99),rgba(246,249,252,0.96))] px-3 pb-5 pt-2 text-slate-900 shadow-[0_10px_34px_rgba(15,23,42,0.08)] backdrop-blur-xl sm:rounded-none sm:px-4 sm:pb-3 sm:pt-3 md:h-[92px] md:flex-row md:items-center md:justify-between md:overflow-visible md:px-6 md:py-4 lg:px-7"
      style={{
        left: isMobile ? 0 : sidebarOffset,
        width: isMobile ? "100%" : `calc(100% - ${sidebarOffset}px)`,
      }}
    >
      {/* Row 1 on mobile: logo + name (left), notification/profile (right). On md+, display:contents lets both
          children become direct flex items of the header row, exactly matching the original desktop layout. */}
      <div className="flex w-full items-center justify-between gap-2 md:contents">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4 lg:gap-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {/* Hamburger moved to the floating mobile search row below (md:hidden there). On md+ it
                never rendered here in the first place, so desktop layout is untouched. */}

            <div className="relative flex aspect-square h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-900 shadow-lg ring-1 ring-slate-900/10 sm:h-10 sm:w-10 sm:rounded-2xl md:h-12 md:w-12">
              <span className="absolute text-xs font-bold text-white" aria-hidden="true">{resortName.split(/\s+/).slice(0,2).map(word => word[0]).join("").toUpperCase()}</span>
              <img
                className="relative h-full w-full object-cover"
                src="https://www.maabaglamukhinalkehda.com/assets/images/maa2.jpg"
                alt=""
                onError={event => { event.currentTarget.hidden = true; }}
              />
            </div>
            <div className="min-w-0 leading-tight">
              <h1 className="truncate text-[15px] font-bold text-slate-900 sm:text-lg md:text-xl lg:text-[19px] xl:text-[20px]">
                {resortName}
              </h1>
            </div>
          </div>

          <div className="hidden min-w-[140px] flex-1 md:flex md:justify-center">
            <div className="relative w-full max-w-3xl">
              <label className="group relative block">
                <span className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex items-center pl-4 text-slate-400 transition group-focus-within:text-sky-600 lg:pl-5">
                  <FaSearch className="text-sm lg:text-base" />
                </span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  onFocus={() => setSearchFocused(true)}
                  onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && searchResults.length) {
                      openSearchTarget(searchResults[0]);
                    }
                  }}
                  aria-label="Search pages" placeholder="Search pages"
                  className="h-12 w-full min-w-0 rounded-full border border-slate-200/90 bg-white/96 pl-11 pr-11 text-[15px] font-semibold text-slate-700 shadow-[0_12px_28px_rgba(15,23,42,0.06)] outline-none transition placeholder:text-slate-400 hover:border-slate-300 focus:border-sky-300 focus:ring-4 focus:ring-sky-100 lg:h-14 lg:pl-12 lg:pr-12 lg:text-[14px] xl:h-16"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 z-[1] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700 lg:right-4 lg:h-8 lg:w-8"
                  >
                    <FaTimes className="text-[11px] lg:text-[13px]" />
                  </button>
                ) : null}
              </label>

              {searchFocused && (searchQuery || searchResults.length) ? (
                <div className="absolute left-0 right-0 top-full z-[90] max-h-[55dvh] overflow-y-auto mt-3 max-w-full rounded-[24px] border border-slate-200 bg-white shadow-[0_28px_60px_rgba(15,23,42,0.2)] lg:rounded-[28px]">
                  <div className="max-h-[320px] overflow-y-auto p-2 lg:p-2.5">
                    {searchResults.length ? (
                      searchResults.map((target) => (
                        <button
                          key={target.route}
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => openSearchTarget(target)}
                          className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[18px] border border-slate-200/80 px-3 py-3 text-left transition hover:border-sky-200 hover:bg-sky-50/60 lg:rounded-[20px] lg:px-4 lg:py-3.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[15px] font-black text-black lg:text-base">{target.label}</div>
                            <div className="mt-1 truncate text-[13px] font-semibold text-slate-700 lg:text-sm">{target.helper}</div>
                          </div>
                          <span className="shrink-0 rounded-full border border-slate-300 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-black lg:px-3 lg:py-1.5 lg:text-xs">
                            Open
                          </span>
                        </button>
                      ))
                    ) : (
                      <div className="rounded-[18px] border border-dashed border-slate-300 px-3 py-4 text-[13px] font-semibold text-slate-700 lg:rounded-[20px] lg:px-4 lg:text-sm">
                        No page found. Try keywords like <span className="font-semibold text-slate-900">housekeeping</span>,
                        <span className="font-semibold text-slate-900"> booking</span>, <span className="font-semibold text-slate-900">accounts</span>.
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>

        <div className="ml-2 flex shrink-0 items-center gap-1.5 sm:ml-4 sm:gap-3 md:gap-4" ref={headerActionsRef}>
          <NotificationBell
            open={notificationMenuOpen}
            menuRef={notificationMenuRef}
            onToggle={() => {
              setProfileMenuOpen(false);
              setNotificationMenuOpen(value => !value);
            }}
            onNavigate={handleMenuAction}
          />

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen((open) => !open);
                setNotificationMenuOpen(false);
              }}
              className="group inline-flex min-w-0 items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white/95 px-1.5 py-1.5 text-left shadow-[0_12px_28px_rgba(15,23,42,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-[0_16px_36px_rgba(14,165,233,0.16)] focus:outline-none focus:ring-4 focus:ring-sky-100 sm:gap-3 sm:rounded-[24px] sm:px-3 sm:py-2.5"
              aria-label="Account menu" aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-sky-500 via-cyan-500 to-blue-700 text-xs font-bold text-white shadow-[0_10px_24px_rgba(14,165,233,0.28)] ring-2 ring-white sm:h-10 sm:w-10 sm:text-sm md:h-12 md:w-12">
                {avatarUrl && !avatarError ? (
                  <img
                    src={avatarUrl}
                    alt={`${userName} avatar`}
                    className="h-full w-full object-cover"
                    onError={() => {
                      setAvatarError(true);
                    }}
                  />
                ) : (
                  (userName || "A").charAt(0).toUpperCase()
                )}
              </div>
              <div className="hidden min-w-0 lg:block">
                <p className="max-w-[110px] truncate text-[13px] font-semibold text-slate-900 md:max-w-[140px] md:text-sm">{userName}</p>
                <p className="max-w-[140px] truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500 md:text-[14px] md:tracking-[0.16em]">
                  {userRole}
                </p>
              </div>
              <span
                className={`hidden text-slate-400 transition-transform duration-200 sm:inline-block ${profileMenuOpen ? "rotate-180 text-sky-600" : "group-hover:text-sky-600"}`}
              >
                <FaChevronDown className="text-xs md:text-sm" />
              </span>
            </button>

            {profileMenuOpen && renderPortal(
              <div
                ref={profileMenuRef}
                className="fixed left-1/2 top-[90px] z-[99999] w-[min(88vw,15rem)] -translate-x-1/2 overflow-hidden rounded-[20px] border border-slate-200/80 bg-white/98 p-2 shadow-[0_22px_55px_rgba(15,23,42,0.16)] backdrop-blur-xl sm:left-auto sm:right-4 sm:top-[92px] sm:-translate-x-0 sm:rounded-[24px]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-2 rounded-[16px] bg-slate-50 px-3 py-3 sm:rounded-[18px] sm:px-4">
                  <p className="truncate text-sm font-semibold text-slate-900">{userName}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    Manage your profile, preferences, and session.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleMenuAction("/profile")}
                  className="flex w-full items-center gap-3 rounded-[16px] px-3 py-3 text-sm font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-700 sm:rounded-[18px] sm:px-4"
                  role="menuitem"
                >
                  <FaUserCircle className="shrink-0 text-base" />
                  <span className="truncate">View Profile</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    String(userRole).trim().toLowerCase() === "admin" ? handleMenuAction("/settings") : handleMenuAction("/profile", {
                      state: { focusSection: "security" },
                    })
                  }
                  className="mt-1 flex w-full items-center gap-3 rounded-[16px] px-3 py-3 text-sm font-medium text-slate-700 transition hover:bg-sky-50 hover:text-sky-700 sm:rounded-[18px] sm:px-4"
                  role="menuitem"
                >
                  <FaCog className="shrink-0 text-base" />
                  <span className="truncate">Settings</span>
                </button>

                <div className="my-2 h-px bg-slate-200" />

                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-[16px] px-3 py-3 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 sm:rounded-[18px] sm:px-4"
                  role="menuitem"
                >
                  <FaSignOutAlt className="shrink-0 text-base" />
                  <span className="truncate">Logout</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2 on mobile only: hamburger + search bar beneath the logo/actions row.
          Hidden at md and up, where the inline search bar (above) is used instead.
          The header's own background (rounded-b-[26px], extra pb-5 on mobile) now fully
          contains this row so the search bar reads as "floating" inside one premium card
          instead of spilling outside the header background. Increase the page content's
          top padding (in the layout that renders <Header />) to roughly match the header's
          taller mobile height so content doesn't start under it. */}
      <div className="relative z-50 mt-3 flex w-full items-center gap-3 px-1 md:hidden">
        <button
          type="button"
          onClick={() => setSidebarOpen((prev) => !prev)}
          aria-label={sidebarOpen ? "Close menu" : "Open menu"}
          aria-expanded={sidebarOpen}
          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-sky-300 bg-white text-sky-600 shadow-lg transition hover:border-sky-400 hover:bg-sky-50 hover:text-sky-700 focus:outline-none focus:ring-4 focus:ring-sky-100"
        >
          {sidebarOpen ? <FaTimes className="text-lg" /> : <FaBars className="text-lg" />}
        </button>

        <div className="relative min-w-0 flex-1">
          <label className="group relative block">
            <span className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex items-center pl-3.5 text-slate-400 transition group-focus-within:text-sky-600">
              <FaSearch className="text-sm" />
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && searchResults.length) {
                  openSearchTarget(searchResults[0]);
                }
              }}
              aria-label="Search pages" placeholder="Search pages"
              className="h-12 w-full min-w-0 rounded-full border border-slate-200/90 bg-white pl-10 pr-10 text-sm font-semibold text-slate-700 shadow-lg outline-none transition placeholder:text-slate-400 focus:border-sky-300 focus:ring-4 focus:ring-sky-100 sm:h-[52px]"
            />
            {searchQuery ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 z-[1] flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-700"
              >
                <FaTimes className="text-[10px]" />
              </button>
            ) : null}
          </label>

          {searchFocused && (searchQuery || searchResults.length) ? (
            <div className="absolute left-0 right-0 top-full z-[90] max-h-[55dvh] overflow-y-auto w-full max-w-full rounded-[20px] border border-slate-200 bg-white shadow-[0_24px_50px_rgba(15,23,42,0.2)] mt-2">
              <div className="max-h-[280px] overflow-y-auto p-2">
                {searchResults.length ? (
                  searchResults.map((target) => (
                    <button
                      key={target.route}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => openSearchTarget(target)}
                      className="flex w-full min-w-0 items-center justify-between gap-2 rounded-[16px] border border-slate-200/80 px-3 py-2.5 text-left transition hover:border-sky-200 hover:bg-sky-50/60"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-black text-black">{target.label}</div>
                        <div className="mt-1 truncate text-xs font-semibold text-slate-700">{target.helper}</div>
                      </div>
                      <span className="shrink-0 rounded-full border border-slate-300 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-black">
                        Open
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="rounded-[16px] border border-dashed border-slate-300 px-3 py-4 text-xs font-semibold text-slate-700">
                    No page found. Try keywords like <span className="font-semibold text-slate-900">housekeeping</span>,
                    <span className="font-semibold text-slate-900"> booking</span>, <span className="font-semibold text-slate-900">accounts</span>.
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
};

export default Header;