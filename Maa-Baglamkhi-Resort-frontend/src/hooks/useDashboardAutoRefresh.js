import { useEffect } from "react";

export default function useDashboardAutoRefresh(refresh, intervalMs = 30000) {
  useEffect(() => {
    if (typeof refresh !== "function") return undefined;
    let lastRefreshTime = 0;

    let running = false;
    const throttledRefresh = async () => {
      const now = Date.now();
      if (document.hidden || running || now - lastRefreshTime < 1000) return;
      lastRefreshTime = now;
      running = true;
      try {
        await refresh(true);
      } catch (error) {
        console.error("Dashboard refresh failed", error);
      } finally {
        running = false;
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        throttledRefresh();
      }
    };

    const intervalId = globalThis.setInterval(throttledRefresh, intervalMs);
    globalThis.addEventListener("focus", throttledRefresh);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      globalThis.clearInterval(intervalId);
      globalThis.removeEventListener("focus", throttledRefresh);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [intervalMs, refresh]);
}
