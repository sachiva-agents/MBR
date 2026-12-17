import { useCallback, useEffect, useRef, useState } from "react";
import useDashboardAutoRefresh from "./useDashboardAutoRefresh";
import { restaurantService } from "../services/restaurantService";

export default function useReadyOrdersCount(enabled = true) {
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const pending = useRef(null);

  const refresh = useCallback(async () => {
    if (!enabled || pending.current) return;
    const request = restaurantService.getKitchenOrders();
    pending.current = request;
    setLoading(true);
    try {
      const orders = await request;
      if (pending.current === request && Array.isArray(orders)) {
        setCount(orders.filter(item => String(item.status).toLowerCase() === "ready").length);
      }
    } catch {
      // Keep the last successful count during a network interruption.
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setLoading(false);
      }
    }
  }, [enabled]);

  useEffect(() => {
    if (enabled) refresh();
    else {
      setLoading(false);
      setCount(0);
    }
    return () => { pending.current = null; };
  }, [enabled, refresh]);
  useDashboardAutoRefresh(enabled ? refresh : null, 15000);
  return { count, loading, refresh };
}
