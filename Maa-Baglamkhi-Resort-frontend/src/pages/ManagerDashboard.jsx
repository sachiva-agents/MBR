import RoleDashboardShell from "../components/roleDashboards/RoleDashboardShell";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FaBed,
  FaBoxOpen,
  FaChartBar,
  FaClipboardList,
  FaMoneyBillWave,
  FaUsers,
} from "react-icons/fa";

import API from "../api";
import { localDate } from "../utils/localDate";
import useDashboardAutoRefresh from "../hooks/useDashboardAutoRefresh";

const formatINR = (amount) =>
  `Rs. ${Number(amount || 0).toLocaleString("en-IN")}`;

const todayISO = () => localDate();

const ManagerDashboard = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metrics, setMetrics] = useState({});
  const [bookings, setBookings] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [banquets, setBanquets] = useState([]);
  const [attendance, setAttendance] = useState([]);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError("");

      const results = await Promise.allSettled([
        API.get("/dashboard/metrics"),
        API.get("/hotel/all-bookings"),
        API.get("/inventory"),
        API.get("/banquet"),
        API.get("/attendance", { params: { date: todayISO() } }),
      ]);

      const [metricsRes, bookingsRes, inventoryRes, banquetRes, attendanceRes] = results;

      if (metricsRes.status === "fulfilled") setMetrics(metricsRes.value.data || {});
      if (bookingsRes.status === "fulfilled") setBookings((bookingsRes.value.data || []).map(row => ({
        ...row,
        guestName: row.guestName || row.guest_name,
        roomNumber: row.roomNumber || row.rooms,
        checkIn: row.checkIn || row.check_in,
        checkOut: row.checkOut || row.check_out,
        bookingStatus: row.bookingStatus || row.booking_status,
      })));
      if (inventoryRes.status === "fulfilled") setInventory(inventoryRes.value.data || []);
      if (banquetRes.status === "fulfilled") setBanquets(banquetRes.value.data || []);
      if (attendanceRes.status === "fulfilled") setAttendance(attendanceRes.value.data || []);

      const sources = ["metrics","bookings","inventory","banquets","attendance"];
      const missing = sources.filter((_, i) => results[i].status === "rejected");
      setError(missing.length ? "Could not refresh " + missing.join(", ") + ". Figures may be incomplete." : "");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useDashboardAutoRefresh(load);

  const stats = useMemo(() => {
    const totalRooms = Number(metrics.totalRooms) || 0;
    const occupiedRooms = Number(metrics.occupiedRooms) || 0;
    const arrivals = bookings.filter((item) => String(item.checkIn || item.check_in || "").slice(0, 10) === todayISO()).length;
    const departures = bookings.filter((item) => String(item.checkOut || item.check_out || "").slice(0, 10) === todayISO()).length;
    const lowInventory = inventory.filter((item) => {
      const quantity = Number(item.quantity ?? item.stock ?? item.currentStock ?? 0);
      const threshold = Number(item.minStock ?? item.threshold ?? item.reorderLevel ?? 10);
      return quantity <= threshold;
    }).length;
    const presentStaff = attendance.filter((item) => String(item.status || "").toLowerCase() === "present").length;

    return [
      {
        label: "Hotel Occupancy",
        value: totalRooms ? `${Math.round((occupiedRooms / totalRooms) * 100)}%` : "0%",
        note: "Rooms in use",
        icon: FaBed,
        tone: "cyan",
      },
      {
        label: "Today's Revenue",
        value: formatINR(metrics.todayRevenue),
        note: "Collected today",
        icon: FaMoneyBillWave,
        tone: "emerald",
      },
      {
        label: "Check-ins / Check-outs",
        value: `${arrivals} / ${departures}`,
        note: "Today's arrivals and departures",
        icon: FaClipboardList,
        tone: "amber",
      },
      {
        label: "Staff Present",
        value: presentStaff,
        note: "Marked present today",
        icon: FaUsers,
        tone: "violet",
      },
      {
        label: "Low Inventory Alerts",
        value: lowInventory,
        note: "At or below reorder level",
        icon: FaBoxOpen,
        tone: "rose",
      },
      {
        label: "Banquet Bookings",
        value: banquets.length,
        note: "Events on file",
        icon: FaChartBar,
        tone: "slate",
      },
    ];
  }, [attendance, banquets.length, bookings, inventory, metrics]);

  const insights = useMemo(() => {
    const pendingBookings = bookings.filter((item) =>
      String(item.bookingStatus || item.status || "").toLowerCase().includes("pending")
    ).length;

    return [
      {
        label: "Pending Booking Queue",
        value: pendingBookings,
        note: "Awaiting confirmation",
      },
      {
        label: "Available Rooms",
        value: Math.max((Number(metrics.totalRooms) || 0) - (Number(metrics.occupiedRooms) || 0), 0),
        note: "Available inventory",
      },
      {
        label: "Today's Check-ins",
        value: Number(metrics.todayCheckins) || 0,
        note: "Arrivals recorded today",
      },
    ];
  }, [bookings, metrics]);

  const table = useMemo(() => ({
    eyebrow: "Manager Queue",
    title: "Recent booking movement",
    meta: `Showing ${Math.min(bookings.length, 8)} of ${bookings.length}`,
    columns: [
      { key: "guestName", label: "Guest" },
      { key: "roomNumber", label: "Room" },
      { key: "checkIn", label: "Check In" },
      { key: "checkOut", label: "Check Out" },
      { key: "status", label: "Status", render: (row) => row.bookingStatus || row.status || "--" },
    ],
    rows: bookings.slice(0, 8).map((item, index) => ({
      id: item.id || item.bookingId || index,
      guestName: item.guestName || item.guest_name || item.name || item.customerName || "Guest",
      roomNumber: item.roomNumber || item.rooms || item.roomNo || "--",
      checkIn: item.checkIn || item.check_in || "--",
      checkOut: item.checkOut || item.check_out || "--",
      status: item.bookingStatus || item.booking_status || item.status || "--",
    })),
    emptyText: "No booking records available for manager dashboard.",
  }), [bookings]);

  return <RoleDashboardShell badge="Operations" title="Manager dashboard"
    description="Review bookings, revenue, attendance and stock levels."
    stats={stats} insights={insights} table={table} loading={loading} error={error} onRefresh={load}
    quickActions={[
      { label: "Open Reports", helper: "Review revenue trends.", route: "/reports", icon: FaChartBar, tone: "emerald" },
      { label: "All Bookings", helper: "Review reservations and arrivals.", route: "/hotel/all-bookings", icon: FaClipboardList, tone: "cyan" },
      { label: "Inventory Alerts", helper: "Check low stock.", route: "/inventory", icon: FaBoxOpen, tone: "amber" },
      { label:"Banquet Board", helper:"Review events and hall bookings.", route:"/banquet", icon:FaUsers, tone:"violet" },
    ]} />;
};

export default ManagerDashboard;
