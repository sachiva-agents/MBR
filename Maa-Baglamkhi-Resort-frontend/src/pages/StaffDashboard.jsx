import { useContext } from "react";
import { SessionContext } from "../components/ProtectedRoute";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FaBell,
  FaIdBadge,
  FaTasks,
  FaUserCheck,
} from "react-icons/fa";

import API from "../api";
import { localDate } from "../utils/localDate";
import { getDashboardNotifications } from "../components/Dashboard/dashboardNotifications";
import RoleDashboardShell from "../components/roleDashboards/RoleDashboardShell";
import useDashboardAutoRefresh from "../hooks/useDashboardAutoRefresh";

const todayISO = () => localDate();

const StaffDashboard = () => {
  const cleaner = (useContext(SessionContext)?.role || localStorage.getItem("role")) === "cleaner";
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attendance, setAttendance] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [notifications, setNotifications] = useState([]);

  const load = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError("");

      const results = await Promise.allSettled([
        API.get("/attendance/me", { params: { date: todayISO() } }),
        API.get("/assignments"),
      ]);

      const [attendanceRes, assignmentRes] = results;
      if (attendanceRes.status === "fulfilled") setAttendance(attendanceRes.value.data || []);
      if (assignmentRes.status === "fulfilled") setAssignments(assignmentRes.value.data || []);

      if (attendanceRes.status !== "fulfilled" || assignmentRes.status !== "fulfilled") {
        setError("Some attendance or task data could not be refreshed.");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useDashboardAutoRefresh(load);

  useEffect(() => {
    const syncNotifications = () => {
      setNotifications(getDashboardNotifications());
    };

    syncNotifications();
    window.addEventListener("dashboard-notifications-updated", syncNotifications);
    window.addEventListener("storage", syncNotifications);

    return () => {
      window.removeEventListener("dashboard-notifications-updated", syncNotifications);
      window.removeEventListener("storage", syncNotifications);
    };
  }, []);

  const myAttendance = attendance[0];
  const completedTasks = assignments.filter(
    (item) => String(item.status || "").toLowerCase() === "completed"
  ).length;
  const todaysAnnouncements = notifications.filter(
    (item) => String(item.createdAt || "").slice(0, 10) === todayISO()
  ).length;

  const stats = useMemo(() => [
    {
      label: "Attendance Summary",
      value: myAttendance?.status || "Not Marked",
      note: "Today's personal attendance status.",
      icon: FaUserCheck,
      tone: "cyan",
    },
    {
      label: "Assigned Work",
      value: assignments.length,
      note: "Tasks currently mapped to this staff account.",
      icon: FaTasks,
      tone: "emerald",
    },
    {
      label: "Announcements",
      value: todaysAnnouncements,
      note: "Dashboard notifications aur reminders visible today.",
      icon: FaBell,
      tone: "amber",
    },
    {
      label: "Completed Tasks",
      value: completedTasks,
      note: "Assignments already closed by this staff account.",
      icon: FaIdBadge,
      tone: "violet",
    },
  ], [assignments.length, completedTasks, myAttendance?.status, todaysAnnouncements]);

  const insights = useMemo(() => [
    {
      label: "Check-In Time",
      value: myAttendance?.checkIn || "--",
      note: "Today's recorded check-in timing.",
    },
    {
      label: "Check-Out Time",
      value: myAttendance?.checkOut || "--",
      note: "Today's current check-out value, if available.",
    },
    {
      label: "Pending Tasks",
      value: assignments.filter((item) => !["completed", "cancelled"].includes(String(item.status || "").toLowerCase())).length,
      note: "Assignments still waiting to be completed.",
    },
  ], [assignments, myAttendance?.checkIn, myAttendance?.checkOut]);

  const table = useMemo(() => ({
    eyebrow: "My Workboard",
    title: "Assigned tasks",
    meta: `${assignments.length} tasks`,
    columns: [
      { key: "room_number", label: "Room" },
      { key: "task_type", label: "Task" },
      { key: "status", label: "Status" },
      { key: "assigned_by_name", label: "Assigned By" },
    ],
    rows: assignments.slice(0, 8),
    emptyText: "No tasks assigned to this staff account.",
  }), [assignments]);

  return (
    <RoleDashboardShell
      badge={cleaner ? "Housekeeping" : "Staff Workspace"}
      title={cleaner ? "My cleaning assignments" : "My work and attendance"}
      description="Open My Assignments to start a task or mark it complete."
      stats={stats}
      quickActions={[
        { label: "My Attendance", helper: "Attendance panel kholkar current records dekhein.", route: "/my-attendance", icon: FaUserCheck, tone: "cyan" },
        { label: "My Assignments", helper: "Assigned tasks aur completion flow manage karein.", route: "/assignments", icon: FaTasks, tone: "emerald" },
        { label: "My Profile", helper: "Personal profile aur account details open karein.", route: "/profile", icon: FaIdBadge, tone: "violet" },
        { label: "Task notifications", helper: "Review updates on your assignments.", route: "/assignment-notification", icon: FaBell, tone: "amber" },
      ]}
      insights={insights}
      table={table}
      onRefresh={load}
      loading={loading}
      error={error}
    />
  );
};

export default StaffDashboard;
