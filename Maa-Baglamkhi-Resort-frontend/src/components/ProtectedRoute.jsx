import { createContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

import API from "../api";
import { getRoleHome, hasRole, normalizeRole } from "../utils/roleHome";

export const SessionContext = createContext(null);
export function permittedSection(session, path) {
  const section = path.split("/")[1];
  const moduleName = ({hotel:"bookings",restaurant:"restaurant",kitchen:"kitchen",
    accounts:"accounts",housekeeping:"housekeeping",inventory:"inventory",reports:"reports"})[section];
  if (!moduleName) return null;
  return session?.permissions?.some(p => [moduleName+".read",moduleName+".manage"].includes(p)) ?? false;
}

function isValidSession(data) {
  return Boolean(
    data &&
      typeof data === "object" &&
      !Array.isArray(data) &&
      data.id &&
      data.role
  );
}

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { pathname } = useLocation();
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const verify = async () => {
      try {
        const res = await API.get("/auth/me", { skipRetry: true, skipAuthRedirect: true });
        if (!cancelled) {
          setSession(isValidSession(res.data) ? res.data : null);
        }
      } catch {
        if (!cancelled) setSession(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    verify();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  const role = normalizeRole(session.role);

  const granted = permittedSection(session, pathname);
  const allowed = session.custom
    ? pathname === "/profile" || pathname === "/my-attendance" || (granted && allowedRoles?.length > 1)
    : hasRole(role, allowedRoles) && (role === "admin" || !session.configured || granted !== false);
  if (!allowed) {
    if (pathname === getRoleHome(role)) return <Navigate to="/profile" replace />;
    return <Navigate to={getRoleHome(role)} replace />;
  }

  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
};

export default ProtectedRoute;
