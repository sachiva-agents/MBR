import useDashboardAutoRefresh from "../hooks/useDashboardAutoRefresh";
import { useState, useEffect, useCallback } from "react";

import RoleDashboardShell from "../components/roleDashboards/RoleDashboardShell";

import KitchenOrdersList from "../components/Chef/KitchenOrdersList";
import NotificationsPanel from "../components/Chef/NotificationsPanel";

const ChefDashboard = () => {

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [notifCount, setNotifCount] = useState(0);
  const [showNotifs, setShowNotifs] = useState(false);

  const loadOrders = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError("");
      const { chefService } = await import("../services/chefService");
      const data = await chefService.getOrders();
      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error("Failed to load chef orders", err);
      setError("Kitchen orders could not be loaded.");
      if (!silent) setLoading(false);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const { chefService } = await import("../services/chefService");
      const data = await chefService.getNotifications();
      const list = Array.isArray(data) ? data : [];
      setNotifications(list);
      setNotifCount(list.filter((n) => !n.is_read).length);
    } catch (err) {
      console.error("Failed to load notifications", err);
    }
  }, []);

  useEffect(() => {
    loadOrders(false);
    loadNotifications();
  }, [loadOrders, loadNotifications]);

  const refresh = useCallback(() => Promise.all([loadOrders(true), loadNotifications()]), [loadOrders, loadNotifications]);
  useDashboardAutoRefresh(refresh);

  const handleStatusUpdate = async (orderId, payload) => {
    try {
      const { chefService } = await import("../services/chefService");
      await chefService.updateOrderStatus(orderId, payload);
      loadOrders(true);
      loadNotifications();
    } catch (err) {
      console.error("Status update failed", err);
      setError(err.response?.data?.message || "Status update failed.");
    }
  };

  const handleMarkRead = async (id) => {
    try {
      const { chefService } = await import("../services/chefService");
      await chefService.markNotificationRead(id);
      loadNotifications();
    } catch (err) {
      console.error("Mark read failed", err);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const { chefService } = await import("../services/chefService");
      await chefService.markAllNotificationsRead();
      loadNotifications();
    } catch (err) {
      console.error("Mark all read failed", err);
    }
  };

  const handleDeleteNotification = async (id) => {
    try {
      const { chefService } = await import("../services/chefService");
      await chefService.deleteNotification(id);
      loadNotifications();
    } catch (err) {
      console.error("Delete notification failed", err);
    }
  };

  return (
    <RoleDashboardShell badge="Kitchen" title="Chef dashboard" description="Review incoming orders and update preparation status."
      onRefresh={refresh} loading={loading} error={error}
      controls={<>
        <button type="button" className="rounded-xl bg-white/15 px-3 py-3 text-sm font-semibold hover:bg-white/25"
          aria-expanded={showNotifs} onClick={() => setShowNotifs(open => !open)}>Alerts ({notifCount})</button>
        {showNotifs && <NotificationsPanel notifications={notifications} onMarkRead={handleMarkRead}
          onMarkAllRead={handleMarkAllRead} onDelete={handleDeleteNotification} onClose={() => setShowNotifs(false)} />}
      </>}
      quickActions={[
        {label:"Kitchen",route:"/kitchen"}, {label:"Restaurant POS",route:"/restaurant"},
        {label:"Inventory",route:"/inventory"}, {label:"My Profile",route:"/profile"}
      ]}>
      <KitchenOrdersList orders={orders} loading={loading} onStatusUpdate={handleStatusUpdate} />
    </RoleDashboardShell>
  );
};

export default ChefDashboard;
